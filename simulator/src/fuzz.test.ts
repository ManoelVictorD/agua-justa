// Fuzzing leve (A46) — entradas aleatórias determinísticas nunca podem
// quebrar os módulos: sem exceção não tratada, sem NaN no resultado, sem
// estado inválido. O gerador é um PRNG com semente fixa (mulberry32) para
// a corrida ser reproduzível no CI.
import { describe, expect, it } from "vitest";
import { apportion, volumetricCostBRL, type Tariff, type UnitInput } from "./billing.js";
import { FlowMeter } from "./flow.js";
import { LeakDetector } from "./leak.js";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("fuzz — FlowMeter", () => {
  it("1 000 lotes aleatórios de pulsos nunca quebram nem inventam litros", () => {
    const rand = mulberry32(42);
    const meter = new FlowMeter();
    let t = 0;
    for (let i = 0; i < 1000; i++) {
      // Pulsos de -100 a 100 000 (inclui inválidos e absurdos).
      const pulses = Math.floor(rand() * 100_100) - 100;
      t += 1000;
      expect(() => meter.addPulses(pulses, t)).not.toThrow();
      expect(Number.isFinite(meter.totalLiters)).toBe(true);
      expect(meter.totalLiters).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("fuzz — LeakDetector", () => {
  it("1 000 vazões aleatórias nunca quebram e o estado é sempre válido", () => {
    const rand = mulberry32(7);
    const d = new LeakDetector();
    let t = 0;
    for (let i = 0; i < 1000; i++) {
      const flow = rand() * 40 - 5; // -5 a 35 L/min (inclui inválidos)
      const minute = Math.floor(rand() * 1440);
      t += 60_000;
      let events;
      expect(() => {
        events = d.feed(flow, minute, t);
      }).not.toThrow();
      expect(["SEM_VAZAMENTO", "VAZAMENTO", "GOTEJAMENTO", "VAZAMENTO_MADRUGADA"]).toContain(
        d.current,
      );
      expect(Array.isArray(events)).toBe(true);
    }
  });
});

describe("fuzz — billing", () => {
  it("200 tarifas e prédios aleatórios: o rateio sempre fecha e nunca dá NaN", () => {
    const rand = mulberry32(99);
    for (let i = 0; i < 200; i++) {
      const tariff: Tariff = {
        fixedFeeBRL: Math.floor(rand() * 100),
        tiers: [
          { upToM3: 10, pricePerM3: rand() * 10 },
          { upToM3: 20, pricePerM3: rand() * 10 },
          { upToM3: Infinity, pricePerM3: rand() * 10 },
        ],
        commonAreaM3: Math.floor(rand() * 50),
      };
      const n = 1 + Math.floor(rand() * 12);
      const units: UnitInput[] = Array.from({ length: n }, (_, j) => ({
        id: `u${j}`,
        label: `Un. ${j}`,
        areaM2: 20 + rand() * 150,
        consumptionLiters: Math.floor(rand() * 60_000),
      }));
      const r = apportion(units, tariff);
      for (const u of r.units) {
        expect(Number.isFinite(u.measuredBRL)).toBe(true);
        expect(Number.isFinite(u.idealFractionBRL)).toBe(true);
        expect(u.measuredBRL).toBeGreaterThanOrEqual(0);
      }
      expect(Math.abs(r.measuredTotalBRL - r.totalBRL)).toBeLessThanOrEqual(n * 0.01 + 0.001);
      expect(volumetricCostBRL(r.totalM3, tariff)).toBeGreaterThanOrEqual(0);
    }
  });
});
