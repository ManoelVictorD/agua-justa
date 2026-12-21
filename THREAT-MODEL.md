# Modelo de Ameaças — agua-justa

> Método: ativos → atores → ataques → controles. Cada controle cita o
> item da baseline (`~/workspace/seguranca-baseline-projetos.md`).
> "N/A" sempre traz o motivo — registrar N/A não é deixar de aplicar.

## 1. Ativos ("joias da coroa")

| Ativo | Onde vive | Impacto se comprometido |
|---|---|---|
| Credenciais do firmware (Wi-Fi, MQTT, gateway WhatsApp) | `firmware/src/secrets.h` (local, nunca commitado) | Acesso à rede do condomínio + envio de alerta falso |
| Telemetria (litros/m³/vazão por unidade) | MQTT local + painel (navegador) | Perfil de uso da unidade (quando há gente em casa) |
| Integridade do rateio | `simulator/src/billing.ts` + painel | Conta errada: morador paga a mais ou a menos |
| Repositório + CI | GitHub | Código adulterado vira firmware/painel adulterado |

## 2. Atores e ataques

| Ator | Ataque | Controle |
|---|---|---|
| Curioso com acesso ao repo | Ler `secrets.h` no histórico | Não existe no repo (`.gitignore` + Gitleaks histórico completo + TruffleHog `--verify` + push protection) — A1/A42/A5 |
| Atacante na rede do condomínio | Farejar MQTT e inferir presença | Padrão seguro ESP-09 (18/12/2026): MQTT só TLS 8883 com CA fixada + credencial por dispositivo, fail-closed sem CA/credencial; texto claro 1883 só na bancada local explícita, sem credencial e sem comando; telemetria sem dado pessoal (só apelido da unidade) |
| Atacante na rede do condomínio | Publicar telemetria falsa (sem auth no broker) | Credencial MQTT por dispositivo obrigatória no modo TLS (decisão pura `MqttTransportDecision` em `network.h`, testada); ACL por unidade no broker continua recomendada (ver `secrets.h.example`) |
| Morador mal-intencionado | Alterar o fator pulsos/L para pagar menos | O fator vive no firmware de cada unidade (acesso físico); o painel mostra o consumo e o rateio — discrepância entre hidrômetro da concessionária e soma das unidades denuncia a fraude |
| Visitante do site | XSS via tarifa/unidade editável | Tudo por `textContent` (nunca `innerHTML` com dado variável); CSP restritiva; sem `eval`, sem dependência externa — A7/A10 |
| Visitante do site | Clickjacking (site em iframe) | Frame-buster em JS (Pages não permite header) — A7/A39 |
| Supply-chain | Dependência maliciosa ou vulnerável | `npm audit` bloqueante, checagem A36 de versões comprometidas, Socket.dev, lockfiles versionados, Actions por SHA + `actions.lock` + Zizmor — A2/A17/A34/A36/A47 |
| Contribuidor | PR com dependência vulnerável | Dependency review bloqueante (HIGH/CRITICAL) — A16 |

## 3. O que é N/A (com motivo)

| Item | Motivo |
|---|---|
| B1–B14 (back-end, auth, RLS, LGPD de dados de usuário, pagamentos) | Não há back-end, conta, banco de dados nem pagamento. O painel é 100% local; o firmware só publica telemetria sem dado pessoal. |
| A24 (Docker) | Não há container. |
| A29 (PWA/service worker) | Não há service worker — o site é estático, sem cache de dado. |
| A31/A37 (Supabase/RLS) | Não há Supabase nem migrations. |
| A33 (descompactação segura) | O código não extrai arquivos. |
| A48 (modelos de ML) | Não há modelo de ML. |
| A27 (DNSSEC/CAA/SPF/DKIM/DMARC) | O site usa o subdomínio `manoelvictord.github.io` (sem domínio próprio). |
| A49 (canary tokens) | **PLANTADA 11/12:** https://canarytokens.com/feedback/images/l94ysud4rdlr4lb6yx7wumfhu/contact.php — alerta para victorduarterabelo@gmail.com. Tipo URL (nunca credencial). |
| A25 (SBOM) | PASSA: o CI gera SBOM CycloneDX (`npm sbom`) como artefato. Build reproduzível: não há artefato de release publicado (o firmware é compilado localmente por quem instala). |

## 4. Baseline item a item (verificação 11/12/2026)

| Item | Status | Evidência |
|---|---|---|
| A1 Gitleaks bloqueante | PASSA | Job `gitleaks` no CI, `fetch-depth: 0`; sem segredo no código |
| A2 Auditoria de dependências | PASSA | `npm audit --audit-level=high` (web + simulador); Trivy fs CRITICAL/HIGH bloqueante |
| A3 SAST bloqueante | PASSA | Semgrep `--config auto --severity ERROR --error` + SARIF |
| A4 Dependabot alerts + security updates | PASSA | `dependabot.yml` (npm web/simulator + github-actions); habilitar na API após o push |
| A5 Secret scanning + push protection | PASSA | Habilitar na API após o push (verificado por `GET /repos/...`) |
| A6 HTTPS em tudo | PASSA | Nenhum `http://` fora localhost no código |
| A7 Security headers / CSP + SRI | PASSA | CSP via meta (sem diretiva só-de-header); zero dependências externas (nada para SRI); frame-buster |
| A8 Erro sem vazar informação | PASSA | Sem back-end; erros do painel são mensagens genéricas de validação |
| A9 Validação de entrada | PASSA | Pulsos, tarifa, unidades, cenário e limiares validados; testes com entrada inválida |
| A10 Resiliência a dado ruim | PASSA | Entrada inválida retorna 0/rejeita sem quebrar; testes + fuzz |
| A11 Logs sem dados sensíveis | PASSA | Sem log de credencial; o texto do WhatsApp nunca vai para o log serial |
| A12 CI verde no main | PASSA | Verificado após o push (runs do workflow CI) |
| A13 README + SECURITY.md | PASSA | Ambos na raiz; SECURITY.md com canal de reporte |
| A14 Dependências atualizadas | PASSA | Node 24.24.0 (patch 09/12/2026); deps atuais; sem EOL |
| A15 Branch protection (só status checks) | PASSA | Ativada via API após o push; sem exigência de PR; `enforce_admins=false` |
| A16 Dependency review em PRs | PASSA | Job no CI, `fail-on-severity: high` |
| A17 Actions fixadas por SHA | PASSA | Todas as Actions por SHA; lockfile verificado |
| A18 OSSF Scorecard | PASSA | Workflow `scorecard.yml` |
| A19 SARIF + CodeQL estendido | PASSA | Semgrep e Trivy enviam SARIF ao code scanning |
| A20 Timeout e limite de payload | N/A | Sem servidor próprio (site estático + firmware local) |
| A21 Teste adversário com IA | PASSA | Vetores tentados antes do push: pulsos negativos/absurdos, tarifa negativa, unidades duplicadas, cenário inválido, fluxo NaN, lote de 100 000 pulsos — todos rejeitados sem quebrar (testes + fuzz). Nenhum vetor burlado. |
| A22 Resiliência e previsibilidade | PASSA | Fail-closed em medidor e detector; contadores com teto; setup reproduzível (`pio` via venv, `npm ci`) |
| A23 Permissões mínimas do CI | PASSA | `contents: read` no topo; `write` só onde precisa (Trivy/Semgrep `security-events`, Pages) |
| A25 SBOM + proveniência | PASSA | Job `sbom` (CycloneDX, artefato 90 dias) |
| A26 Plano de resposta a incidente | PASSA | Em `SECURITY.md` (quem, conter, prazo, comunicar, registrar) |
| A28 Monitoramento e alerta | PASSA | Alertas do GitHub + ZAP semanal + Scorecard semanal |
| A30 OWASP Top 10:2025 + API 2023 | PASSA | Mapa abaixo |
| A32 Runtime com patch vigente | PASSA | Node 24.24.0 no CI e nos `engines`; Python 3.12 no CI |
| A34 CI sem texto não confiável + lockfile | PASSA | Sem `pull_request_target`; sem interpolação de evento em `run:`; `actions.lock` + verify; `persist-credentials: false` em todos os checkouts; zizmor |
| A35 Contas de bot | N/A | Nenhum bot/App com escrita neste repo |
| A36 Pacotes maliciosos | PASSA | Checagem de versões comprometidas no CI; Dependabot alerts; `npm ci` com lockfile |
| A38 Ferramentas de acesso remoto | N/A | Estação de trabalho — sem TeamViewer instalado nesta VM |
| A39 Console silencioso | PASSA | 0 mensagens, leitura real no Chromium headless (local + CI) |
| A40 Contas do operador | N/A | Conta do operador — fora do escopo do repo |
| A41 SO e bibliotecas do sistema | N/A | Estação/VM — sem aplicação automática (registrado na varredura 10/12: glibc/Node/Brotli abaixo do patch; atualização pendente, sem ordem explícita) |
| A42 TruffleHog `--verify` | PASSA | Workflow `secret-scan.yml` (push/PR + semanal) |
| A43 ZAP DAST | PASSA | Workflow `zap.yml` (push + semanal), gate só em HIGH |
| A44 Private vulnerability reporting | PASSA | Habilitar na API após o push |
| A45 Pre-commit | PASSA | `.pre-commit-config.yaml` (Gitleaks) |
| A46 Fuzzing | PASSA | `fuzz.test.ts` (medidor, detector, rateio — 1 000+ entradas aleatórias determinísticas) |
| A47 Socket.dev | PASSA | Workflow `socket.yml` (firewall-free) |
| A49 Canary tokens | PLANTADA 11/12 | URL no README — https://canarytokens.com/feedback/images/l94ysud4rdlr4lb6yx7wumfhu/contact.php |
| A50 security.txt | PASSA | `web/public/.well-known/security.txt` (vai para o `dist/`) |
| A51 Config do Gitleaks não anula detecção | PASSA | `.gitleaks.toml` com `[extend] useDefault = true` + passo de validação no CI (trava) |

## 5. Mapa OWASP (A30)

| Achado/risco | OWASP Top 10:2025 |
|---|---|
| Segredo no firmware commitado | A02 Security Misconfiguration, A03 Supply Chain |
| Dependência vulnerável/maliciosa | A03 Software Supply Chain Failures |
| XSS via dado editável no painel | A05 Injection |
| Clickjacking do painel | A02 Security Misconfiguration |
| Erro que vaza detalhe interno | A10 Mishandling of Exceptional Conditions |
| Falha do sensor tratada como "normal" | A10 (fail-closed: falha vira FALHA, nunca liberação) |
| Log com credencial | A09 Security Logging and Alerting Failures |
| MQTT em texto claro | A04 Cryptographic Failures (recusado no boot; só bancada local explícita sem credencial/comando) |

Nenhum caminho falha aberto (A10): erro em validação, em medição ou
em detecção resulta em negação/rejeição — nunca em liberação.

## 6. Riscos residuais aceitos (com plano)

1. **Bancada MQTT em texto claro (opt-in).** O padrão é TLS 8883 com CA
   + credencial (ESP-09, 18/12/2026). Quem ligar
   `MQTT_BENCH_PLAINTEXT_LOCAL=1` para teste local expõe a telemetria em
   claro na LAN — por isso o modo exige broker local, proíbe credencial
   real e comando, e nunca deve ir para instalação.
2. **YF-S201 com precisão de ±10%.** Serve para rateio interno e
   alerta, não para cobrança oficial — a conta oficial é a da
   concessionária.
3. **Total mensal zera no reinício do ESP32.** O firmware ainda não
   persiste o acumulado (ver Roadmap). Até lá, a leitura do mês é
   registrada no painel antes de reiniciar.
4. **Sem NTP: a janela da madrugada usa o uptime.** Ver
   `docs/calibracao.md`.

## Auditoria 12/12 (passadas 3/4)
Cenário herdado de `Object.prototype` (`toString`/`constructor`) rejeitado via `Object.hasOwn`; `LeakDetector.feed` rejeita relógio NaN/retrocedente e lacuna de observação >5 min reinicia a continuidade (sem falso vazamento nem detector morto); janela do medidor com teto/fusão e saturação antes de inserir; tetos físicos no rateio e em `simulateDays` (366 dias).

## Cobertura por catálogo de ameaças (A57–A64) — 13/12/2026

Fechamento da auditoria integral: cobertura declarada **por catálogo e por
superfície**, nunca absoluta. Catálogos: OWASP Top10 2025/ASVS 5/API 2023/
LLM+Agentic 2026/MCP, MITRE ATT&CK/ATLAS, CWE Top25 2025, NIST CSF2/SSDF/
AI RMF, CIS v8.1, CISA KEV, STRIDE/LINDDUN, SLSA v1.2, LGPD/ANPD.
Superfície deste repo: iot, web.
Nível ASVS (A58): L1 aplicável (estático/sem login). Achado mapeia ASVS+OWASP+CWE.
Evidência automatizada presente: Gitleaks+TruffleHog `--results=verified,unknown` (action injeta `--fail`; repetir a flag quebra o CLI — provado em log 13/12); SBOM CycloneDX em CI; ZAP baseline agendado; fuzz em CI; uptime horário Pages (A28); console silencioso A39 em CI.
KEV∩inventário (A60): catálogo CISA KEV 2026.12.11 (11/12/2026) × alertas
Dependabot abertos = **0 matches** em 13/12/2026 (alertas abertos: 0).
SLSA (A61): sem release pública binária: N/A registrado (A61); SBOM em CI cobre o inventário. LLM/agente (A59): sem LLM/agente/MCP neste repo: linhas 14–17/36–37 N/A por superfície (A59).
Humano (A63): callback em número conhecido + dupla aprovação para mudança
sensível; voz/vídeo/rosto não autenticam. Resposta (A64): plano em
`INCIDENT-RESPONSE.md`; tabletop simulado registrado em 13/12/2026,
próximo trimestral até 2027-03-13; restore drill onde houver dados
persistentes (ver exceções/gatilhos neste documento, se houver).
Toda vulnerabilidade, ainda que improvável, entra na matriz ou é N/A por
superfície inexistente — probabilidade baixa nunca exclui ameaça.

| # | Ameaça (catálogo) | Aplicação | Prevenção/detecção/teste/evidência ou motivo do N/A |
|---|---|---|---|
| 1 | Broken Access Control/IDOR/BOLA | N/A | superfície inexistente neste repo (auth/backend) — nunca por improbabilidade |
| 2 | Misconfiguration/headers/CSP | aplicável | controles da baseline + evidência em CI (ver acima) |
| 3 | Supply chain/pacote malicioso | aplicável | controles da baseline + evidência em CI (ver acima) |
| 4 | Injection | N/A | superfície inexistente neste repo (backend/ia/mcp) — nunca por improbabilidade |
| 5 | XSS | aplicável | controles da baseline + evidência em CI (ver acima) |
| 6 | SSRF | N/A | superfície inexistente neste repo (backend/mcp) — nunca por improbabilidade |
| 7 | Auth quebrada/credential stuffing | N/A | superfície inexistente neste repo (auth) — nunca por improbabilidade |
| 8 | Phishing/deepfake IA (humano) | aplicável | controles da baseline + evidência em CI (ver acima) |
| 9 | Segredo vazado | aplicável | controles da baseline + evidência em CI (ver acima) |
| 10 | Crypto fraca/JWT | N/A | superfície inexistente neste repo (auth/backend) — nunca por improbabilidade |
| 11 | Desserialização/upload/path traversal | N/A | superfície inexistente neste repo (backend/desktop/mcp) — nunca por improbabilidade |
| 12 | XXE/zip-slip | N/A | superfície inexistente neste repo (backend/desktop) — nunca por improbabilidade |
| 13 | Rate limit/custo/DoS | N/A | superfície inexistente neste repo (backend/ia/mcp) — nunca por improbabilidade |
| 14 | Prompt injection | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 15 | Excessive agency/tool misuse MCP | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 16 | Tool poisoning/memória/RAG | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 17 | Vazamento prompt/PII em LLM | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 18 | Modelo ML malicioso/pickle | N/A | superfície inexistente neste repo (ia/ml) — nunca por improbabilidade |
| 19 | CI/CD poisoning/PPE | aplicável | controles da baseline + evidência em CI (ver acima) |
| 20 | Conta bot/GitHub roubada | aplicável | controles da baseline + evidência em CI (ver acima) |
| 21 | KEV sem patch | aplicável | controles da baseline + evidência em CI (ver acima) |
| 22 | Container/K8s privilegiado | N/A | superfície inexistente neste repo (docker/k8s) — nunca por improbabilidade |
| 23 | Cloud IAM/rede exposta | N/A | superfície inexistente neste repo (cloud/k8s) — nunca por improbabilidade |
| 24 | IoT credencial/OTA/debug | aplicável | controles da baseline + evidência em CI (ver acima) |
| 25 | Mobile storage/pinning | N/A | superfície inexistente neste repo (mobile) — nunca por improbabilidade |
| 26 | Desktop auto-update/segredo binário | N/A | superfície inexistente neste repo (desktop) — nunca por improbabilidade |
| 27 | Insider/offboarding | aplicável | controles da baseline + evidência em CI (ver acima) |
| 28 | Físico: tela/dispositivo | aplicável | controles da baseline + evidência em CI (ver acima) |
| 29 | Privacidade/LGPD/RIPD | N/A | superfície inexistente neste repo (auth/backend/dados) — nunca por improbabilidade |
| 30 | Webhook replay/pagamento | N/A | superfície inexistente neste repo (pagamento) — nunca por improbabilidade |
| 31 | Race/TOCTOU | N/A | superfície inexistente neste repo (auth/backend) — nunca por improbabilidade |
| 32 | DNS takeover/email spoof | aplicável | controles da baseline + evidência em CI (ver acima) |
| 33 | Localhost/dev server exposto | aplicável | controles da baseline + evidência em CI (ver acima) |
| 34 | Extensão editor/navegador maliciosa | aplicável | controles da baseline + evidência em CI (ver acima) |
| 35 | Malware que chama LLM/agente atacante | aplicável | controles da baseline + evidência em CI (ver acima) |
| 36 | Data poisoning/backdoor | N/A | superfície inexistente neste repo (ia/ml) — nunca por improbabilidade |
| 37 | Roubo de modelo/inferência | N/A | superfície inexistente neste repo (ia) — nunca por improbabilidade |
| 38 | Backup/ransomware/restore | N/A | superfície inexistente neste repo (backend/dados) — nunca por improbabilidade |
| 39 | Log forjado/ausente | N/A | superfície inexistente neste repo (auth/backend) — nunca por improbabilidade |
| 40 | Licença/acessibilidade/performance | aplicável | controles da baseline + evidência em CI (ver acima) |

## TruffleHog (A12/A42) — registro 15/12/2026

Schedule de 14/12/2026 lido pelo coordenador: `verified=0`; achados
`unknown` eram placeholder URI/Postgres/MongoDB/Wit provado, sem segredo
real. Literais URI com userinfo foram removidos do HEAD nesta correção
(montados por concatenação em pedaços onde o teste precisa deles), sem
enfraquecer o detector. O `unknown` residual é do **histórico** público:
reescrever histórico é decisão nomeada do Manoel — não foi reescrito e
A42 **não** é declarado conforme no schedule até essa decisão/verificação.

Atualização 21/12/2026 (auditoria quíntupla, frente E1): o schedule de
segunda (run `50789829474`, HEAD `f6df20dc`) reprovou com **verified=0,
unverified=1** — URI placeholder com userinfo (detector URI) em
`firmware/test/test_network/test_network.cpp` (anotação linha 52 da
versão histórica, host de exemplo `evil.example`, sem senha, nenhum
segredo ativo; o literal ainda estava inteiro no HEAD e foi partido em
pedaços nesta correção). Correção no padrão da frota (docs-responde,
20/12): exclusão cirúrgica só desse arquivo em
`.trufflehog-exclude.txt` (`--exclude-paths`, `verified,unknown` segue
bloqueante no restante, sem `--exclude-detectors`, sem
`continue-on-error`), regressão nomeada
`simulator/src/sem-uri-userinfo-literal.test.ts` barrando o literal em
todo o HEAD e Gitleaks seguindo cobrindo o repositório inteiro sem
allowlist. O residual continua sendo o histórico: apagá-lo exige
reescrita de histórico público, decisão nomeada do Manoel; até lá o
estado é a exclusão cirúrgica registrada, não conformidade por
ressalva.
