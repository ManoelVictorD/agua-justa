# Produto: Água Justa



## Persona
Quem sente a dor que este projeto resolve, no contexto de uso real
descrito no README. Sem persona inventada além do uso documentado.

## Métrica de sucesso
A tarefa principal conclui sem erro e sem vazamento: suíte verde,
console limpo, demonstração abrindo e fluxo principal executável de
ponta a ponta por um usuário novo seguindo o "Como usar".

## Critérios de aceite
- Fluxo principal funciona como documentado, com estados de erro claros.
- Nenhum dado sai do dispositivo/serviço sem necessidade declarada
  (ver PRIVACY.md quando aplicável).
- Acessível por teclado, com foco visível e movimento reduzido.
- Regressão coberta por teste automatizado no CI.

## Produto, persona e métricas (ESP-01)

Jobs-to-be-done (JTBD): quando fecho o mês do condomínio, quero cobrar cada unidade pelo que ela consumiu e saber do vazamento antes da conta, para o rateio deixar de ser no escuro e a discussão com morador ter número.

Métrica North Star: unidades com leitura medida e custo calculado pelo consumo no fechamento do mês. Definição registrada neste documento; o painel roda local e não coleta telemetria, então nenhum valor é afirmado sem o registro do próprio condomínio.

Métrica de guarda: sensor sem pulso plausível vira falha nomeada, nunca falso sem vazamento, e nenhum nome de morador sai do aparelho, só o apelido da unidade.

## Árvore de oportunidade e solução (ESP-01, baseline A131)

Método de Teresa Torres (Product Talk): resultado mensurável no topo, oportunidades do cliente no meio, soluções comparadas embaixo e teste de suposição antes de construir a próxima evolução.

Resultado: aumentar as unidades fechadas pelo consumo medido a cada mês, que é a North Star acima, com o vazamento aparecendo antes de virar conta.

Oportunidades derivadas da dor documentada no README:

- O prédio com hidrômetro individual continua rateando por fração ideal porque ninguém lê os medidores nem faz a conta.
- O vazamento se dilui no rateio e ninguém vê qual unidade está perdendo água.
- O síndico não tem, lado a lado, o que cada unidade pagaria pelo consumo e o que a fração ideal cobra dela.
- A tarifa muda por cidade e por faixa, e a conta manual erra justamente onde o morador confere.

Soluções comparadas:

| Solução | Como ataca a oportunidade | Custo e risco | Decisão |
|---|---|---|---|
| Sensor de fluxo por unidade com ESP32, detector local e painel de rateio medido contra fração ideal | Mede, custa em reais, alerta no local sem rede e mostra a diferença por unidade | Pede instalação e calibração por unidade; não é hidrômetro certificado, limite declarado | Adotada: fecha medição, custo e alerta no mesmo ciclo, que é a dor inteira |
| Leitura manual mensal do hidrômetro com planilha de rateio | Troca fração ideal por consumo lido uma vez por mês | Depende de visita, digitação e conferência; vazamento só aparece no fechamento | Descartada como rota principal: resolve o rateio e perde o alerta, metade da dor |
| Hidrômetro inteligente comercial com plataforma da concessionária | Medição certificada e leitura remota pronta | Custo por unidade, contrato e dado fora do condomínio; a conta oficial continua sendo da companhia | Descartada nesta etapa: entrega certificação que o protótipo declara não ter, a preço que o condomínio pequeno não paga |
| Só alerta de vazamento, sem rateio medido | Avisa fluxo contínuo anômalo | Mantém a cobrança por fração ideal e a discussão sem número | Descartada: ataca o sintoma e mantém a injustiça do rateio, que é o nome do produto |

Teste de suposição da próxima evolução (persistência da leitura mensal no firmware, hoje no roadmap, porque o total zera no reinício): hipótese declarada de que reinício do ESP32 no meio do mês é frequente o bastante para quebrar o fechamento pelo consumo. Método barato antes de construir: registrar em bancada e em instalação piloto quantos reinícios acontecem por unidade em um mês e quanta leitura se perde em cada um. Limiar declarado antes, como hipótese e não como fato: só priorizar a persistência antes da exportação do rateio se algum reinício apagar leitura de mais de um dia de consumo típico da unidade. Sem perda relevante, a exportação para o síndico vem primeiro.

## Classificação de Kano das funcionalidades (ESP-01, baseline A158)

Método de Kano e outros (1984): cada funcionalidade é classificada pelo efeito assimétrico de presença e ausência sobre a satisfação. Origem desta classificação: hipótese registrada com evidência do uso documentado no README, sem amostra de síndicos ou moradores; por isso nenhum coeficiente de satisfação ou de insatisfação é afirmado. Quando houver amostra, aplica-se o par de perguntas funcional e disfuncional e registram-se os coeficientes.

| Funcionalidade | Situação | Classe | Justificativa |
|---|---|---|---|
| Medição por unidade com total em litros e metros cúbicos | Existente | Obrigatória | Sem leitura por unidade não há rateio medido; é o objeto mínimo do produto |
| Falha nomeada quando o sensor não entrega pulso plausível | Existente | Obrigatória | Falso sem vazamento é pior que ausência de alerta, porque encerra a vigilância |
| Rateio medido contra fração ideal, lado a lado, com diferença em reais | Existente | Desempenho | Quanto mais claro o comparativo, menos discussão no fechamento; valor proporcional à clareza |
| Alerta de vazamento decidido no local, sem depender de rede | Existente | Desempenho | Quanto mais cedo o alerta, menor a conta; buzzer e LED funcionam mesmo com a rede fora |
| Simulador sem hardware com cenários e o mesmo motor | Existente | Atrativa | O síndico espera painel; ver o vazamento nascer na simulação antes de instalar surpreende e vende a ideia ao condomínio |
| Tarifa editável por faixas, taxa fixa e área comum | Existente | Obrigatória | Tarifa errada invalida cada real mostrado e a confiança no fechamento |
| Persistência da leitura mensal no firmware | Candidata | Obrigatória | Se o total zera no reinício, o fechamento do mês quebra; entra conforme o teste de suposição acima, e incompleta reprova o uso em fechamento real |
| Exportação do rateio em CSV e PDF para o síndico | Candidata | Desempenho | Facilita a prestação de contas na proporção do retrabalho que elimina |
| Alerta por e-mail e Telegram além do WhatsApp | Candidata | Atrativa | Agrada quem já usa esses canais, sem ser esperado de um medidor de água |
| Modo de calibração no painel por unidade | Candidata | Desempenho | Melhora a precisão onde o fator de pulsos por litro foge do padrão |
| Ranking público de consumo entre moradores | Candidata | Reversa | Expõe vizinho, gera conflito e fere a guarda de só usar apelido da unidade; fora sem justificativa registrada |
| Tema visual do painel por condomínio | Candidata | Indiferente | Não muda leitura, alerta nem rateio; fora do plano sem justificativa registrada |

Regra de decisão: funcionalidade obrigatória incompleta reprova o lançamento, mesmo com atrativas prontas. Indiferente e reversa não entram sem justificativa registrada neste documento.
