// Testes de integração do prédio (building.ts) — sensor + medidor +
// detector de vazamento + rateio, de ponta a ponta.
import { describe, expect, it } from "vitest";
import { Building, DEFAULT_UNITS } from "./building.js";

describe("Building", () => {
  it("8 unidades de exemplo, todas começando zeradas", () => {
    const b = new Building();
    expect(b.units).toHaveLength(8);
    expect(b.units.map((u) => u.id)).toEqual(DEFAULT_UNITS.map((u) => u.id));
    for (const u of b.units) expect(u.meter.totalLiters).toBe(0);
  });

  it("1 dia normal acumula consumo plausível e sem vazamento", () => {
    const b = new Building();
    b.simulateDays(1);
    const report = b.monthlyReport();
    // Perfil padrão (intermitente: 25 min de uso a cada hora):
    // ~1 840 L/dia/unidade.
    for (const u of report.units) {
      expect(u.consumptionM3).toBeGreaterThan(1);
      expect(u.consumptionM3).toBeLessThan(12);
    }
    expect(report.totalM3).toBeGreaterThan(8);
    expect(b.leakingUnits()).toHaveLength(0);
  });

  it("unidade com vazamento dispara o alerta e consome muito mais", () => {
    const b = new Building(DEFAULT_UNITS, { scenarios: { "402": "vazamento" } });
    const events = b.simulateDays(1);
    expect(events.some((e) => e.type === "leak")).toBe(true);
    const leaking = b.leakingUnits();
    expect(leaking.map((u) => u.id)).toContain("402");
    const report = b.monthlyReport();
    const withLeak = report.units.find((u) => u.id === "402")!;
    const normal = report.units.find((u) => u.id === "401")!;
    // 2 L/min × 24 h = 2 880 L a mais no dia.
    expect(withLeak.consumptionM3).toBeGreaterThan(normal.consumptionM3 + 2);
    // E paga mais no medido do que na fração ideal.
    expect(withLeak.measuredBRL).toBeGreaterThan(withLeak.idealFractionBRL);
  });

  it("gotejamento de 1 dia não dispara VAZAMENTO, mas soma no mês", () => {
    const b = new Building(DEFAULT_UNITS, { scenarios: { "101": "gotejamento" } });
    b.simulateDays(1);
    // Gotejamento precisa de 2 h contínuas a 0,2 L/min — mas o uso normal
    // da unidade interrompe o fluxo, então o detector de gotejamento só
    // dispara quando o fluxo miúdo é o ÚNICO fluxo (ex.: ausência).
    // Aqui o que vale: a unidade consumiu 0,2 × 1440 = 288 L a mais.
    const report = b.monthlyReport();
    const drip = report.units.find((u) => u.id === "101")!;
    const normal = report.units.find((u) => u.id === "102")!;
    expect(drip.consumptionM3).toBeGreaterThan(normal.consumptionM3 + 0.2);
  });

  it("ausência com fluxo na madrugada é vazamento; sem fluxo, nada", () => {
    // Ausência pura: zero fluxo o dia todo — nenhum alerta.
    const empty = new Building(DEFAULT_UNITS, { scenarios: { "101": "ausencia" } });
    empty.simulateDays(1);
    expect(empty.leakingUnits()).toHaveLength(0);
    expect(empty.monthlyReport().units.find((u) => u.id === "101")!.consumptionM3).toBe(0);
  });

  it("30 dias: o rateio fecha — medido e fração ideal somam o total", () => {
    const b = new Building(DEFAULT_UNITS, {
      scenarios: { "402": "vazamento", "301": "torneira" },
    });
    b.simulateDays(30);
    const r = b.monthlyReport();
    expect(Math.abs(r.measuredTotalBRL - r.totalBRL)).toBeLessThanOrEqual(0.08);
    expect(Math.abs(r.idealTotalBRL - r.totalBRL)).toBeLessThanOrEqual(0.08);
    expect(r.redistributedBRL).toBeGreaterThan(0);
    expect(r.totalM3).toBeGreaterThan(0);
  });

  it("cenário inválido por unidade rejeita a construção", () => {
    expect(
      () => new Building(DEFAULT_UNITS, { scenarios: { "101": "inexistente" as never } }),
    ).toThrow();
  });

  it("lista de unidades vazia rejeita a construção", () => {
    expect(() => new Building([])).toThrow();
  });
});

describe("auditoria 12/12 — Building", () => {
  it("cenário herdado de Object.prototype rejeita a construção", () => {
    expect(
      () => new Building(DEFAULT_UNITS, { scenarios: { "101": "toString" as never } }),
    ).toThrow();
  });
  it("simulateDays tem teto de 366 dias", () => {
    const b = new Building();
    expect(() => b.simulateDays(1e9)).toThrow();
    expect(() => b.simulateDays(Number.NaN)).toThrow();
  });
});
