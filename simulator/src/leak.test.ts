// Testes do detector de vazamento (leak.ts) — fluxo contínuo anômalo.
import { describe, expect, it } from "vitest";
import {
  LeakDetector,
  leakAction,
  leakLabel,
  validateLeakConfig,
  DEFAULT_LEAK_CONFIG,
} from "./leak.js";

const MIN = 60_000;

function feedMinutes(
  detector: LeakDetector,
  flowLMin: number,
  minutes: number,
  startMs = 0,
  minuteOfDay = 12 * 60,
) {
  const events = [];
  for (let i = 0; i < minutes; i++) {
    events.push(...detector.feed(flowLMin, minuteOfDay, startMs + i * MIN));
  }
  return events;
}

describe("validateLeakConfig", () => {
  it("configuração padrão é válida", () => {
    expect(validateLeakConfig(DEFAULT_LEAK_CONFIG)).toEqual([]);
  });

  it("rejeita limiares fora da faixa e gotejamento maior que vazamento", () => {
    expect(
      validateLeakConfig({ ...DEFAULT_LEAK_CONFIG, minFlowLMin: 0 }),
    ).not.toEqual([]);
    expect(
      validateLeakConfig({ ...DEFAULT_LEAK_CONFIG, dripMinFlowLMin: 1 }),
    ).not.toEqual([]);
    expect(
      validateLeakConfig({ ...DEFAULT_LEAK_CONFIG, nightEndMin: 60 }),
    ).not.toEqual([]);
  });

  it("construtor rejeita configuração inválida", () => {
    expect(() => new LeakDetector({ ...DEFAULT_LEAK_CONFIG, continuousMinutes: 0 })).toThrow();
  });
});

describe("LeakDetector — vazamento", () => {
  it("fluxo de 2 L/min por 30 min dispara VAZAMENTO (1 evento só)", () => {
    const d = new LeakDetector();
    const events = feedMinutes(d, 2, 35);
    expect(d.current).toBe("VAZAMENTO");
    expect(events.filter((e) => e.type === "leak")).toHaveLength(1);
    expect(events.find((e) => e.type === "leak")?.continuousMin).toBeGreaterThanOrEqual(30);
  });

  it("29 min de fluxo não disparam — o limiar é 30", () => {
    const d = new LeakDetector();
    feedMinutes(d, 2, 29);
    expect(d.current).toBe("SEM_VAZAMENTO");
  });

  it("pausa no fluxo zera a contagem — uso normal não vira vazamento", () => {
    const d = new LeakDetector();
    feedMinutes(d, 8, 20); // banho de 20 min
    feedMinutes(d, 0, 5); // pausa
    feedMinutes(d, 8, 20);
    expect(d.current).toBe("SEM_VAZAMENTO");
    expect(d.continuousMinutes).toBeLessThan(30);
  });

  it("quando o fluxo para, o estado volta e emite 'cleared'", () => {
    const d = new LeakDetector();
    feedMinutes(d, 2, 35);
    expect(d.current).toBe("VAZAMENTO");
    const events = feedMinutes(d, 0, 2, 35 * MIN);
    expect(d.current).toBe("SEM_VAZAMENTO");
    expect(events.some((e) => e.type === "cleared")).toBe(true);
  });

  it("fluxo abaixo de 0,5 L/min não é VAZAMENTO (é gotejamento, com 2 h)", () => {
    const d = new LeakDetector();
    feedMinutes(d, 0.3, 60);
    expect(d.current).toBe("SEM_VAZAMENTO");
  });
});

describe("LeakDetector — gotejamento", () => {
  it("0,2 L/min por 2 h dispara GOTEJAMENTO", () => {
    const d = new LeakDetector();
    feedMinutes(d, 0.2, 125);
    expect(d.current).toBe("GOTEJAMENTO");
  });

  it("gotejamento de 1 h não dispara", () => {
    const d = new LeakDetector();
    feedMinutes(d, 0.2, 60);
    expect(d.current).toBe("SEM_VAZAMENTO");
  });
});

describe("LeakDetector — madrugada", () => {
  it("0,5 L/min às 03:00 por 15 min dispara VAZAMENTO_MADRUGADA", () => {
    const d = new LeakDetector();
    const events = feedMinutes(d, 0.5, 20, 0, 3 * 60);
    expect(d.current).toBe("VAZAMENTO_MADRUGADA");
    expect(events.some((e) => e.type === "night-leak")).toBe(true);
  });

  it("o mesmo fluxo ao meio-dia não é vazamento de madrugada", () => {
    const d = new LeakDetector();
    feedMinutes(d, 0.5, 20, 0, 12 * 60);
    expect(d.current).toBe("SEM_VAZAMENTO");
  });

  it("0,1 L/min de madrugada não dispara (abaixo do limiar noturno)", () => {
    const d = new LeakDetector();
    feedMinutes(d, 0.1, 20, 0, 3 * 60);
    expect(d.current).toBe("SEM_VAZAMENTO");
  });
});

describe("LeakDetector — robustez (A10)", () => {
  it("vazão inválida (NaN, negativa) é tratada como zero, sem quebrar", () => {
    const d = new LeakDetector();
    expect(d.feed(Number.NaN, 12 * 60, 0)).toEqual([]);
    expect(d.feed(-3, 12 * 60, MIN)).toEqual([]);
    expect(d.current).toBe("SEM_VAZAMENTO");
  });

  it("rótulos e ações existem para todos os estados", () => {
    for (const s of ["SEM_VAZAMENTO", "VAZAMENTO", "GOTEJAMENTO", "VAZAMENTO_MADRUGADA"] as const) {
      expect(leakLabel(s).length).toBeGreaterThan(0);
      expect(leakAction(s).length).toBeGreaterThan(0);
    }
  });
});

describe("auditoria 12/12 — relógio e lacuna de observação", () => {
  it("nowMs NaN não envenena o detector: vazamento posterior ainda declara", () => {
    const d = new LeakDetector();
    d.feed(1, 12 * 60, 0);
    expect(d.feed(1, 12 * 60, Number.NaN)).toEqual([]);
    const events = feedMinutes(d, 1, 35, MIN);
    expect(events.some((e) => e.type === "leak")).toBe(true);
    expect(d.current).toBe("VAZAMENTO");
  });
  it("nowMs retrocedente é ignorado sem tocar no estado", () => {
    const d = new LeakDetector();
    d.feed(1, 12 * 60, 10 * MIN);
    expect(d.feed(1, 12 * 60, 0)).toEqual([]);
    expect(d.continuousMinutes).toBe(0);
  });
  it("lacuna de 10 h entre leituras não declara vazamento sem continuidade", () => {
    const d = new LeakDetector();
    d.feed(1, 12 * 60, 0);
    const events = d.feed(1, 12 * 60, 10 * 60 * MIN);
    expect(events).toEqual([]);
    expect(d.current).toBe("SEM_VAZAMENTO");
    expect(d.continuousMinutes).toBe(0);
  });
});
