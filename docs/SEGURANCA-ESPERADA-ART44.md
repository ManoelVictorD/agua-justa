# Seguranca esperada pelo titular, LGPD artigo 44, 2027-01-02

Base: HEAD d5f76067770e49753fa8863e890f63497259ae4c. Tratamento irregular e o que nao fornece a
seguranca que o titular pode esperar, consideradas circunstancias,
modo, resultado, riscos esperados e tecnicas disponiveis a epoca.

- Medicao por unidade: consumo revela rotina do morador. Esperado:
  leitura assinada, transporte cifrado e acesso so de quem fecha a
  conta. Entregue: HMAC por aparelho, TLS e credencial por medidor.
  Lacuna: nenhuma conhecida nesta passada.
- Rateio e conta: erro de cobranca e dano direto. Esperado: tarifa
  validada e conta conferivel. Entregue: validacao de tarifa com
  teste de cobertura de instrucoes e diferenca contra fracao ideal
  aberta ao morador.
- Historico de consumo: esperado reter so o necessario ao fechamento
  e a contestacao. Entregue: retencao declarada no PRIVACY.md e
  apagamento pelo canal do SECURITY.md.
- Revisao: reavaliar quando tecnica nova de protecao estiver
  disponivel ou o risco mudar, com data registrada aqui. Quem deixar
  de adotar a medida devida responde pelo dano, sem escudo de
  conformidade formal.
