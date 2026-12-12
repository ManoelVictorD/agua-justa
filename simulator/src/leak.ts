// agua-justa — detecção de vazamento por fluxo contínuo anômalo.
//
// Um vazamento some na conta porque ninguém olha o hidrômetro de madrugada.
// A detecção é por comportamento, sem sensor extra:
//
// - VAZAMENTO: vazão ≥ 0,5 L/min sem nenhuma pausa por 30 min seguidos.
//   Nenhum uso normal de água é contínuo por meia hora — descarga, banho
//   e máquina param; um vazamento, não.
// - GOTEJAMENTO: vazão miúda (0,05–0,5 L/min) contínua por 2 h — a
//   torneira pingando ou a descarga vazando para o vaso.
// - MADRUGADA: qualquer vazão ≥ 0,2 L/min entre 02:00 e 05:00 (janela em
//   que o prédio dorme) por 15 min seguidos.
//
// O relógio é injetado (`nowMs` + hora do dia em minutos) para o código
// ser testável sem timers. A saída é um evento por transição — nunca um
// alerta repetido a cada leitura (o síndico não pode ser soterrado de
// mensagens; alerta repetido vira ruído e é ignorado quando importa).

/** Lacuna máxima entre leituras que ainda prova continuidade (min). */
export const MAX_OBSERVATION_GAP_MIN = 5;

export type LeakState = "SEM_VAZAMENTO" | "VAZAMENTO" | "GOTEJAMENTO" | "VAZAMENTO_MADRUGADA";

export interface LeakConfig {
  /** Vazão mínima (L/min) para contar como fluxo contínuo. Padrão: 0,5. */
  minFlowLMin: number;
  /** Minutos de fluxo contínuo para declarar VAZAMENTO. Padrão: 30. */
  continuousMinutes: number;
  /** Vazão mínima (L/min) do gotejamento. Padrão: 0,05. */
  dripMinFlowLMin: number;
  /** Minutos de gotejamento contínuo para declarar GOTEJAMENTO. Padrão: 120. */
  dripMinutes: number;
  /** Início da janela da madrugada (minutos desde 00:00). Padrão: 120 (02:00). */
  nightStartMin: number;
  /** Fim da janela da madrugada (minutos desde 00:00). Padrão: 300 (05:00). */
  nightEndMin: number;
  /** Vazão mínima (L/min) na madrugada. Padrão: 0,2. */
  nightMinFlowLMin: number;
  /** Minutos de fluxo na madrugada para declarar VAZAMENTO_MADRUGADA. Padrão: 15. */
  nightMinutes: number;
}

export const DEFAULT_LEAK_CONFIG: LeakConfig = Object.freeze({
  minFlowLMin: 0.5,
  continuousMinutes: 30,
  dripMinFlowLMin: 0.05,
  dripMinutes: 120,
  nightStartMin: 120,
  nightEndMin: 300,
  nightMinFlowLMin: 0.2,
  nightMinutes: 15,
}) as LeakConfig;

/** Valida uma configuração de vazamento. Lista vazia = válida. */
export function validateLeakConfig(c: LeakConfig): string[] {
  const problems: string[] = [];
  const num = (name: string, v: number, min: number, max: number) => {
    if (!Number.isFinite(v)) problems.push(`${name} não é um número finito`);
    else if (v < min || v > max) problems.push(`${name} tem que estar entre ${min} e ${max}`);
  };
  num("minFlowLMin", c.minFlowLMin, 0.01, 30);
  num("continuousMinutes", c.continuousMinutes, 1, 24 * 60);
  num("dripMinFlowLMin", c.dripMinFlowLMin, 0.001, c.minFlowLMin);
  num("dripMinutes", c.dripMinutes, 1, 24 * 60);
  num("nightStartMin", c.nightStartMin, 0, 24 * 60 - 1);
  num("nightEndMin", c.nightEndMin, 0, 24 * 60);
  num("nightMinFlowLMin", c.nightMinFlowLMin, 0.001, 30);
  num("nightMinutes", c.nightMinutes, 1, 24 * 60);
  if (c.nightEndMin <= c.nightStartMin) problems.push("nightEndMin tem que ser maior que nightStartMin");
  if (c.dripMinFlowLMin >= c.minFlowLMin) problems.push("dripMinFlowLMin tem que ser menor que minFlowLMin");
  return problems;
}

export interface LeakEvent {
  type: "leak" | "drip" | "night-leak" | "cleared";
  from: LeakState;
  to: LeakState;
  /** Minutos de fluxo contínuo quando o evento disparou. */
  continuousMin: number;
  /** Vazão (L/min) no momento do evento. */
  flowLMin: number;
  at: number;
}

/** Rótulo em pt-BR para exibição. */
export function leakLabel(state: LeakState): string {
  switch (state) {
    case "SEM_VAZAMENTO":
      return "Sem vazamento";
    case "VAZAMENTO":
      return "Vazamento suspeito";
    case "GOTEJAMENTO":
      return "Gotejamento contínuo";
    case "VAZAMENTO_MADRUGADA":
      return "Consumo na madrugada";
  }
}

/** Ação recomendada ao síndico/morador para cada estado. */
export function leakAction(state: LeakState): string {
  switch (state) {
    case "SEM_VAZAMENTO":
      return "Fluxo normal. Nenhuma ação necessária.";
    case "VAZAMENTO":
      return "Água correndo sem parar há 30 min. Feche o registro da unidade, confira o hidrômetro (se gira parado, o vazamento é depois dele) e chame o encanador.";
    case "GOTEJAMENTO":
      return "Vazão miúda e contínua há 2 h. Confira torneiras, descarga (corante no vaso revela o vazamento) e o flexível da máquina de lavar.";
    case "VAZAMENTO_MADRUGADA":
      return "Água correndo de madrugada, quando ninguém usa. Confira o hidrômetro e feche o registro antes de dormir para confirmar.";
  }
}

/**
 * Detector de vazamento. `feed()` recebe a vazão instantânea (L/min), a
 * hora do dia em minutos (0–1439) e o relógio em ms; devolve os eventos
 * de transição (0 ou mais). Sem timers internos.
 *
 * Fail-closed (A10/A30): vazão inválida (NaN, negativa) é tratada como
 * zero — nunca como vazamento e nunca como "tudo bem" forçado; o estado
 * só muda com leitura válida.
 */
export class LeakDetector {
  private readonly config: LeakConfig;
  private state: LeakState = "SEM_VAZAMENTO";
  private continuousSince: number | null = null;
  private continuousMin = 0;
  private lastFeedMs: number | null = null;
  private nightSince: number | null = null;
  private nightMin = 0;

  constructor(config: LeakConfig = DEFAULT_LEAK_CONFIG) {
    const problems = validateLeakConfig(config);
    if (problems.length > 0) throw new Error(`configuração de vazamento inválida: ${problems.join("; ")}`);
    this.config = { ...config };
  }

  get current(): LeakState {
    return this.state;
  }

  /** Minutos de fluxo contínuo acumulados (0 quando não há fluxo). */
  get continuousMinutes(): number {
    return this.continuousMin;
  }

  feed(flowLMin: number, minuteOfDay: number, nowMs: number): LeakEvent[] {
    // Relógio inválido/retrocedente é rejeitado sem tocar no estado: um
    // nowMs=NaN envenenava lastFeedMs e desligava o detector para sempre
    // (fail-open silencioso — auditoria 12/12).
    if (!Number.isFinite(nowMs) || nowMs < 0) return [];
    if (this.lastFeedMs !== null && nowMs < this.lastFeedMs) return [];
    const events: LeakEvent[] = [];
    const flow = Number.isFinite(flowLMin) && flowLMin > 0 ? flowLMin : 0;
    const minute = Number.isFinite(minuteOfDay)
      ? Math.min(Math.max(Math.floor(minuteOfDay), 0), 1439)
      : 0;
    const rawDtMin = this.lastFeedMs === null ? 0 : (nowMs - this.lastFeedMs) / 60000;
    this.lastFeedMs = nowMs;
    // Lacuna de observação > 5 min não prova continuidade: duas leituras
    // separadas por horas sem observação no meio não somam fluxo contínuo
    // (falso VAZAMENTO). A lacuna reinicia os contadores de continuidade.
    if (rawDtMin > MAX_OBSERVATION_GAP_MIN) {
      this.continuousSince = null;
      this.continuousMin = 0;
      this.nightSince = null;
      this.nightMin = 0;
      if (this.state !== "SEM_VAZAMENTO") {
        const from = this.state;
        this.state = "SEM_VAZAMENTO";
        events.push({ type: "cleared", from, to: this.state, continuousMin: 0, flowLMin: flow, at: nowMs });
      }
    }
    const dtMin = rawDtMin > MAX_OBSERVATION_GAP_MIN ? 0 : rawDtMin;

    // --- fluxo contínuo (vazamento / gotejamento) ---
    if (flow >= this.config.dripMinFlowLMin) {
      if (this.continuousSince === null) {
        this.continuousSince = nowMs;
        this.continuousMin = 0;
      } else {
        this.continuousMin += dtMin;
      }
    } else {
      this.continuousSince = null;
      this.continuousMin = 0;
    }

    // --- janela da madrugada ---
    const inNight = minute >= this.config.nightStartMin && minute < this.config.nightEndMin;
    if (inNight && flow >= this.config.nightMinFlowLMin) {
      if (this.nightSince === null) {
        this.nightSince = nowMs;
        this.nightMin = 0;
      } else {
        this.nightMin += dtMin;
      }
    } else {
      this.nightSince = null;
      this.nightMin = 0;
    }

    // --- transições (ordem: vazamento e madrugada valem mais que gotejamento) ---
    let next: LeakState = "SEM_VAZAMENTO";
    if (this.continuousMin >= this.config.continuousMinutes && flow >= this.config.minFlowLMin) {
      next = "VAZAMENTO";
    } else if (this.nightMin >= this.config.nightMinutes && flow >= this.config.nightMinFlowLMin) {
      next = "VAZAMENTO_MADRUGADA";
    } else if (this.continuousMin >= this.config.dripMinutes && flow >= this.config.dripMinFlowLMin) {
      next = "GOTEJAMENTO";
    }

    if (next !== this.state) {
      const from = this.state;
      this.state = next;
      const type: LeakEvent["type"] =
        next === "VAZAMENTO"
          ? "leak"
          : next === "GOTEJAMENTO"
            ? "drip"
            : next === "VAZAMENTO_MADRUGADA"
              ? "night-leak"
              : "cleared";
      events.push({ type, from, to: next, continuousMin: this.continuousMin, flowLMin: flow, at: nowMs });
    }
    return events;
  }
}
