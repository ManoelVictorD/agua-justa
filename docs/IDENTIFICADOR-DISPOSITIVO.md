# Identificador unico do medidor, ESP-09, 2027-01-02

Base: HEAD d5f76067770e49753fa8863e890f63497259ae4c. Capacidade Device Identification do NISTIR 8259A
aplicada ao medidor por unidade.

- Identificador logico: codigo unico por medidor, gerado no
  provisionamento, nunca compartilhado entre unidades e nunca derivado
  so do endereco de rede, que muda com o roteador do predio.
- Identificador fisico: o mesmo codigo gravado na carcaça e em
  etiqueta interna acessivel ao tecnico autorizado, junto de modelo e
  versao de hardware.
- Vinculo: inventario de ativos liga identificador logico, marcacao
  fisica, unidade atendida, versao de firmware e responsavel pela
  instalacao.
- Protecao contra copia: medicao assinada com chave do aparelho;
  identificador copiado de outra unidade nao assina e e recusado ou
  detectado no fechamento.
- Troca de placa, modulo de rede ou carcaça atualiza o vinculo com
  registro datado; unidade sem identificacao e tratada como nao
  gerenciavel e nao entra no rateio ate regularizar.
- Amostra de conferencia: duas unidades do mesmo predio mostram
  identificadores distintos no inventario e na carcaça.
