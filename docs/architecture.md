# Arquitetura — agua-justa

> Medição de água por unidade, custo em R$ e alerta de vazamento, com
> rateio medido vs fração ideal (Lei 13.312/2016).

## O problema

O condomínio rateia a água no escuro: a conta chega, divide-se pela
fração ideal (área da unidade ÷ área total) e ninguém sabe quem consumiu
o quê. Um vazamento some na conta — 2 L/min contínuos são ~86 m³/mês,
centenas de reais, e nenhum morador vê. Pior: mesmo o prédio que JÁ TEM
hidrômetro individual continua rateando por fração ideal, porque ninguém
lê os medidores nem faz a conta. A Lei 13.312/2016 (vigente desde
julho/2021) obriga a medição individualizada em condomínios novos — mas
a lei não lê o hidrômetro por você.

## A solução (3 camadas)

```
[YF-S201 por unidade] ──pulsos──> [ESP32: FlowMeter + LeakDetector]
                                        │ MQTT (telemetria + alerta)
                                        ▼
                          [Painel: leitura + rateio + alerta]
                                        ▲
                    [Simulador: mesmo motor, sem hardware]
```

1. **Medir** — um sensor de fluxo YF-S201 por unidade (efeito Hall,
   450 pulsos = 1 litro). O ESP32 conta os pulsos por interrupção,
   totaliza litros/m³ e calcula a vazão instantânea (janela de 10 s).
2. **Alertar** — vazamento é fluxo contínuo anômalo, decidido NO ESP32
   (buzzer + LED funcionam sem rede): 0,5 L/min por 30 min, gotejamento
   de 0,05 L/min por 2 h, ou qualquer fluxo de madrugada (02:00–05:00)
   por 15 min. Uso normal é intermitente e nunca dispara.
3. **Ratear** — o painel aplica a tarifa por faixas sobre o volume TOTAL
   do prédio (uma só conta da concessionária) e reparte: cada unidade
   paga o que consumiu; taxa fixa e água de área comum seguem a fração
   ideal. O rateio por fração ideal aparece lado a lado, para todo mundo
   ver a diferença.

## Decisões (e o porquê)

| Decisão | Por quê |
|---|---|
| Lógica pura separada do hardware (`flow.*`, `leak.*`) | A mesma regra roda no ESP32 e no navegador — testada nos dois lados com as mesmas fronteiras. Se um mudar, o outro tem que mudar junto. |
| 450 pulsos/L, teto de 30 L/min | Fator e máximo físico do YF-S201. Acima do físico é falha de sensor, nunca consumo — um pulso espúrio não pode inventar conta. |
| Vazão do lote, não da janela, decide a falha | A janela deslizante oscila na borda (9 ou 10 entradas) e faria um fluxo legítimo perto do limite piscar entre NORMAL e FALHA. A checagem é por lote (pulsos ÷ tempo decorrido). |
| Tarifa por faixas sobre o volume TOTAL | A concessionária cobra uma só conta. Se as faixas fossem aplicadas por unidade, a soma não bateria com a conta do prédio. O rateio medido reparte o custo total na proporção do consumo. |
| Uso normal intermitente no simulador | Água corre 25 min e para 35 min a cada hora — por isso o uso normal nunca dispara o detector (limiar: 30 min contínuos). Só o vazamento não para. |
| Decisão de vazamento local, rede só para telemetria | Se o Wi-Fi/MQTT cair, o buzzer e o LED continuam. Alerta que depende de nuvem não é alerta. |
| Sem NTP: hora do dia = uptime | O firmware funciona sem internet. Com NTP, trocar por hora real (ver `docs/calibracao.md`) — a janela da madrugada passa a ser a hora certa. |
| Painel 100% local, zero requisição externa | Nenhum dado sai do navegador; CSP restritiva; sem dependência externa sem SRI (não há nenhuma). |
| Sem back-end, sem conta, sem banco de dados | O escopo é medir, alertar e ratear — tudo local. Não há dado de usuário para proteger (ver THREAT-MODEL.md). |

## Estrutura do repositório

```
agua-justa/
├── firmware/            ESP32 (PlatformIO, Arduino)
│   ├── src/main.cpp     interrupção de pulsos, MQTT, buzzer/LED, WhatsApp
│   ├── src/flow.{h,cpp} medidor de pulsos (450/L, teto 30 L/min)
│   ├── src/leak.{h,cpp} detector de vazamento (3 regras)
│   ├── src/secrets.h.example  credenciais (o real nunca é commitado)
│   └── test/test_{flow,leak}/  testes Unity (18 testes)
├── simulator/           o mesmo motor, em TypeScript (vitest)
│   └── src/
│       ├── flow.ts      medidor de pulsos
│       ├── leak.ts      detector de vazamento
│       ├── billing.ts   tarifa por faixas + rateio medido vs fração ideal
│       ├── sensor.ts    sensor virtual (perfis de uso + cenários)
│       ├── building.ts  prédio simulado (8 unidades)
│       └── fuzz.test.ts fuzzing leve (A46)
├── web/                 painel (Vite + TypeScript, zero runtime deps)
│   ├── src/main.ts      painel: KPIs, tabela, gráficos, simulador, tarifa
│   ├── src/styles.css   identidade própria (azul-oceano + areia)
│   └── scripts/console-check.mjs  check A39 (console silencioso)
└── docs/                arquitetura, fiação, calibração
```

## Fluxos

### Medição (1 segundo, no ESP32)

1. A interrupção do YF-S201 incrementa o contador de pulsos.
2. A cada 1 s, o loop lê e zera o contador, alimenta o `FlowMeter`
   (lote de 1 s) e calcula a vazão instantânea.
3. O `LeakDetector` recebe a vazão + hora do dia; se o estado mudar,
   buzzer + LED + MQTT + WhatsApp.
4. A cada 60 s, telemetria MQTT: litros, m³, vazão, estado.

### Rateio (1 mês, no painel)

1. Leitura dos medidores (ou simulação) → litros por unidade.
2. Volume total → tarifa por faixas → custo volumétrico total.
3. Total = taxa fixa + volume total + área comum.
4. Medido: taxa fixa × fração ideal + volume proporcional ao consumo
   + área comum × fração ideal. Fração ideal: total × fração ideal.
5. Diferença por unidade + total redistribuído (soma |diferenças| ÷ 2).

## Testes

- **Simulador (vitest):** 69 testes — medidor (fronteiras 450/L,
  falha por lote absurdo e por vazão acima do físico, recuperação),
  vazamento (30 min, gotejamento 2 h, madrugada, pausa que zera),
  tarifa (faixas, arredondamento), rateio (soma fecha, quem consome
  pouco paga menos), sensor virtual, prédio de ponta a ponta, fuzzing.
- **Firmware (Unity, `pio test -e native`):** 18 testes — as mesmas
  fronteiras do simulador, no C++ real do ESP32.
- **Web:** typecheck + ESLint + build; console silencioso (A39) com
  leitura real do console no Chromium headless.

## Limites honestos

- Protótipo: não é hidrômetro certificado e não substitui a medição da
  concessionária. A conta oficial continua sendo a da companhia de
  saneamento.
- O YF-S201 tem precisão de ±10% (típica de sensor de fluxo barato) —
  serve para rateio interno e alerta, não para cobrança oficial.
- Sem NTP, a janela da madrugada usa o uptime (00:00 = boot).
- O WhatsApp depende de um gateway configurado pelo usuário (CallMeBot
  ou Cloud API) — não há envio direto gratuito do ESP32.
