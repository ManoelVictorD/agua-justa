// Cobertura de instrucoes (ESP-14, ISTQB CTFL v4.0, baseline A208).
// Inventario, modulo simulator/src/billing.ts, funcao validateTariff:
// taxa fixa fora da faixa, area comum fora da faixa, faixas ausentes com
// retorno cedo, preco de faixa fora da faixa, limite de faixa nao
// crescente, ultima faixa finita e tarifa valida sem problema. Nivel
// aceito: toda instrucao da validacao ao menos uma vez, nenhuma morta.
import { describe, expect, it } from "vitest";
import { DEFAULT_TARIFF, validateTariff } from "./billing.js";

describe("cobertura de instrucoes da validacao de tarifa", () => {
  it("validateTariff executa cada problema e o caminho limpo", () => {
    expect(validateTariff(DEFAULT_TARIFF)).toEqual([]);
    expect(validateTariff({ ...DEFAULT_TARIFF, fixedFeeBRL: -1 }).length).toBe(1);
    expect(validateTariff({ ...DEFAULT_TARIFF, commonAreaM3: Number.NaN }).length).toBe(1);
    const semFaixas = validateTariff({ ...DEFAULT_TARIFF, tiers: [] });
    expect(semFaixas).toEqual(["tiers tem que ter ao menos uma faixa"]);
    const precoRuim = validateTariff({
      ...DEFAULT_TARIFF,
      tiers: [{ upToM3: 10, pricePerM3: -2 }, { upToM3: Infinity, pricePerM3: 5 }],
    });
    expect(precoRuim.length).toBe(1);
    const ordemRuim = validateTariff({
      ...DEFAULT_TARIFF,
      tiers: [
        { upToM3: 10, pricePerM3: 2 },
        { upToM3: 10, pricePerM3: 3 },
        { upToM3: Infinity, pricePerM3: 4 },
      ],
    });
    expect(ordemRuim.length).toBe(1);
    const ultimaFinita = validateTariff({
      ...DEFAULT_TARIFF,
      tiers: [{ upToM3: 10, pricePerM3: 2 }, { upToM3: 20, pricePerM3: 3 }],
    });
    expect(ultimaFinita.length).toBe(1);
  });
});
