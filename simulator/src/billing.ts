// agua-justa — tarifa e rateio: medido vs fração ideal.
//
// A Lei 13.312/2016 (vigente desde julho/2021) obriga a medição
// individualizada em condomínios novos — mas mesmo o prédio que já tem
// hidrômetro por unidade continua rateando por fração ideal, porque
// ninguém lê os medidores nem faz a conta. Este módulo faz a conta:
//
// - Tarifa por faixas (como as companhias de saneamento cobram): os
//   primeiros m³ saem mais baratos, o excedente mais caro. A
//   concessionária cobra as faixas sobre o VOLUME TOTAL do prédio (uma
//   só conta) — o rateio medido reparte esse custo entre as unidades na
//   proporção do consumo de cada uma.
// - Taxa fixa mensal + água de área comum (limpeza, jardim, piscina),
//   rateadas pela fração ideal — a parte comum continua sendo comum; o
//   que muda é o consumo da unidade.
// - Dois rateios lado a lado: (a) MEDIDO — cada unidade paga o que
//   consumiu; (b) FRAÇÃO IDEAL — o total dividido pela fração ideal
//   (área da unidade / área total), que é o que o prédio faz hoje.
//   A diferença entre os dois é o quanto cada morador paga a mais (ou
//   a menos) por ratear no escuro — e é a prova do valor da medição.
//
// Tudo em reais (BRL), com centavos. Valores inválidos (negativos, NaN,
// infinitos) são rejeitados — nunca viram conta (A9/A10).

export interface TariffTier {
  /** Até quantos m³ esta faixa cobre (use Infinity na última faixa). */
  upToM3: number;
  /** Preço do m³ nesta faixa, em R$. */
  pricePerM3: number;
}

export interface Tariff {
  /** Taxa fixa mensal do condomínio (R$) — ex.: taxa mínima da conta. */
  fixedFeeBRL: number;
  /** Faixas de preço por m³, em ordem crescente de volume. */
  tiers: TariffTier[];
  /** Água de área comum no mês (m³) — rateada pela fração ideal. */
  commonAreaM3: number;
}

/** Tarifa de exemplo (valores ilustrativos, editáveis no painel). */
export const DEFAULT_TARIFF: Tariff = Object.freeze({
  fixedFeeBRL: 25.0,
  tiers: Object.freeze([
    { upToM3: 10, pricePerM3: 4.5 },
    { upToM3: 20, pricePerM3: 6.2 },
    { upToM3: Infinity, pricePerM3: 8.9 },
  ]),
  commonAreaM3: 8,
}) as Tariff;

/** Tetos físicos do rateio (auditoria 12/12): sem teto, consumo/área
 * absurdos (1e308) estouravam as somas para Infinity e a conta saía
 * zerada em silêncio em vez de rejeitada. */
export const MAX_AREA_M2 = 1_000_000;
export const MAX_CONSUMPTION_LITERS = 1_000_000_000;
export const MAX_FIXED_FEE_BRL = 1_000_000;
export const MAX_COMMON_AREA_M3 = 1_000_000;
export const MAX_PRICE_PER_M3_BRL = 100_000;
export const MAX_UNITS = 10_000;

/** Valida uma tarifa. Lista vazia = válida. */
export function validateTariff(t: Tariff): string[] {
  const problems: string[] = [];
  if (!Number.isFinite(t.fixedFeeBRL) || t.fixedFeeBRL < 0 || t.fixedFeeBRL > MAX_FIXED_FEE_BRL) {
    problems.push(`fixedFeeBRL tem que estar entre 0 e ${MAX_FIXED_FEE_BRL}`);
  }
  if (!Number.isFinite(t.commonAreaM3) || t.commonAreaM3 < 0 || t.commonAreaM3 > MAX_COMMON_AREA_M3) {
    problems.push(`commonAreaM3 tem que estar entre 0 e ${MAX_COMMON_AREA_M3}`);
  }
  if (!Array.isArray(t.tiers) || t.tiers.length === 0) {
    problems.push("tiers tem que ter ao menos uma faixa");
    return problems;
  }
  let prevUpTo = 0;
  for (const [i, tier] of t.tiers.entries()) {
    if (!Number.isFinite(tier.pricePerM3) || tier.pricePerM3 < 0 || tier.pricePerM3 > MAX_PRICE_PER_M3_BRL) {
      problems.push(`faixa ${i}: pricePerM3 tem que estar entre 0 e ${MAX_PRICE_PER_M3_BRL}`);
    }
    if (i < t.tiers.length - 1) {
      if (!Number.isFinite(tier.upToM3) || tier.upToM3 <= prevUpTo) {
        problems.push(`faixa ${i}: upToM3 tem que ser finito e maior que a faixa anterior`);
      }
      prevUpTo = tier.upToM3;
    } else if (tier.upToM3 !== Infinity) {
      problems.push("a última faixa tem que cobrir até o infinito (upToM3: Infinity)");
    }
  }
  return problems;
}

/**
 * Custo volumétrico (R$) de `m3` pela tarifa por faixas. Volume inválido
 * retorna 0 — nunca propaga dado ruim (A10).
 */
export function volumetricCostBRL(m3: number, tariff: Tariff = DEFAULT_TARIFF): number {
  if (!Number.isFinite(m3) || m3 <= 0 || m3 > MAX_CONSUMPTION_LITERS / 1000) return 0;
  // Tarifa não validada (preço negativo, faixas fora de ordem) nunca gera
  // custo negativo: sem validação, custo 0 (fail-closed).
  if (validateTariff(tariff).length > 0) return 0;
  let remaining = m3;
  let prevUpTo = 0;
  let cost = 0;
  for (const tier of tariff.tiers) {
    const inTier = Math.min(remaining, tier.upToM3 - prevUpTo);
    if (inTier <= 0) break;
    cost += inTier * tier.pricePerM3;
    remaining -= inTier;
    prevUpTo = tier.upToM3;
    if (remaining <= 0) break;
  }
  return roundBRL(cost);
}

/** Arredonda para centavos (R$). */
export function roundBRL(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/** Formata R$ em pt-BR (ex.: R$ 123,45). */
export function formatBRL(value: number): string {
  if (!Number.isFinite(value)) return "R$ 0,00";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export interface UnitInput {
  /** Identificador estável (ex.: "101"). */
  id: string;
  /** Rótulo de exibição (ex.: "Ap. 101"). */
  label: string;
  /** Área privativa em m² (base da fração ideal). */
  areaM2: number;
  /** Consumo medido no mês, em litros. */
  consumptionLiters: number;
}

export interface UnitBill {
  id: string;
  label: string;
  areaM2: number;
  /** Fração ideal (área / área total). */
  idealFraction: number;
  consumptionM3: number;
  /** Conta pelo consumo medido (R$): taxa fixa proporcional + volume próprio + área comum proporcional. */
  measuredBRL: number;
  /** Conta pelo rateio por fração ideal (R$): total × fração ideal. */
  idealFractionBRL: number;
  /** Diferença medido − fração ideal (R$). Negativo = o morador paga MENOS com medição. */
  differenceBRL: number;
  /** Custo volumétrico da unidade (R$): sua parte do volume total, proporcional ao consumo. */
  volumetricBRL: number;
}

export interface Apportionment {
  units: UnitBill[];
  /** Volume total medido (m³). */
  totalM3: number;
  /** Conta total do prédio (R$): taxa fixa + volume total + área comum. */
  totalBRL: number;
  /** Soma do rateio medido (R$) — tem que bater com o total. */
  measuredTotalBRL: number;
  /** Soma do rateio por fração ideal (R$) — tem que bater com o total. */
  idealTotalBRL: number;
  /** Quanto o prédio "redistribui" ao medir (soma das diferenças absolutas / 2). */
  redistributedBRL: number;
  tariff: Tariff;
}

/** Valida a lista de unidades. Lista vazia = válida. */
export function validateUnits(units: UnitInput[]): string[] {
  const problems: string[] = [];
  if (!Array.isArray(units) || units.length === 0) {
    problems.push("é preciso ao menos uma unidade");
    return problems;
  }
  if (units.length > MAX_UNITS) problems.push(`no máximo ${MAX_UNITS} unidades`);
  const ids = new Set<string>();
  let totalArea = 0;
  for (const [i, u] of units.entries()) {
    if (typeof u.id !== "string" || u.id.trim() === "") problems.push(`unidade ${i}: id inválido`);
    if (ids.has(u.id)) problems.push(`unidade ${i}: id duplicado (${u.id})`);
    ids.add(u.id);
    if (!Number.isFinite(u.areaM2) || u.areaM2 <= 0 || u.areaM2 > MAX_AREA_M2) {
      problems.push(`unidade ${u.id}: areaM2 tem que estar entre 0 (exclusivo) e ${MAX_AREA_M2}`);
    } else {
      totalArea += u.areaM2;
    }
    if (!Number.isFinite(u.consumptionLiters) || u.consumptionLiters < 0 || u.consumptionLiters > MAX_CONSUMPTION_LITERS) {
      problems.push(`unidade ${u.id}: consumptionLiters tem que estar entre 0 e ${MAX_CONSUMPTION_LITERS}`);
    }
  }
  if (totalArea <= 0) problems.push("a área total tem que ser maior que 0");
  return problems;
}

/**
 * Rateia a conta do mês entre as unidades, nos dois métodos. Lança
 * `Error` quando a entrada é inválida (o chamador valida antes e mostra
 * a mensagem — nunca se rateia com dado ruim).
 */
export function apportion(units: UnitInput[], tariff: Tariff = DEFAULT_TARIFF): Apportionment {
  const tariffProblems = validateTariff(tariff);
  if (tariffProblems.length > 0) throw new Error(`tarifa inválida: ${tariffProblems.join("; ")}`);
  const unitProblems = validateUnits(units);
  if (unitProblems.length > 0) throw new Error(`unidades inválidas: ${unitProblems.join("; ")}`);

  const totalArea = units.reduce((sum, u) => sum + u.areaM2, 0);
  const totalLiters = units.reduce((sum, u) => sum + u.consumptionLiters, 0);
  const totalM3 = totalLiters / 1000;
  // A concessionária cobra as faixas sobre o VOLUME TOTAL do prédio
  // (uma só conta) — o rateio medido reparte esse custo entre as
  // unidades na proporção do consumo de cada uma. Se as faixas fossem
  // aplicadas por unidade, a soma não bateria com a conta do prédio.
  const totalVolumetricBRL = volumetricCostBRL(totalM3, tariff);
  const commonCostBRL = volumetricCostBRL(tariff.commonAreaM3, tariff);
  const totalBRL = roundBRL(
    tariff.fixedFeeBRL + totalVolumetricBRL + commonCostBRL,
  );

  const bills: UnitBill[] = units.map((u) => {
    const fraction = u.areaM2 / totalArea;
    const consumptionM3 = u.consumptionLiters / 1000;
    const volumetricBRL =
      totalM3 > 0 ? roundBRL(totalVolumetricBRL * (consumptionM3 / totalM3)) : 0;
    const measuredBRL = roundBRL(
      tariff.fixedFeeBRL * fraction + volumetricBRL + commonCostBRL * fraction,
    );
    const idealFractionBRL = roundBRL(totalBRL * fraction);
    return {
      id: u.id,
      label: u.label,
      areaM2: u.areaM2,
      idealFraction: fraction,
      consumptionM3: roundBRL(consumptionM3 * 1000) / 1000,
      measuredBRL,
      idealFractionBRL,
      differenceBRL: roundBRL(measuredBRL - idealFractionBRL),
      volumetricBRL,
    };
  });

  // O arredondamento por unidade pode deixar a soma 1–2 centavos fora do
  // total; o desvio fica registrado e é sempre menor que 1 centavo por
  // unidade — nunca se "ajeita" a conta de uma unidade para fechar.
  const measuredTotalBRL = roundBRL(bills.reduce((s, b) => s + b.measuredBRL, 0));
  const idealTotalBRL = roundBRL(bills.reduce((s, b) => s + b.idealFractionBRL, 0));
  const redistributedBRL = roundBRL(
    bills.reduce((s, b) => s + Math.abs(b.differenceBRL), 0) / 2,
  );

  return { units: bills, totalM3: roundBRL(totalM3 * 1000) / 1000, totalBRL, measuredTotalBRL, idealTotalBRL, redistributedBRL, tariff };
}
