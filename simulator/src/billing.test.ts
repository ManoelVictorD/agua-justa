// Testes do rateio (billing.ts) — tarifa por faixas + medido vs fração ideal.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_TARIFF,
  apportion,
  formatBRL,
  roundBRL,
  validateTariff,
  validateUnits,
  volumetricCostBRL,
  type Tariff,
  type UnitInput,
} from "./billing.js";

const TARIFF: Tariff = {
  fixedFeeBRL: 25,
  tiers: [
    { upToM3: 10, pricePerM3: 4.5 },
    { upToM3: 20, pricePerM3: 6.2 },
    { upToM3: Infinity, pricePerM3: 8.9 },
  ],
  commonAreaM3: 8,
};

const TWO_UNITS: UnitInput[] = [
  { id: "101", label: "Ap. 101", areaM2: 50, consumptionLiters: 10_000 },
  { id: "102", label: "Ap. 102", areaM2: 100, consumptionLiters: 20_000 },
];

describe("validateTariff", () => {
  it("tarifa padrão é válida", () => {
    expect(validateTariff(DEFAULT_TARIFF)).toEqual([]);
    expect(validateTariff(TARIFF)).toEqual([]);
  });

  it("rejeita taxa fixa negativa, faixa sem infinito e faixa fora de ordem", () => {
    expect(validateTariff({ ...TARIFF, fixedFeeBRL: -1 })).not.toEqual([]);
    expect(
      validateTariff({ ...TARIFF, tiers: [{ upToM3: 10, pricePerM3: 4.5 }] }),
    ).not.toEqual([]);
    expect(
      validateTariff({
        ...TARIFF,
        tiers: [
          { upToM3: 20, pricePerM3: 4.5 },
          { upToM3: 10, pricePerM3: 6.2 },
          { upToM3: Infinity, pricePerM3: 8.9 },
        ],
      }),
    ).not.toEqual([]);
  });
});

describe("volumetricCostBRL", () => {
  it("5 m³ na 1ª faixa: 5 × 4,50 = R$ 22,50", () => {
    expect(volumetricCostBRL(5, TARIFF)).toBe(22.5);
  });

  it("10 m³ fecha a 1ª faixa: R$ 45,00", () => {
    expect(volumetricCostBRL(10, TARIFF)).toBe(45);
  });

  it("15 m³ cruza faixas: 10 × 4,50 + 5 × 6,20 = R$ 76,00", () => {
    expect(volumetricCostBRL(15, TARIFF)).toBe(76);
  });

  it("25 m³ cruza as 3 faixas: 45 + 62 + 5 × 8,90 = R$ 151,50", () => {
    expect(volumetricCostBRL(25, TARIFF)).toBe(151.5);
  });

  it("volume inválido retorna 0 (A10)", () => {
    expect(volumetricCostBRL(0, TARIFF)).toBe(0);
    expect(volumetricCostBRL(-3, TARIFF)).toBe(0);
    expect(volumetricCostBRL(Number.NaN, TARIFF)).toBe(0);
  });
});

describe("roundBRL / formatBRL", () => {
  it("arredonda para centavos", () => {
    expect(roundBRL(10.005)).toBe(10.01);
    expect(roundBRL(10.004)).toBe(10);
    expect(roundBRL(Number.NaN)).toBe(0);
  });

  it("formata em pt-BR", () => {
    expect(formatBRL(123.45)).toContain("123,45");
    expect(formatBRL(Number.NaN)).toBe("R$ 0,00");
  });
});

describe("validateUnits", () => {
  it("duas unidades válidas passam", () => {
    expect(validateUnits(TWO_UNITS)).toEqual([]);
  });

  it("rejeita lista vazia, id duplicado, área zero e consumo negativo", () => {
    expect(validateUnits([])).not.toEqual([]);
    expect(
      validateUnits([
        { id: "101", label: "A", areaM2: 50, consumptionLiters: 1000 },
        { id: "101", label: "B", areaM2: 50, consumptionLiters: 1000 },
      ]),
    ).not.toEqual([]);
    expect(
      validateUnits([{ id: "101", label: "A", areaM2: 0, consumptionLiters: 1000 }]),
    ).not.toEqual([]);
    expect(
      validateUnits([{ id: "101", label: "A", areaM2: 50, consumptionLiters: -1 }]),
    ).not.toEqual([]);
  });
});

describe("apportion — medido vs fração ideal", () => {
  it("duas unidades com o mesmo consumo por m² pagam o mesmo nos dois métodos", () => {
    // 101: 50 m², 10 m³; 102: 100 m², 20 m³ — consumo proporcional à área.
    const r = apportion(TWO_UNITS, TARIFF);
    const [a, b] = r.units;
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    // O arredondamento por unidade pode deixar 1 centavo de diferença.
    expect(Math.abs(a!.differenceBRL)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(b!.differenceBRL)).toBeLessThanOrEqual(0.01);
  });

  it("quem consome pouco paga menos no medido — e quem consome muito paga mais", () => {
    const units: UnitInput[] = [
      { id: "101", label: "Ap. 101", areaM2: 50, consumptionLiters: 2_000 },
      { id: "102", label: "Ap. 102", areaM2: 50, consumptionLiters: 30_000 },
    ];
    const r = apportion(units, TARIFF);
    const [economica, gastadora] = r.units;
    // Mesma área, consumos 2 m³ vs 30 m³: a econômica paga menos no medido.
    expect(economica!.measuredBRL).toBeLessThan(economica!.idealFractionBRL);
    expect(gastadora!.measuredBRL).toBeGreaterThan(gastadora!.idealFractionBRL);
    expect(economica!.differenceBRL).toBeLessThan(0);
    expect(gastadora!.differenceBRL).toBeGreaterThan(0);
    // A redistribuição é a soma das diferenças absolutas / 2.
    expect(r.redistributedBRL).toBeGreaterThan(0);
    expect(r.redistributedBRL).toBeCloseTo(Math.abs(economica!.differenceBRL), 2);
  });

  it("os dois rateios somam o total do prédio (a menos de centavos de arredondamento)", () => {
    const r = apportion(TWO_UNITS, TARIFF);
    expect(Math.abs(r.measuredTotalBRL - r.totalBRL)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(r.idealTotalBRL - r.totalBRL)).toBeLessThanOrEqual(0.02);
    expect(r.totalM3).toBe(30);
  });

  it("fração ideal é a área sobre a área total", () => {
    const r = apportion(TWO_UNITS, TARIFF);
    expect(r.units[0]!.idealFraction).toBeCloseTo(1 / 3, 10);
    expect(r.units[1]!.idealFraction).toBeCloseTo(2 / 3, 10);
  });

  it("unidade sem consumo paga só a parte fixa + área comum", () => {
    const units: UnitInput[] = [
      { id: "101", label: "Ap. 101", areaM2: 50, consumptionLiters: 0 },
      { id: "102", label: "Ap. 102", areaM2: 50, consumptionLiters: 10_000 },
    ];
    const r = apportion(units, TARIFF);
    // Área comum: 8 m³ × R$ 4,50 = R$ 36,00; metade para cada unidade.
    // Taxa fixa: R$ 25,00; metade para cada unidade.
    expect(r.units[0]!.volumetricBRL).toBe(0);
    expect(r.units[0]!.measuredBRL).toBeCloseTo(12.5 + 18, 2);
  });

  it("lança erro com tarifa ou unidades inválidas (nunca rateia dado ruim)", () => {
    expect(() => apportion(TWO_UNITS, { ...TARIFF, fixedFeeBRL: -1 })).toThrow();
    expect(() => apportion([], TARIFF)).toThrow();
  });
});

describe("auditoria 12/12 — tetos do rateio", () => {
  it("consumo/área absurdos são rejeitados, não zerados em silêncio", () => {
    const huge = [{ id: "101", label: "Ap. 101", areaM2: 60, consumptionLiters: 1e308 }];
    expect(validateUnits(huge).length).toBeGreaterThan(0);
    expect(() => apportion(huge, TARIFF)).toThrow();
    const hugeArea = [{ id: "101", label: "Ap. 101", areaM2: 1e308, consumptionLiters: 0 }];
    expect(() => apportion(hugeArea, TARIFF)).toThrow();
  });
  it("volumetricCostBRL com tarifa inválida nunca devolve custo negativo", () => {
    const bad = { ...TARIFF, tiers: [{ upToM3: Infinity, pricePerM3: -5 }] };
    expect(volumetricCostBRL(10, bad)).toBe(0);
    expect(volumetricCostBRL(1e308, TARIFF)).toBe(0);
  });
});
