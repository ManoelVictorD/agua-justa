// agua-justa — prédio simulado: N unidades, 1 medidor cada.
//
// Junta as peças: cada unidade tem um sensor virtual, um medidor de
// pulsos e um detector de vazamento. `simulateDay()` avança o relógio
// minuto a minuto (1 dia = 1 440 passos) e `monthlyReport()` fecha o
// mês com o rateio medido vs fração ideal. É o motor do painel web e o
// que os testes de integração exercem de ponta a ponta.
//
// O relógio é simulado (ms desde o início + minuto do dia): nada aqui
// depende de `Date.now()` — o mesmo cenário sempre dá o mesmo resultado.

import {
  apportion,
  DEFAULT_TARIFF,
  type Apportionment,
  type Tariff,
  type UnitInput,
} from "./billing.js";
import { FlowMeter } from "./flow.js";
import { LeakDetector, type LeakEvent, type LeakState } from "./leak.js";
import { isScenarioKey, VirtualFlowSensor, type ScenarioKey } from "./sensor.js";

export interface SimulatedUnit {
  id: string;
  label: string;
  areaM2: number;
  scenario: ScenarioKey;
  meter: FlowMeter;
  leak: LeakDetector;
  sensor: VirtualFlowSensor;
  leakEvents: LeakEvent[];
  leakState: LeakState;
}

export interface BuildingOptions {
  tariff?: Tariff;
  /** Cenário por unidade (padrão: "normal" para todas). */
  scenarios?: Record<string, ScenarioKey>;
}

const MINUTES_PER_DAY = 1440;

/** Prédio com 8 unidades de exemplo (áreas típicas de 45–120 m²). */
export const DEFAULT_UNITS: UnitInput[] = [
  { id: "101", label: "Ap. 101", areaM2: 60, consumptionLiters: 0 },
  { id: "102", label: "Ap. 102", areaM2: 60, consumptionLiters: 0 },
  { id: "201", label: "Ap. 201", areaM2: 75, consumptionLiters: 0 },
  { id: "202", label: "Ap. 202", areaM2: 75, consumptionLiters: 0 },
  { id: "301", label: "Ap. 301", areaM2: 90, consumptionLiters: 0 },
  { id: "302", label: "Ap. 302", areaM2: 90, consumptionLiters: 0 },
  { id: "401", label: "Ap. 401", areaM2: 120, consumptionLiters: 0 },
  { id: "402", label: "Ap. 402", areaM2: 120, consumptionLiters: 0 },
];

export class Building {
  readonly units: SimulatedUnit[];
  private readonly tariff: Tariff;
  private nowMs = 0;
  private minuteOfDay = 0;

  constructor(units: UnitInput[] = DEFAULT_UNITS, options: BuildingOptions = {}) {
    if (units.length === 0) throw new Error("é preciso ao menos uma unidade");
    this.tariff = options.tariff ?? DEFAULT_TARIFF;
    this.units = units.map((u) => {
      const scenario = options.scenarios?.[u.id] ?? "normal";
      if (!isScenarioKey(scenario)) throw new Error(`cenário inválido para ${u.id}: ${String(scenario)}`);
      return {
        id: u.id,
        label: u.label,
        areaM2: u.areaM2,
        scenario,
        meter: new FlowMeter(),
        leak: new LeakDetector(),
        sensor: new VirtualFlowSensor(scenario, undefined, () => 0),
        leakEvents: [],
        leakState: "SEM_VAZAMENTO" as LeakState,
      };
    });
  }

  /** Relógio simulado (ms). */
  get clockMs(): number {
    return this.nowMs;
  }

  /** Minuto do dia (0–1439). */
  get clockMinute(): number {
    return this.minuteOfDay;
  }

  get currentTariff(): Tariff {
    return this.tariff;
  }

  /** Avança 1 minuto de simulação para todas as unidades. */
  stepMinute(): LeakEvent[] {
    const events: LeakEvent[] = [];
    for (const unit of this.units) {
      const pulses = unit.sensor.pulsesPerSecond(this.minuteOfDay);
      pulses.forEach((p, s) => {
        // Cada pulso cai no segundo em que foi contado — sem isso, o
        // minuto inteiro cairia num só instante e a vazão instantânea
        // (janela de 10 s) estouraria o máximo físico do sensor.
        unit.meter.addPulses(p, this.nowMs + s * 1000);
      });
      const flow = unit.sensor.flowLMin(this.minuteOfDay);
      const leakEvents = unit.leak.feed(flow, this.minuteOfDay, this.nowMs);
      unit.leakState = unit.leak.current;
      unit.leakEvents.push(...leakEvents);
      events.push(...leakEvents);
    }
    this.nowMs += 60000;
    this.minuteOfDay = (this.minuteOfDay + 1) % MINUTES_PER_DAY;
    return events;
  }

  /** Simula `days` dias inteiros (padrão: 1). */
  simulateDays(days: number): LeakEvent[] {
    // Teto de 366 dias por chamada: sem teto, days=1e9 travaria o painel
    // num loop de ~1,44 bilhão de minutos (auditoria 12/12).
    if (!Number.isFinite(days) || days <= 0 || days > 366) {
      throw new Error(`dias de simulação inválidos (1–366): ${String(days)}`);
    }
    const events: LeakEvent[] = [];
    const minutes = Math.floor(days) * MINUTES_PER_DAY;
    for (let i = 0; i < minutes; i++) events.push(...this.stepMinute());
    return events;
  }

  /** Unidades com vazamento ativo agora. */
  leakingUnits(): SimulatedUnit[] {
    return this.units.filter((u) => u.leakState !== "SEM_VAZAMENTO");
  }

  /** Fecha o mês: consumo medido de cada unidade + rateio. */
  monthlyReport(): Apportionment {
    const inputs: UnitInput[] = this.units.map((u) => ({
      id: u.id,
      label: u.label,
      areaM2: u.areaM2,
      consumptionLiters: Math.round(u.meter.totalLiters),
    }));
    return apportion(inputs, this.tariff);
  }
}
