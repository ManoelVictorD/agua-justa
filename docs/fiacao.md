# Fiação — agua-justa

> Um medidor por unidade. O esquema abaixo é para UMA unidade (um ESP32
> + um YF-S201); repita por unidade, trocando o `UNIT_NAME` no
> `secrets.h` de cada uma.

## Lista de material (por unidade)

| Item | Especificação | Preço típico (dez/2026) |
|---|---|---|
| ESP32 DevKit | ESP32-WROOM-32, USB | ~R$ 35 |
| Sensor de fluxo YF-S201 | efeito Hall, 1/2" BSP, 1–30 L/min | ~R$ 25 |
| Buzzer ativo 5 V | com oscilador interno | ~R$ 3 |
| LED verde + LED vermelho | 5 mm, com resistor 220 Ω | ~R$ 2 |
| Botão táctil | NA, para silenciar | ~R$ 1 |
| Fonte 5 V 1 A | USB ou bornes | ~R$ 15 |
| Conexões hidráulicas | adaptadores 1/2" conforme a tubulação | variável |

Total típico por unidade: **~R$ 80** (sem a parte hidráulica).

## Ligações

```
YF-S201
  Vermelho (5 V)  ──> ESP32 5V (VIN)
  Preto (GND)     ──> ESP32 GND
  Amarelo (sinal) ──> ESP32 GPIO 34 (entrada, INPUT_PULLUP)

Buzzer (+)
  (+) ──> ESP32 GPIO 25
  (−) ──> ESP32 GND

LED verde
  ânodo ──[220 Ω]──> ESP32 GPIO 2
  cátodo ──> ESP32 GND

LED vermelho
  ânodo ──[220 Ω]──> ESP32 GPIO 4
  cátodo ──> ESP32 GND

Botão silenciar
  um lado ──> ESP32 GPIO 0
  outro lado ──> ESP32 GND
```

## Por que o GPIO 34 para o sinal

O YF-S201 gera pulsos de 5 V (nível alto ~4,5 V). O GPIO 34 é
somente-entrada, sem pull-up/down interno conflitante — e o firmware
usa `INPUT_PULLUP` com interrupção na borda de subida (`RISING`). O
ESP32 tolera 5 V nesse pino apenas via divisor ou level-shifter em
projetos rigorosos; na prática de protótipo, o sinal do YF-S201 passa
por um divisor resistivo (10 kΩ + 20 kΩ) para 3,3 V antes do GPIO 34.
**Não ligue 5 V direto num pino do ESP32 em instalação definitiva.**

## Instalação hidráulica

1. Instale o YF-S201 **depois do hidrômetro da unidade** (se houver),
   na tubulação de entrada da unidade, na horizontal, com a seta de
   fluxo no sentido da água.
2. Deixe ao menos 10 cm de tubo reto antes e depois do sensor (o fluxo
   turbulento logo após um cotovelo falseia a contagem).
3. O sensor mede de 1 a 30 L/min. Abaixo de 1 L/min ele não gira (não
   conta) — um gotejamento muito miúdo (< 1 L/min) não aparece no
   medidor; o detector de gotejamento do painel trabalha com a vazão
   que o sensor consegue ver (0,05 L/min é o limiar lógico — na
   prática, o piso é o do sensor).
4. Feche o registro da unidade e confira: sem consumo, o contador tem
   que ficar parado. Se girar parado, há vazamento antes do sensor ou
   o sensor está com ar na tubulação.

## Segurança elétrica e de rede

- Fonte 5 V isolada; nunca alimente o ESP32 pela rede 127/220 V sem
  fonte certificada.
- MQTT no padrão seguro (ESP-09): TLS na porta 8883 com MQTT_CA_CERT e
  usuário/senha por dispositivo — sem CA ou sem credencial o firmware
  recusa conectar (fail-closed). Texto claro na 1883 só na bancada local
  explícita (`MQTT_BENCH_PLAINTEXT_LOCAL=1`, sem credencial, sem
  comando), nunca em instalação. Webhook https sem CA também é recusado.
- Wi-Fi 2,4 GHz (o ESP32 não usa 5 GHz). Rede separada para IoT, se
  possível, com senha própria.
