// Testes do medidor de fluxo (flow.ts) — pulsos → litros → vazão.
import { describe, expect, it } from "vitest";
import {
  FlowMeter,
  MAX_FLOW_L_MIN,
  PULSES_PER_LITER,
  flowRateLMin,
  isValidPulseCount,
  litersToPulses,
  pulsesToLiters,
} from "./flow.js";

describe("pulsesToLiters / litersToPulses", () => {
  it("450 pulsos = 1 litro (fator do YF-S201)", () => {
    expect(pulsesToLiters(450)).toBe(1);
    expect(pulsesToLiters(4500)).toBe(10);
    expect(pulsesToLiters(0)).toBe(0);
  });

  it("1 litro = 450 pulsos; meio litro arredonda", () => {
    expect(litersToPulses(1)).toBe(450);
    expect(litersToPulses(2.5)).toBe(1125);
    expect(litersToPulses(0)).toBe(0);
  });

  it("entrada inválida retorna 0 — nunca quebra (A10)", () => {
    expect(pulsesToLiters(-10)).toBe(0);
    expect(pulsesToLiters(Number.NaN)).toBe(0);
    expect(pulsesToLiters(Infinity)).toBe(0);
    expect(litersToPulses(-1)).toBe(0);
    expect(litersToPulses(Number.NaN)).toBe(0);
  });
});

describe("flowRateLMin", () => {
  it("450 pulsos em 60 s = 1 L/min", () => {
    expect(flowRateLMin(450, 60)).toBeCloseTo(1, 10);
  });

  it("225 pulsos em 30 s = 1 L/min", () => {
    expect(flowRateLMin(225, 30)).toBeCloseTo(1, 10);
  });

  it("janela inválida retorna 0", () => {
    expect(flowRateLMin(450, 0)).toBe(0);
    expect(flowRateLMin(450, -5)).toBe(0);
    expect(flowRateLMin(450, Number.NaN)).toBe(0);
    expect(flowRateLMin(-1, 60)).toBe(0);
  });
});

describe("isValidPulseCount", () => {
  it("aceita inteiro maior ou igual a 0", () => {
    expect(isValidPulseCount(0)).toBe(true);
    expect(isValidPulseCount(450)).toBe(true);
  });

  it("rejeita negativo, fracionário, NaN, string e null", () => {
    expect(isValidPulseCount(-1)).toBe(false);
    expect(isValidPulseCount(1.5)).toBe(false);
    expect(isValidPulseCount(Number.NaN)).toBe(false);
    expect(isValidPulseCount("450")).toBe(false);
    expect(isValidPulseCount(null)).toBe(false);
    expect(isValidPulseCount(undefined)).toBe(false);
  });
});

describe("FlowMeter", () => {
  it("acumula pulsos e totaliza em litros e m³", () => {
    const meter = new FlowMeter();
    // 8 L/min por 60 s = 8 L — 1 chamada por segundo, como o firmware.
    for (let s = 0; s < 60; s++) meter.addPulses(60, s * 1000);
    expect(meter.totalLiters).toBeCloseTo(8, 6);
    expect(meter.totalM3).toBeCloseTo(0.008, 6);
    expect(meter.currentState).toBe("NORMAL");
  });

  it("vazão instantânea reflete os últimos 10 s", () => {
    const meter = new FlowMeter();
    // 6 L/min: 45 pulsos/s.
    for (let s = 0; s < 20; s++) meter.addPulses(45, s * 1000);
    // A janela cobre 10 s exatos (10 entradas de 45 pulsos = 6 L/min).
    expect(meter.flowRateLMin(19_500)).toBeCloseTo(6, 6);
    // Sem fluxo por 11 s, a janela esvazia.
    expect(meter.flowRateLMin(31_000)).toBeCloseTo(0, 6);
  });

  it("rejeita pulsos inválidos sem acumular nem quebrar", () => {
    const meter = new FlowMeter();
    expect(meter.addPulses(-5, 1000)).toBe(false);
    expect(meter.addPulses(Number.NaN, 1000)).toBe(false);
    expect(meter.addPulses(1.5, 1000)).toBe(false);
    expect(meter.totalLiters).toBe(0);
    expect(meter.currentState).toBe("NORMAL");
  });

  it("lote absurdo de pulsos vira FALHA e não acumula", () => {
    const meter = new FlowMeter();
    // 100 000 pulsos num segundo = 13 333 L/min — impossível no YF-S201.
    expect(meter.addPulses(100_000, 1000)).toBe(false);
    expect(meter.currentState).toBe("FALHA");
    expect(meter.totalLiters).toBe(0);
  });

  it("vazão sustentada acima do máximo físico vira FALHA", () => {
    const meter = new FlowMeter();
    // 35 L/min = 262,5 pulsos/s — acima dos 30 L/min do sensor.
    for (let s = 0; s < 12; s++) meter.addPulses(263, s * 1000);
    expect(meter.currentState).toBe("FALHA");
  });

  it("leitura plausível tira da FALHA e a acumulação recomeça", () => {
    const meter = new FlowMeter();
    meter.addPulses(100_000, 1000);
    expect(meter.currentState).toBe("FALHA");
    // 11 s sem fluxo esvaziam a janela; depois, fluxo normal.
    meter.addPulses(0, 12_000);
    expect(meter.addPulses(45, 13_000)).toBe(true);
    expect(meter.currentState).toBe("NORMAL");
    expect(meter.totalLiters).toBeCloseTo(0.1, 6);
  });

  it("reset zera o acumulado", () => {
    const meter = new FlowMeter();
    // 450 pulsos contados ao longo de 60 s = 1 L a 1 L/min.
    meter.addPulses(450, 60_000, 60_000);
    expect(meter.totalLiters).toBe(1);
    meter.reset();
    expect(meter.totalLiters).toBe(0);
    expect(meter.totalM3).toBe(0);
    expect(meter.currentState).toBe("NORMAL");
  });

  it("constante do sensor: 450 pulsos/L", () => {
    expect(PULSES_PER_LITER).toBe(450);
    expect(MAX_FLOW_L_MIN).toBe(30);
  });
});

describe("auditoria 12/12 — janela do medidor", () => {
  it("muitas chamadas no mesmo instante fundem sem inflar a vazão", () => {
    const meter = new FlowMeter();
    for (let i = 0; i < 1000; i++) expect(meter.addPulses(1, 1000, 60_000)).toBe(true);
    expect(meter.totalLiters).toBeCloseTo(1000 / 450, 10);
    expect(meter.flowRateLMin(1000)).toBeCloseTo(1000 / 450 / (10 / 60), 10);
  });
  it("relógio retrocedente não mantém entradas vencidas na janela", () => {
    const meter = new FlowMeter();
    meter.addPulses(450, 0, 60_000);
    expect(meter.flowRateLMin(60_000)).toBe(0);
  });
});
