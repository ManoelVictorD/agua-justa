// agua-justa — painel web: medição por unidade, custo em R$ e alerta de
// vazamento, com rateio medido vs fração ideal (Lei 13.312/2016).
//
// Frame-buster (A7/A39): o GitHub Pages não permite header
// Content-Security-Policy com `frame-ancestors`, então a proteção contra
// framing é esta — o site nunca roda dentro de um iframe de terceiros.
// Sem `frame-ancestors` na meta CSP (a diretiva só vale por header e
// geraria mensagem no console).
if (window.top !== null && window.top !== window.self) {
  window.top.location.href = window.self.location.href;
}

import {
  Building,
  DEFAULT_TARIFF,
  SCENARIOS,
  apportion,
  formatBRL,
  leakAction,
  leakLabel,
  validateTariff,
  type Apportionment,
  type ScenarioKey,
  type Tariff,
} from "../../simulator/src/index.js";

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

let building = new Building(undefined, { scenarios: { "402": "vazamento" } });
let tariff: Tariff = {
  fixedFeeBRL: DEFAULT_TARIFF.fixedFeeBRL,
  tiers: DEFAULT_TARIFF.tiers.map((t) => ({ ...t })),
  commonAreaM3: DEFAULT_TARIFF.commonAreaM3,
};
let focusUnitId = "402";
let daysSimulated = 0;
let tariffError = "";

// Eventos de vazamento por unidade (para a lista de alertas).
const alerts: Array<{ day: number; time: string; unit: string; text: string }> = [];

// ---------------------------------------------------------------------------
// Utilidades de DOM (só textContent — nunca innerHTML com dado variável)
// ---------------------------------------------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function formatTime(minuteOfDay: number): string {
  const hh = String(Math.floor(minuteOfDay / 60)).padStart(2, "0");
  const mm = String(minuteOfDay % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function formatM3(m3: number): string {
  return `${m3.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} m³`;
}

// ---------------------------------------------------------------------------
// Simulação
// ---------------------------------------------------------------------------

function currentReport(): Apportionment {
  return apportion(
    building.units.map((u) => ({
      id: u.id,
      label: u.label,
      areaM2: u.areaM2,
      consumptionLiters: Math.round(u.meter.totalLiters),
    })),
    tariff,
  );
}

function simulateDays(n: number): void {
  const before = new Map(building.units.map((u) => [u.id, u.leakEvents.length]));
  building.simulateDays(n);
  daysSimulated += n;
  for (const u of building.units) {
    const fresh = u.leakEvents.slice(before.get(u.id) ?? 0);
    for (const e of fresh) {
      const day = Math.floor(e.at / 86_400_000) + 1;
      const time = formatTime(Math.floor((e.at % 86_400_000) / 60_000));
      const text =
        e.type === "cleared"
          ? "fluxo normalizado — vazamento resolvido"
          : `${leakLabel(e.to)} — ${leakAction(e.to)}`;
      alerts.unshift({ day, time, unit: u.label, text });
    }
  }
  if (alerts.length > 30) alerts.length = 30;
  render();
}

// ---------------------------------------------------------------------------
// Gráficos (canvas 2D, sem dependência externa)
// ---------------------------------------------------------------------------

function drawBarChart(
  canvas: HTMLCanvasElement,
  values: number[],
  labels: string[],
  colors: string[],
  formatValue: (v: number) => string,
): void {
  const dpr = window.devicePixelRatio || 1;
  const width = 720;
  const height = 260;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.width = "100%";
  canvas.style.height = "auto";
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);
  const max = Math.max(...values, 1);
  const left = 8;
  const right = 8;
  const top = 28;
  const bottom = 30;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const gap = 10;
  const barW = (plotW - gap * (values.length - 1)) / values.length;
  ctx.font = "12px system-ui, sans-serif";
  ctx.textAlign = "center";
  values.forEach((v, i) => {
    const h = (v / max) * plotH;
    const x = left + i * (barW + gap);
    const y = top + (plotH - h);
    ctx.fillStyle = colors[i] ?? "#0284C7";
    ctx.beginPath();
    ctx.roundRect(x, y, barW, h, [4, 4, 0, 0]);
    ctx.fill();
    ctx.fillStyle = "#0C4A6E";
    ctx.fillText(formatValue(v), x + barW / 2, Math.max(12, y - 6));
    ctx.fillStyle = "#475569";
    ctx.fillText(labels[i] ?? "", x + barW / 2, height - 10);
  });
}

// ---------------------------------------------------------------------------
// Renderização
// ---------------------------------------------------------------------------

const app =
  document.getElementById("app") ??
  (() => {
    throw new Error("elemento #app ausente");
  })();

const kpiTotalM3 = el("strong", "—");
const kpiTotalBRL = el("strong", "—");
const kpiLeaks = el("strong", "—");
const kpiRedistributed = el("strong", "—");
const clockEl = el("p", "", "clock");
const alertBanner = el("div", "", "alert-banner hidden");
const tableBody = el("tbody");
const chartConsumption = document.createElement("canvas");
chartConsumption.className = "chart";
const chartCost = document.createElement("canvas");
chartCost.className = "chart";
const focusFlow = el("strong", "—");
const focusTotal = el("strong", "—");
const focusLeak = el("strong", "—");
const focusAction = el("p", "", "focus-action");
const alertsList = el("ul", "", "alerts-list");
const tariffErrorEl = el("p", "", "tariff-error");

function render(): void {
  const report = currentReport();
  const leaking = building.leakingUnits();

  kpiTotalM3.textContent = formatM3(report.totalM3);
  kpiTotalBRL.textContent = formatBRL(report.totalBRL);
  kpiLeaks.textContent = String(leaking.length);
  kpiRedistributed.textContent = formatBRL(report.redistributedBRL);
  clockEl.textContent =
    `Dia ${daysSimulated + 1} da simulação — ${formatTime(building.clockMinute)}` +
    ` — ${building.units.length} unidades com hidrômetro individual`;

  if (leaking.length > 0) {
    alertBanner.classList.remove("hidden");
    alertBanner.textContent =
      `⚠ ${leaking.length} ${leaking.length === 1 ? "unidade com vazamento suspeito" : "unidades com vazamento suspeito"}: ` +
      leaking.map((u) => `${u.label} (${leakLabel(u.leakState)})`).join(", ") +
      `. Veja a lista de alertas abaixo.`;
  } else {
    alertBanner.classList.add("hidden");
    alertBanner.textContent = "";
  }

  tableBody.replaceChildren();
  for (const b of report.units) {
    const tr = document.createElement("tr");
    const unit = building.units.find((u) => u.id === b.id);
    const leak = unit?.leakState ?? "SEM_VAZAMENTO";
    const cells: Array<[string, string?]> = [
      [b.label],
      [`${b.areaM2} m²`],
      [`${(b.idealFraction * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`],
      [formatM3(b.consumptionM3)],
      [formatBRL(b.measuredBRL)],
      [formatBRL(b.idealFractionBRL)],
      [`${b.differenceBRL >= 0 ? "+" : ""}${formatBRL(b.differenceBRL)}`],
      [leakLabel(leak)],
    ];
    for (const [text, cls] of cells) {
      const td = el("td", text, cls);
      tr.appendChild(td);
    }
    if (leak !== "SEM_VAZAMENTO") tr.classList.add("row-leak");
    if (b.differenceBRL < 0) tr.classList.add("row-saves");
    tableBody.appendChild(tr);
  }

  drawBarChart(
    chartConsumption,
    report.units.map((b) => b.consumptionM3),
    report.units.map((b) => b.label.replace("Ap. ", "")),
    report.units.map((b) => {
      const unit = building.units.find((u) => u.id === b.id);
      return unit && unit.leakState !== "SEM_VAZAMENTO" ? "#DC2626" : "#0284C7";
    }),
    (v) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} m³`,
  );
  drawBarChart(
    chartCost,
    report.units.flatMap((b) => [b.measuredBRL, b.idealFractionBRL]),
    report.units.flatMap((b) => [b.label.replace("Ap. ", ""), ""]),
    report.units.flatMap(() => ["#0C4A6E", "#F59E0B"]),
    (v) => formatBRL(v),
  );

  const focus = building.units.find((u) => u.id === focusUnitId) ?? building.units[0];
  if (focus) {
    focusFlow.textContent = `${focus.sensor.flowLMin(building.clockMinute).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L/min`;
    focusTotal.textContent = `${focus.meter.totalLiters.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} L (${formatM3(focus.meter.totalM3)})`;
    focusLeak.textContent = leakLabel(focus.leakState);
    focusAction.textContent = leakAction(focus.leakState);
  }

  alertsList.replaceChildren();
  if (alerts.length === 0) {
    const li = el("li", "Nenhum alerta ainda. Simule dias com o cenário de vazamento para ver o detector agir.");
    alertsList.appendChild(li);
  } else {
    for (const a of alerts) {
      const li = el("li", `Dia ${a.day}, ${a.time} — ${a.unit}: ${a.text}`);
      alertsList.appendChild(li);
    }
  }

  tariffErrorEl.textContent = tariffError;
}

// ---------------------------------------------------------------------------
// Montagem da página
// ---------------------------------------------------------------------------

function buildPage(): void {
  const header = el("header", "", "hero");
  header.appendChild(el("p", "CONDOMÍNIO • MEDIÇÃO INDIVIDUAL • LEI 13.312/2016", "eyebrow"));
  header.appendChild(el("h1", "Água Justa"));
  header.appendChild(
    el(
      "p",
      "O condomínio rateia a água no escuro e o vazamento some na conta. Cada unidade tem um hidrômetro com sensor de fluxo (ESP32 + YF-S201), o consumo vira custo em R$ por apartamento e o vazamento é alertado antes de virar conta — com o rateio medido lado a lado com a fração ideal, para todo mundo ver quem paga a conta de quem.",
      "lede",
    ),
  );
  header.appendChild(clockEl);
  app.appendChild(header);

  app.appendChild(alertBanner);

  const kpis = el("section", "", "kpis");
  const kpiData: Array<[string, HTMLElement, string]> = [
    ["Volume total no mês", kpiTotalM3, "soma dos hidrômetros das 8 unidades"],
    ["Conta total do prédio", kpiTotalBRL, "taxa fixa + volume + área comum"],
    ["Unidades com vazamento", kpiLeaks, "detector de fluxo contínuo anômalo"],
    ["Redistribuído pelo rateio medido", kpiRedistributed, "quanto a fração ideal cobra errado"],
  ];
  for (const [label, valueEl, hint] of kpiData) {
    const card = el("div", "", "kpi");
    card.appendChild(el("span", label, "kpi-label"));
    valueEl.className = "kpi-value";
    card.appendChild(valueEl);
    card.appendChild(el("span", hint, "kpi-hint"));
    kpis.appendChild(card);
  }
  app.appendChild(kpis);

  // Simulador
  const sim = el("section", "", "panel");
  sim.appendChild(el("h2", "Simulador — sem hardware"));
  sim.appendChild(
    el(
      "p",
      "O prédio tem 8 unidades, cada uma com um sensor virtual de fluxo. Escolha a unidade em foco e o cenário, simule dias e veja o consumo, o custo e o alerta de vazamento aparecerem. O Ap. 402 já começa com vazamento, para o detector mostrar o que faz.",
      "panel-text",
    ),
  );
  const simControls = el("div", "", "controls");
  const focusLabel = el("label", "Unidade em foco: ");
  const focusSelect = document.createElement("select");
  focusSelect.setAttribute("aria-label", "Unidade em foco");
  for (const u of building.units) {
    const opt = document.createElement("option");
    opt.value = u.id;
    opt.textContent = u.label;
    if (u.id === focusUnitId) opt.selected = true;
    focusSelect.appendChild(opt);
  }
  focusSelect.addEventListener("change", () => {
    focusUnitId = focusSelect.value;
    render();
  });
  focusLabel.appendChild(focusSelect);
  simControls.appendChild(focusLabel);

  const scenarioLabel = el("label", "Cenário da unidade em foco: ");
  const scenarioSelect = document.createElement("select");
  scenarioSelect.setAttribute("aria-label", "Cenário da unidade em foco");
  for (const key of Object.keys(SCENARIOS) as ScenarioKey[]) {
    const opt = document.createElement("option");
    opt.value = key;
    opt.textContent = SCENARIOS[key].label;
    scenarioSelect.appendChild(opt);
  }
  scenarioSelect.value = building.units.find((u) => u.id === focusUnitId)?.sensor.currentScenario ?? "normal";
  scenarioSelect.addEventListener("change", () => {
    const unit = building.units.find((u) => u.id === focusUnitId);
    if (unit) unit.sensor.setScenario(scenarioSelect.value as ScenarioKey);
    render();
  });
  scenarioLabel.appendChild(scenarioSelect);
  simControls.appendChild(scenarioLabel);
  sim.appendChild(simControls);

  const scenarioDesc = el("p", SCENARIOS["vazamento"].description, "scenario-desc");
  scenarioSelect.addEventListener("change", () => {
    scenarioDesc.textContent = SCENARIOS[scenarioSelect.value as ScenarioKey].description;
  });
  sim.appendChild(scenarioDesc);

  const simButtons = el("div", "", "controls");
  const dayBtn = el("button", "Simular 1 dia");
  dayBtn.addEventListener("click", () => simulateDays(1));
  const weekBtn = el("button", "Simular 7 dias");
  weekBtn.addEventListener("click", () => simulateDays(7));
  const monthBtn = el("button", "Simular 30 dias");
  monthBtn.addEventListener("click", () => simulateDays(30));
  const resetBtn = el("button", "Reiniciar simulação");
  resetBtn.addEventListener("click", () => {
    building = new Building(undefined, { scenarios: { "402": "vazamento" } });
    alerts.length = 0;
    daysSimulated = 0;
    tariffError = "";
    scenarioSelect.value = "vazamento";
    render();
  });
  simButtons.append(dayBtn, weekBtn, monthBtn, resetBtn);
  sim.appendChild(simButtons);

  const focusBox = el("div", "", "focus");
  const focusTitle = el("h3", "Unidade em foco");
  focusBox.appendChild(focusTitle);
  const focusGrid = el("div", "", "focus-grid");
  const focusItems: Array<[string, HTMLElement]> = [
    ["Vazão agora", focusFlow],
    ["Acumulado no mês", focusTotal],
    ["Vazamento", focusLeak],
  ];
  for (const [label, valueEl] of focusItems) {
    const cell = el("div", "", "focus-cell");
    cell.appendChild(el("span", label, "kpi-label"));
    valueEl.className = "kpi-value";
    cell.appendChild(valueEl);
    focusGrid.appendChild(cell);
  }
  focusBox.appendChild(focusGrid);
  focusBox.appendChild(focusAction);
  sim.appendChild(focusBox);
  app.appendChild(sim);

  // Tabela de rateio
  const tableSection = el("section", "", "panel");
  tableSection.appendChild(el("h2", "Rateio do mês — medido vs fração ideal"));
  tableSection.appendChild(
    el(
      "p",
      "A coluna “Medido” é o que cada unidade deveria pagar pelo que consumiu. A coluna “Fração ideal” é o que o prédio cobra hoje (área ÷ área total). Negativo em “Diferença” = o morador paga a menos com medição — hoje ele banca o consumo dos outros.",
      "panel-text",
    ),
  );
  const table = document.createElement("table");
  table.tabIndex = 0;
  table.setAttribute("aria-label", "Rateio por unidade (tabela rolável)");
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const h of ["Unidade", "Área", "Fração ideal", "Consumo", "Medido", "Fração ideal", "Diferença", "Vazamento"]) {
    headRow.appendChild(el("th", h));
  }
  thead.appendChild(headRow);
  table.appendChild(thead);
  table.appendChild(tableBody);
  tableSection.appendChild(table);
  app.appendChild(tableSection);

  // Gráficos
  const charts = el("section", "", "panel");
  charts.appendChild(el("h2", "Consumo e custo por unidade"));
  charts.appendChild(el("p", "Consumo em m³ no mês (vermelho = unidade com vazamento ativo).", "panel-text"));
  charts.appendChild(chartConsumption);
  charts.appendChild(el("p", "Custo em R$: azul-escuro = medido, âmbar = fração ideal.", "panel-text"));
  charts.appendChild(chartCost);
  app.appendChild(charts);

  // Tarifa
  const tariffSection = el("section", "", "panel");
  tariffSection.appendChild(el("h2", "Tarifa — edite com os valores da sua cidade"));
  tariffSection.appendChild(
    el(
      "p",
      "Valores ilustrativos. A concessionária cobra por faixas sobre o volume total do prédio; a taxa fixa e a água de área comum são rateadas pela fração ideal.",
      "panel-text",
    ),
  );
  const tariffForm = el("div", "", "tariff-form");
  const inputs: Array<{ label: string; value: number; step: string; apply: (v: number) => void }> = [
    { label: "Taxa fixa mensal (R$)", value: tariff.fixedFeeBRL, step: "0.5", apply: (v) => { tariff.fixedFeeBRL = v; } },
    { label: "Faixa 1 — até 10 m³ (R$/m³)", value: tariff.tiers[0]?.pricePerM3 ?? 4.5, step: "0.1", apply: (v) => { const t = tariff.tiers[0]; if (t) t.pricePerM3 = v; } },
    { label: "Faixa 2 — 10 a 20 m³ (R$/m³)", value: tariff.tiers[1]?.pricePerM3 ?? 6.2, step: "0.1", apply: (v) => { const t = tariff.tiers[1]; if (t) t.pricePerM3 = v; } },
    { label: "Faixa 3 — acima de 20 m³ (R$/m³)", value: tariff.tiers[2]?.pricePerM3 ?? 8.9, step: "0.1", apply: (v) => { const t = tariff.tiers[2]; if (t) t.pricePerM3 = v; } },
    { label: "Água de área comum (m³/mês)", value: tariff.commonAreaM3, step: "1", apply: (v) => { tariff.commonAreaM3 = v; } },
  ];
  for (const input of inputs) {
    const label = el("label", `${input.label}: `);
    const field = document.createElement("input");
    field.type = "number";
    field.min = "0";
    field.step = input.step;
    field.value = String(input.value);
    field.setAttribute("aria-label", input.label);
    field.addEventListener("change", () => {
      const v = Number(field.value);
      if (!Number.isFinite(v) || v < 0 || v > 10000) {
        tariffError = "Valor inválido — use um número maior ou igual a 0.";
        render();
        return;
      }
      const previous = JSON.parse(JSON.stringify(tariff)) as Tariff;
      input.apply(v);
      const problems = validateTariff(tariff);
      if (problems.length > 0) {
        tariff = previous;
        tariffError = `Tarifa inválida: ${problems.join("; ")}`;
      } else {
        tariffError = "";
      }
      render();
    });
    label.appendChild(field);
    tariffForm.appendChild(label);
  }
  tariffSection.appendChild(tariffForm);
  tariffSection.appendChild(tariffErrorEl);
  app.appendChild(tariffSection);

  // Alertas
  const alertsSection = el("section", "", "panel");
  alertsSection.appendChild(el("h2", "Alertas de vazamento"));
  alertsSection.appendChild(
    el(
      "p",
      "O detector dispara com fluxo contínuo: 0,5 L/min por 30 min, gotejamento de 0,05 L/min por 2 h, ou qualquer fluxo de madrugada (02:00–05:00) por 15 min. Uso normal é intermitente e nunca dispara — só o vazamento não para.",
      "panel-text",
    ),
  );
  alertsSection.appendChild(alertsList);
  app.appendChild(alertsSection);

  // Como funciona + base legal
  const about = el("section", "", "panel");
  about.appendChild(el("h2", "Como funciona — e a base legal"));
  const items: Array<[string, string]> = [
    ["1. Medir", "Um sensor de fluxo YF-S201 por unidade (ESP32 + PlatformIO) conta os pulsos da água: 450 pulsos = 1 litro. O firmware totaliza litros/m³ e publica por MQTT."],
    ["2. Alertar", "Vazamento é fluxo contínuo anômalo — a decisão é local, no ESP32: buzzer + LED funcionam mesmo sem Wi-Fi. O WhatsApp do síndico recebe o alerta pelo gateway configurado."],
    ["3. Ratear", "O painel lê os medidores, aplica a tarifa por faixas sobre o volume total e divide: cada unidade paga o que consumiu; taxa fixa e área comum seguem a fração ideal."],
    ["Base legal", "Lei 13.312/2016, vigente desde julho de 2021: condomínios novos têm que ter medição individualizada de água. Mesmo o prédio que já tem hidrômetro por unidade continua rateando por fração ideal quando ninguém lê nem calcula — este projeto faz a leitura e a conta."],
    ["O que este projeto NÃO é", "Protótipo — não é hidrômetro certificado e não substitui a medição da concessionária. A conta oficial continua sendo a da companhia de saneamento."],
  ];
  for (const [title, text] of items) {
    const block = el("div", "", "about-block");
    block.appendChild(el("h3", title));
    block.appendChild(el("p", text));
    about.appendChild(block);
  }
  app.appendChild(about);

  const footer = el("footer", "", "footer");
  footer.appendChild(
    el(
      "p",
      "Água Justa — código aberto (MIT). Simulador 100% local: nenhum dado sai do seu navegador. Firmware em firmware/, simulador em simulator/.",
    ),
  );
  app.appendChild(footer);
}

buildPage();
simulateDays(1);
document.getElementById("carregando-inicial")?.remove();
