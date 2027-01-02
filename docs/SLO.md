# SLO e recuperação — Água Justa

- **Objetivo:** demonstração/serviço disponível e íntegro; orçamento
  de erro mensal de 1% das verificações de uptime (quando há uptime).
- **Detecção:** workflow de uptime/console do CI; falha abre alerta e
  só fecha com recuperação verificada, nunca por silêncio.
- **Recuperação:** rollback pela release anterior (docs/ROLLBACK.md);
  dado local do usuário não é tocado pela recuperação.
- **Revisão:** SLO e orçamento revistos a cada rotação de especialistas.

## Quando a Água Justa chama uma pessoa (2026-12-26)

Medição de água por unidade mexe com a conta do condomínio, então o
chamado humano aqui pede três condições juntas: página pública fora
do ar ou rateio calculado errado de forma reproduzível, impacto
visível para quem confere a própria unidade, e ação clara esperando
decisão, como rollback da demonstração ou correção da regra de
rateio. Oscilação única do uptime, recuperação automática ou
divergência de captura visual viram issue e aguardam o orçamento de
erro, sem acordar ninguém. E alerta da mesma causa já em tratamento
não se repete como chamado novo: quem já está corrigindo não precisa
ser chamado outra vez.

## Degradacao graciosa do rateio, 2027-01-02

Gatilho: medidor de uma unidade sem leitura fresca no fechamento, ou
enlace do predio fora por horas. Reducao: o rateio fecha com a ultima
leitura valida da unidade, marcada como estimada, e as demais
unidades seguem com leitura real; area comum nao e redistribuida em
silencio. Limite aceito: diferenca entre medido e fracao ideal da
unidade estimada nao vira cobranca sem conferencia. Sinalizacao:
conta da unidade declara leitura estimada e data da ultima leitura.
Exercicio: simulador com unidade sem consumo e tarifa invalida cobre
o caminho degradado; retorno ao completo na primeira leitura fresca,
com acerto registrado. Sem cascata: um medidor mudo nao trava o
fechamento do predio inteiro.
