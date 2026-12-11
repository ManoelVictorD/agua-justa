# Calibração — agua-justa

> O YF-S201 sai de fábrica com 450 pulsos por litro (7,5 pulsos/s por
> L/min), mas a precisão típica é ±10% — e cada instalação (tubulação,
> pressão, sensor) varia. Calibre antes de confiar no rateio.

## Calibração do fator (pulsos por litro)

1. Feche todos os pontos de consumo da unidade, exceto uma torneira.
2. Encha um recipiente de volume conhecido (ex.: balde de 10 L,
   conferido com uma garrafa de 1 L) pela torneira, com vazão média
   (nem fio, nem jato máximo).
3. Anote os pulsos contados no período (leia a telemetria MQTT do
   medidor — tópico `agua-justa/telemetria`, campo `litros`).
4. Fator real = pulsos ÷ litros. Ex.: 4 380 pulsos ÷ 10 L = 438 pulsos/L.
5. Troque `kPulsesPerLiter` em `firmware/src/flow.h` **e**
   `PULSES_PER_LITER` em `simulator/src/flow.ts` pelo mesmo valor —
   os dois têm que concordar (os testes cobrem as mesmas fronteiras).
6. Repita 3 vezes e use a média. Se as 3 medições variarem mais de 5%
   entre si, há ar na tubulação ou o sensor está mal instalado (ver
   `docs/fiacao.md`).

## Calibração do detector de vazamento

Os limiares padrão (`simulator/src/leak.ts`, `firmware/src/leak.h`):

| Parâmetro | Padrão | Quando mudar |
|---|---|---|
| `minFlowLMin` | 0,5 L/min | Unidade com descarga que vaza pouco: baixar para 0,3 (mais sensível, mais falso positivo) |
| `continuousMinutes` | 30 min | Casa com piscina/enchimento longo: subir para 60 |
| `dripMinFlowLMin` / `dripMinutes` | 0,05 L/min / 120 min | Raramente precisa mudar |
| Janela da madrugada | 02:00–05:00 | Prédio com uso noturno real (ex.: padaria no térreo): ajustar a janela |
| `nightMinFlowLMin` / `nightMinutes` | 0,2 L/min / 15 min | Idem acima |

Regra de ouro: **o uso normal mais longo da unidade tem que ficar
abaixo do limiar**. Um banho de 40 min a 8 L/min dispara o padrão de
30 min — se a unidade tem banhos longos, suba `continuousMinutes`
para 60 e avise no painel. O detector protege contra o vazamento que
ninguém vê; um falso positivo por mês é aceitável, um vazamento
perdido não.

## Hora da madrugada (sem NTP)

Sem NTP, o firmware usa o uptime: 00:00 = o momento do boot. Se o
ESP32 reiniciar às 14:00, a "madrugada" dele será 16:00–19:00 — a
janela fica errada até o próximo reinício no horário certo. Para a
janela valer de verdade, configure o NTP no `setup()` (troque o
cálculo de `minute_of_day` por hora real) ou reinicie o ESP32 à
meia-noite. O simulador usa a hora certa (o relógio é simulado).

## Calibração da tarifa

Os valores em `simulator/src/billing.ts` (`DEFAULT_TARIFF`) são
**ilustrativos**. Troque pelos da conta de água do prédio:

1. Taxa fixa mensal: o valor fixo da conta (se houver).
2. Faixas: os valores do m³ por faixa da concessionária (ex.: 0–10 m³,
   10–20 m³, acima de 20 m³).
3. Água de área comum: o volume mensal da limpeza/jardim/piscina (ou
   estime: 1 m³ por unidade por mês).

O painel permite editar a tarifa sem recompilar — os campos ficam na
seção "Tarifa".
