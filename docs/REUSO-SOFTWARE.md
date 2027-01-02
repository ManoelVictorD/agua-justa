# Reuso de software existente bem protegido, 2027-01-02

HEAD base: d5f76067770e49753fa8863e890f63497259ae4c. Registro PW.4 do medidor por unidade.

Reaproveitado: plataforma embarcada ESP32 com secure boot e OTA
assinado por ECDSA de biblioteca, MQTT sobre TLS da pilha consagrada
e, no simulador, Vitest e TypeScript fixados em lockfile. Assinatura,
transporte seguro e relogio nao foram reinventados; o codigo proprio
e a regra de rateio, a validacao de tarifa e a guarda de medicao com
HMAC usando primitiva da plataforma. Procedencia: SBOM no CI,
Dependabot, actions por SHA e chave de assinatura fora do repo,
documentada em `.env.example`. Configuracao segura como codigo:
sdkconfig de secure boot versionado e particoes OTA A/B. Recusado:
criptografia propria para assinar firmware. Conferencia de
conformidade: 2027-01-02. Reavaliar ao trocar de modulo de rede ou de
biblioteca de assinatura.
