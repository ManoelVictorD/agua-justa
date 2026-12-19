# Água Justa

> **Medição de água por unidade, custo em R$ por apartamento e alerta de
> vazamento — sem rateio no escuro.**

O condomínio rateia a água no escuro e o vazamento some na conta. Mesmo
o prédio que **já tem hidrômetro individual** continua rateando por
**fração ideal**, porque ninguém lê os medidores nem faz a conta — e a
**Lei 13.312/2016** (vigente desde julho/2021) já obriga a medição
individualizada em condomínios novos.

O **Água Justa** fecha esse ciclo: um sensor de fluxo por unidade
(ESP32 + YF-S201), um detector de vazamento que decide no local e um
painel que lê os medidores, aplica a tarifa e mostra, lado a lado, o
que cada unidade deveria pagar pelo que consumiu e o que o rateio por
fração ideal cobra dela.

**Demonstração (sem hardware):** https://manoelvictord.github.io/agua-justa/

## Captura de tela

![Captura de tela da interface do projeto](web/tests/visual-baselines/desktop.png)

## O que ele faz

- **Mede por unidade** — sensor de fluxo YF-S201 (efeito Hall, 450
  pulsos = 1 litro) por apartamento; o ESP32 totaliza litros/m³ e
  publica por MQTT.
- **Custa em R$** — tarifa por faixas sobre o volume total do prédio +
  taxa fixa + água de área comum, com o rateio **medido vs fração
  ideal** lado a lado e a diferença por unidade.
- **Alerta de vazamento** — fluxo contínuo anômalo, decidido no ESP32
  (buzzer + LED funcionam sem rede): 0,5 L/min por 30 min, gotejamento
  de 0,05 L/min por 2 h, ou qualquer fluxo de madrugada (02:00–05:00)
  por 15 min. Uso normal é intermitente e nunca dispara.
- **Simula sem hardware** — o mesmo motor de medição, vazamento e
  rateio roda no navegador: escolha o cenário (normal, vazamento,
  gotejamento, torneira aberta, ausência), simule 1/7/30 dias e veja o
  consumo, o custo e o alerta aparecerem.
- **Edita a tarifa** — taxa fixa, faixas e área comum com os valores da
  sua cidade, direto no painel.

## Um vazamento some na conta — até aparecer aqui

Um vazamento de **2 L/min** (uma descarga vazando) são **~86 m³ por
mês**. No rateio por fração ideal, esse custo se dilui entre todos os
moradores e ninguém vê. No painel, a unidade aparece em vermelho, com
o alerta, o consumo disparado e a diferença em R$ — antes de virar
conta.

## Como usar

### Painel (sem hardware, agora)

1. Abra https://manoelvictord.github.io/agua-justa/
2. O Ap. 402 já começa com vazamento. Clique em **Simular 1 dia** e
   veja o alerta aparecer; **Simular 30 dias** fecha o mês.
3. Troque o cenário da unidade em foco (ex.: "Torneira aberta") e a
   tarifa, e compare o rateio medido com a fração ideal.

### Simulador (código)

```bash
cd simulator
npm ci
npm test        # 69 testes (vitest)
npm run typecheck
```

### Firmware (ESP32 + YF-S201)

```bash
cd firmware
cp src/secrets.h.example src/secrets.h   # preencha Wi-Fi/MQTT/WhatsApp
pio test -e native    # 22 testes Unity, sem hardware
pio run -e esp32dev   # build do firmware
pio run -e esp32dev -t upload   # grava no ESP32
```

Fiação e calibração: `docs/fiacao.md` e `docs/calibracao.md`.
Arquitetura e decisões: `docs/architecture.md`.

## Base legal

**Lei 13.312/2016**, vigente desde julho de 2021: condomínios novos
têm que ter medição individualizada do consumo de água. O projeto não
substitui a medição da concessionária — a conta oficial continua sendo
a da companhia de saneamento — e não é hidrômetro certificado: é um
protótipo de rateio interno e alerta.

## Estrutura

```
firmware/    ESP32 (PlatformIO): medidor de pulsos + detector de vazamento
simulator/   o mesmo motor, em TypeScript (vitest)
web/         painel (Vite + TypeScript, zero dependências de runtime)
docs/        arquitetura, fiação, calibração
```

## Testes

| Suíte | Testes | Comando |
|---|---|---|
| Simulador (vitest) | 69 | `cd simulator && npm test` |
| Firmware (Unity) | 18 | `cd firmware && pio test -e native` |
| Web (typecheck + lint + build) | — | `cd web && npm run typecheck && npm run lint && npm run build` |
| Console silencioso (A39) | 0 mensagens | `cd web && npm run console-check` |
| **Total** | **87** | |

CI (GitHub Actions): testes + lint + build, auditoria de dependências
(`npm audit`), Gitleaks (histórico completo, com trava A51),
TruffleHog `--verify`, Trivy, Semgrep + SARIF, build ESP32, ZAP DAST
contra o site, Socket.dev, OSSF Scorecard, verificação do
`actions.lock` e Zizmor. Tudo bloqueante — nenhum `continue-on-error`.

## Segurança

- Nenhum segredo no código: Wi-Fi, MQTT e WhatsApp vivem em
  `firmware/src/secrets.h` (nunca commitado — está no `.gitignore`).
- Nenhum dado sai do navegador: o painel é 100% local, sem requisição
  externa, com CSP restritiva e frame-buster.
- Telemetria MQTT com TLS 8883 + CA + credencial por dispositivo
  (fail-closed sem CA/credencial; texto claro 1883 só na bancada local
  explícita, sem credencial/comando), sem dado pessoal — só o apelido
  da unidade
  (ex.: "Ap. 101"), nunca nome de morador.
- Falha fechada: sensor sem pulso plausível vira FALHA, nunca falso
  "sem vazamento"; vazão acima do físico do sensor não soma consumo.
- Veja `SECURITY.md` (como reportar) e `THREAT-MODEL.md` (ameaças,
  controles e o que é N/A com motivo).
- **Canary token (A49):** tripwire de detecção — https://canarytokens.com/feedback/images/l94ysud4rdlr4lb6yx7wumfhu/contact.php — se alguém acessar essa URL, um alerta vai para o e-mail de monitoramento do mantenedor.

## Próximos passos / Roadmap

- [ ] NTP no firmware (hora real para a janela da madrugada).
- [ ] Persistência da leitura mensal (EEPROM/Flash) — hoje o total
      zera no reinício; o rateio do mês precisa da leitura acumulada.
- [ ] Modo de calibração no painel (fator pulsos/L por unidade).
- [ ] Exportação do rateio em CSV/PDF para o síndico.
- [ ] Alerta por e-mail/Telegram além do WhatsApp.

## Licença

MIT — veja `LICENSE`.


Matriz de camadas de testes (baseline A65): [docs/MATRIZ-TESTES.md](docs/MATRIZ-TESTES.md).
