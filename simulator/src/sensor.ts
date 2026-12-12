// agua-justa — sensor virtual de fluxo (simulador sem hardware).
//
// Modela o consumo de uma unidade sem precisar do YF-S201: o dia tem um
// perfil de uso (picos de manhã e à noite, quase zero de madrugada) e o
// cenário soma um comportamento — normal, vazamento, torneira aberta ou
// ausência (férias: qualquer fluxo é vazamento). O sensor devolve pulsos
// por segundo, com ruído, igual ao hardware real, para a lógica (medidor
// + detector de vazamento + rateio) ser testada de ponta a ponta no
// navegador.
//
// O modelo é determinístico quando recebe uma função de ruído (os testes
// passam `() => 0`); no app, o ruído usa Math.random. Um passo de
// simulação é 1 minuto; dentro do minuto, os pulsos são distribuídos por
// segundo, como o firmware os contaria.

import { litersToPulses } from "./flow.js";

/** Perfil de uso diário de uma unidade (L/min por faixa de hora). */
export interface UsageProfile {
  /** Vazão base de madrugada (00:00–05:59), em L/min. */
  nightLMin: number;
  /** Pico da manhã (06:00–08:59), em L/min. */
  morningLMin: number;
  /** Uso do dia (09:00–17:59), em L/min. */
  dayLMin: number;
  /** Pico da noite (18:00–23:59), em L/min. */
  eveningLMin: number;
}

export const DEFAULT_PROFILE: UsageProfile = Object.freeze({
  nightLMin: 0,
  morningLMin: 8,
  dayLMin: 1.5,
  eveningLMin: 6,
}) as UsageProfile;

/** Cenários do simulador (o app só aceita estes — A9). */
export const SCENARIOS = {
  normal: {
    label: "Normal",
    description: "Uso típico de uma família: picos de manhã e à noite, zero de madrugada.",
  },
  vazamento: {
    label: "Vazamento",
    description: "Vazamento de 2 L/min contínuos somado ao uso normal — some na conta sem o alerta.",
  },
  gotejamento: {
    label: "Gotejamento",
    description: "Torneira pingando a 0,2 L/min sem parar — pouco por minuto, muito no mês.",
  },
  torneira: {
    label: "Torneira aberta",
    description: "Torneira esquecida aberta a 12 L/min — o consumo dispara em horas.",
  },
  ausencia: {
    label: "Ausência (férias)",
    description: "Ninguém em casa: qualquer fluxo é vazamento.",
  },
} as const;

/** Chaves de cenário válidas. */
export type ScenarioKey = keyof typeof SCENARIOS;

/** Cenário válido é chave PRÓPRIA — "toString"/"constructor" (herdadas de
 * Object.prototype) não são cenários (auditoria 12/12). */
export function isScenarioKey(value: unknown): value is ScenarioKey {
  return typeof value === "string" && Object.hasOwn(SCENARIOS, value);
}

/** Ruído do YF-S201: ±2% na contagem de pulsos por segundo. */
export const SENSOR_NOISE_RATIO = 0.02;

function baseFlowLMin(profile: UsageProfile, minuteOfDay: number): number {
  if (minuteOfDay < 360) return profile.nightLMin;
  if (minuteOfDay < 540) return profile.morningLMin;
  if (minuteOfDay < 1080) return profile.dayLMin;
  return profile.eveningLMin;
}

function scenarioExtraLMin(scenario: ScenarioKey): number {
  switch (scenario) {
    case "normal":
      return 0;
    case "vazamento":
      return 2;
    case "gotejamento":
      return 0.2;
    case "torneira":
      return 12;
    case "ausencia":
      return 0;
  }
}

/** Vazão instantânea (L/min) do cenário num minuto do dia. */
export function flowAtMinute(
  scenario: ScenarioKey,
  minuteOfDay: number,
  profile: UsageProfile = DEFAULT_PROFILE,
): number {
  if (!isScenarioKey(scenario)) throw new Error(`cenário inválido: ${String(scenario)}`);
  if (!Number.isFinite(minuteOfDay)) throw new Error(`minuto do dia inválido: ${String(minuteOfDay)}`);
  const minute = Math.min(Math.max(Math.floor(minuteOfDay), 0), 1439);
  // Uso real é intermitente: ninguém deixa a água correndo 60 min
  // seguidos. Dentro de cada hora, a água corre 25 min e para 35 — por
  // isso o uso normal NUNCA dispara o detector de vazamento (limiar: 30
  // min contínuos). O vazamento, ao contrário, não para: ele soma uma
  // vazão contínua por cima do perfil, em qualquer minuto.
  const base =
    scenario === "ausencia" || minute % 60 >= 25
      ? 0
      : baseFlowLMin(profile, minute);
  return base + scenarioExtraLMin(scenario);
}

export class VirtualFlowSensor {
  private readonly noise: () => number;
  private readonly history: number[] = [];

  constructor(
    private scenario: ScenarioKey = "normal",
    private readonly profile: UsageProfile = DEFAULT_PROFILE,
    noise: () => number = () => (Math.random() * 2 - 1) * SENSOR_NOISE_RATIO,
  ) {
    if (!isScenarioKey(scenario)) throw new Error(`cenário inválido: ${String(scenario)}`);
    this.noise = noise;
  }

  get currentScenario(): ScenarioKey {
    return this.scenario;
  }

  setScenario(scenario: ScenarioKey): void {
    if (!isScenarioKey(scenario)) throw new Error(`cenário inválido: ${String(scenario)}`);
    this.scenario = scenario;
  }

  /**
   * Gera os pulsos de 1 minuto de simulação, distribuídos por segundo.
   * Devolve a lista de pulsos por segundo (60 valores) para o medidor
   * contar como o firmware contaria — 1 chamada por segundo.
   */
  pulsesPerSecond(minuteOfDay: number): number[] {
    const flow = flowAtMinute(this.scenario, minuteOfDay, this.profile);
    const out: number[] = [];
    for (let s = 0; s < 60; s++) {
      const noisy = flow * (1 + this.noise());
      const liters = Math.max(0, noisy) / 60;
      out.push(litersToPulses(liters));
    }
    this.history.push(flow);
    if (this.history.length > 1440) this.history.shift();
    return out;
  }

  /** Vazão (L/min) do minuto simulado, sem ruído — para o painel. */
  flowLMin(minuteOfDay: number): number {
    return flowAtMinute(this.scenario, minuteOfDay, this.profile);
  }

  /** Últimas vazões simuladas (para o gráfico do painel). */
  get readings(): readonly number[] {
    return this.history;
  }
}
