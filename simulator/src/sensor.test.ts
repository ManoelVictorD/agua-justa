// Testes do sensor virtual (sensor.ts) — perfis de uso + cenários.
import { describe, expect, it } from "vitest";
import {
  SCENARIOS,
  VirtualFlowSensor,
  flowAtMinute,
} from "./sensor.js";

describe("flowAtMinute", () => {
  it("normal: zero de madrugada, pico de manhã, pouco durante o dia", () => {
    expect(flowAtMinute("normal", 3 * 60)).toBe(0);
    expect(flowAtMinute("normal", 7 * 60)).toBe(8);
    expect(flowAtMinute("normal", 12 * 60)).toBe(1.5);
    expect(flowAtMinute("normal", 20 * 60)).toBe(6);
  });

  it("vazamento soma 2 L/min em qualquer hora — inclusive de madrugada", () => {
    expect(flowAtMinute("vazamento", 3 * 60)).toBe(2);
    expect(flowAtMinute("vazamento", 7 * 60)).toBe(10);
  });

  it("ausência é zero o dia todo", () => {
    for (const m of [0, 360, 540, 1080, 1439]) {
      expect(flowAtMinute("ausencia", m)).toBe(0);
    }
  });

  it("gotejamento e torneira somam o extra ao uso normal", () => {
    expect(flowAtMinute("gotejamento", 12 * 60)).toBeCloseTo(1.7, 10);
    expect(flowAtMinute("torneira", 12 * 60)).toBeCloseTo(13.5, 10);
  });

  it("minuto fora da faixa é preso a 0–1439", () => {
    expect(flowAtMinute("normal", -5)).toBe(flowAtMinute("normal", 0));
    expect(flowAtMinute("normal", 2000)).toBe(flowAtMinute("normal", 1439));
  });
});

describe("VirtualFlowSensor", () => {
  it("pulsesPerSecond devolve 60 valores por minuto; soma bate com a vazão", () => {
    // Sem ruído: 6 L/min por 1 min = 6 L = 2 700 pulsos.
    const sensor = new VirtualFlowSensor("normal", undefined, () => 0);
    const pulses = sensor.pulsesPerSecond(20 * 60);
    expect(pulses).toHaveLength(60);
    const total = pulses.reduce((a, b) => a + b, 0);
    expect(total).toBe(2700);
  });

  it("de madrugada, o cenário normal gera zero pulsos", () => {
    const sensor = new VirtualFlowSensor("normal", undefined, () => 0);
    const pulses = sensor.pulsesPerSecond(3 * 60);
    expect(pulses.reduce((a, b) => a + b, 0)).toBe(0);
  });

  it("vazamento de madrugada gera pulsos sem parar", () => {
    const sensor = new VirtualFlowSensor("vazamento", undefined, () => 0);
    const pulses = sensor.pulsesPerSecond(3 * 60);
    // 2 L/min × 1 min = 2 L = 900 pulsos.
    expect(pulses.reduce((a, b) => a + b, 0)).toBe(900);
  });

  it("setScenario rejeita cenário inválido", () => {
    const sensor = new VirtualFlowSensor();
    expect(() => sensor.setScenario("inexistente" as never)).toThrow();
  });

  it("todos os cenários têm rótulo e descrição", () => {
    for (const key of Object.keys(SCENARIOS)) {
      const s = SCENARIOS[key as keyof typeof SCENARIOS];
      expect(s.label.length).toBeGreaterThan(0);
      expect(s.description.length).toBeGreaterThan(0);
    }
  });
});

describe("auditoria 12/12 — cenário herdado de Object.prototype", () => {
  it.each(["toString", "constructor", "hasOwnProperty", "__proto__"])(
    "setScenario rejeita %s",
    (key) => {
      const sensor = new VirtualFlowSensor();
      expect(() => sensor.setScenario(key as never)).toThrow();
      expect(sensor.currentScenario).toBe("normal");
    },
  );
  it("construtor e flowAtMinute rejeitam cenário herdado e minuto NaN", () => {
    expect(() => new VirtualFlowSensor("toString" as never)).toThrow();
    expect(() => flowAtMinute("constructor" as never, 60)).toThrow();
    expect(() => flowAtMinute("normal", Number.NaN)).toThrow();
  });
});
