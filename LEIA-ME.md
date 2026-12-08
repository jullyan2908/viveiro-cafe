# Viveiro Café — versão 2.5.1

App de estoque, clientes e vendas das mudas de café. Funciona no celular e no computador, instala como aplicativo e continua funcionando sem internet.

## Novidade da 2.5: resumo das retiradas em imagem ou em texto

Na venda, em Retiradas, **Enviar resumo** abre uma janela com a imagem do resumo e o texto. Quando a venda tem mais de uma retirada, dá para escolher no alto da janela:

- **Última retirada:** o que foi no último caminhão, e quanto já saiu da venda e quanto falta.
- **Todas as retiradas** (2.5.1): cada caminhão com a data e o que levou, e o total. No texto, uma linha por caminhão.

E os dois botões:

- **Enviar imagem:** abre o compartilhar do celular com a imagem pronta (escolha o WhatsApp). No computador, a imagem é baixada.
- **Enviar texto:** abre o WhatsApp com a mensagem, como antes. Se o cliente não tem telefone, o WhatsApp abre para você escolher a conversa.

A imagem mostra o nome e o telefone do viveiro (dos dados do comprovante), o cliente, o que foi em cada caminhão (variedade, caixas de 54, de 45 ou a granel, e quantas mudas), a observação, e quanto já saiu da venda e quanto falta. Não mostra valores em dinheiro.

### Como atualizar (quem já usa a 2.0, a 2.1, a 2.2, a 2.3, a 2.4 ou a 2.5)

O pacote da 2.5.1 traz só os arquivos que mudaram desde a 2.0, inclusive os da 2.1 à 2.5, nas mesmas pastas. Serve para quem está em qualquer uma delas. O seu `js/config.js` (dados do Firebase) não vem nele e fica como está.

1. Suba os arquivos do pacote por cima dos atuais, no mesmo lugar onde o app está publicado, mantendo as pastas (`js/`, `js/telas/`, `css/`, `vendor/`, `testes/`…). No GitHub: Add file → Upload files, arraste o conteúdo da pasta e confirme em Commit changes.
2. Abra o app em cada aparelho e toque em **Atualizar** quando aparecer "Nova versão disponível". Se não aparecer, feche o app por completo (tire da lista de apps abertos) e abra de novo; às vezes é preciso repetir uma vez. Em **Mais**, no fim da tela, confira se aparece a versão 2.5.1.
3. Não precisa mexer nas regras do Firestore nem refazer a migração.

> Atualize todos os aparelhos. Um aparelho com versão anterior não mostra as caixas (nem as alugadas sem mudas) e, se alguém corrigir por ele uma retirada que foi em caixas, as caixas daquela retirada se perdem.

## Novidade da 2.4: alugar só as caixas, sem mudas

Para quem aluga as caixas sem comprar mudas.

- **Onde lançar:** toque em **Alugar caixas**, na ficha do cliente ou em Estoque → Caixas. Informe quantas caixas de cada tamanho, a data e, se quiser, uma observação (a placa do caminhão, por exemplo). Confira o resumo e toque em **Registrar aluguel**.
- **Como conta:** igual às caixas que vão com mudas: o aluguel por dia dos Ajustes das caixas, com no mínimo 1 diária. Na devolução, as caixas mais velhas voltam primeiro, venham de venda ou de aluguel. O aluguel se recebe pelo **Receber aluguel** da ficha do cliente, ou marcando "Recebi esse aluguel agora" na devolução.
- **Onde aparece:** na ficha do cliente, na lista **Caixas alugadas** (dá para apagar um aluguel lançado errado); em Estoque → Caixas e no Painel, nas caixas com clientes e no aluguel a receber; no Excel, na aba Caixas, com a origem "Só caixas". Não aparece em Vendas e não mexe no estoque de mudas.

## Novidade da 2.3.1: caixa que volta no mesmo dia paga 1 diária

Cada caixa paga no mínimo 1 diária. Se sai e volta no mesmo dia, conta 1 diária (antes, não contava). O resto continua igual: conta 1 diária a cada dia que vira, e na devolução as caixas mais velhas voltam primeiro. A regra vale também para as devoluções já lançadas.

## Novidade da 2.3: caixas emprestadas

Para controlar as caixas que vão com as mudas: quantas você tem, onde estão, há quantos dias e o aluguel de cada cliente.

- **Primeiro passo:** em **Estoque → Caixas**, toque em **Cadastrar caixas** e informe cada tipo de caixa: quantas mudas cabem (54, 45…), quantas você tem e o aluguel por dia (por exemplo, R$ 1,00). Ali também dá para escolher depois de quantos dias o app avisa que as caixas estão paradas com o cliente (30, se não mudar).
- **No caminhão:** em **Registrar retirada**, toque em **Adicionar ao caminhão** para cada parte da carga: caixas de 54, caixas de 45 ou a granel, de cada variedade. As mudas já vêm calculadas (40 caixas × 54 = 2.160); se alguma caixa foi com menos, é só mudar. **Levou o resto a granel** completa o que faltar. Um mesmo caminhão pode levar caixas dos dois tamanhos, variedades diferentes e mudas a granel.
- **Cliente que leva na hora:** em **Nova venda**, marque "O cliente já levou as mudas" e, se foi em caixas, toque em **Adicionar caixas**. O que não for em caixas conta como a granel.
- **Aluguel por dia, à parte:** cada caixa conta o aluguel por dia do dia em que sai até o dia em que volta, 1 diária a cada dia que vira; se volta no mesmo dia, conta 1 diária. O aluguel **não entra** no total das mudas nem no que falta receber das mudas: ele tem o seu próprio **Receber aluguel**, na venda e no cliente.
- **Devolução:** em **Registrar devolução** (no cliente ou em Estoque → Caixas), diga quantas caixas voltaram de cada tamanho e quantas voltaram quebradas. As que voltam dão baixa nas mais antigas do cliente, mesmo que tenham saído em outra venda. As quebradas saem do total de caixas do viveiro. Se o cliente pagou o aluguel na hora, marque **Recebi esse aluguel agora**.
- **Estoque → Caixas:** quantas caixas estão no viveiro e quantas com clientes, de cada tamanho; o aluguel a receber e quanto ele sobe por dia; e cada cliente com quantas caixas, há quantos dias e quanto deve de aluguel.
- **No cliente:** as caixas com ele, o aluguel, as devoluções (dá para apagar uma lançada errado) e **Pedir as caixas no WhatsApp**, com a mensagem pronta.
- **Painel:** o número grande passa a dizer **A receber das mudas**; um cartão mostra o aluguel de caixas a receber; e aparece um aviso quando um cliente passa dos dias combinados com as caixas.
- **Comprovante:** cada caminhão com o que foi (caixas de 54, de 45, a granel) e, num quadro à parte, o aluguel das caixas: até hoje, recebido e falta receber, com cada saída de caixas e os dias.
- **Excel e backup:** a planilha ganha a aba **Caixas** (cada saída de caixas, quando voltou, os dias e o aluguel) e colunas de caixas e aluguel nas abas Clientes, Vendas e Retiradas. O backup guarda os tipos de caixa, o que foi em cada caminhão, as devoluções e o aluguel recebido.
- **Quem não usa caixas** não vê nada diferente até cadastrar a primeira.

## Novidade da 2.2: comprovante de venda

Um comprovante para cada venda, para mandar ao cliente pelo WhatsApp ou imprimir.

- **Na venda,** toque em **Comprovante** (no alto, ao lado da data). Aparece o comprovante do jeito que o cliente vai receber.
- **Enviar PDF** abre o compartilhar do celular (WhatsApp, e-mail…). No computador, o PDF é baixado. O nome do arquivo leva o cliente e a data, por exemplo `comprovante-fazenda-santa-rita-2026-10-20.pdf`.
- **Imprimir** sai em uma folha A4, só com o comprovante.
- **O que vai no comprovante:** os dados do viveiro, o número da venda (Nº V9…), o cliente, a data, as mudas com o preço de cada uma, o total, quanto já foi pago e quanto falta, a chave PIX (só quando falta pagar), as retiradas com o que ainda falta sair, espaço para as duas assinaturas e, no rodapé, "Comprovante de venda" com o dia e a hora em que foi gerado.
- **Dados do viveiro:** o app pede na primeira vez que você abre um comprovante. Só o nome é obrigatório; CPF ou CNPJ, inscrição estadual de produtor, RENASEM, endereço, telefone e PIX são opcionais. Para mudar depois: **Mais → Comprovante de venda → Dados do viveiro**.
- **CPF ou CNPJ do cliente:** campo novo e opcional em **Editar cliente**. Sai no comprovante e na planilha. O app confere os dígitos e já aceita o CNPJ novo, com letras.
- **Acompanha a venda:** se um pagamento ou uma retirada for lançado em outro aparelho com o comprovante aberto, ele se atualiza sozinho.
- **Backup e Excel:** o backup guarda os dados do viveiro e o CPF/CNPJ dos clientes; a aba Clientes da planilha ganhou a coluna CPF/CNPJ.
- **Não é nota fiscal.** A nota fiscal da venda continua sendo emitida à parte, no sistema oficial.

## Novidade da 2.1: retirada aos poucos

Para pedidos grandes que saem do viveiro em vários caminhões (por exemplo, 25.000 mudas que vão em levas de 4.000, 3.000, 6.000…):

- **Registrar retirada:** na venda, toque em **Registrar retirada**, digite quantas mudas saíram (ou toque em **Levou tudo**), a data e, se quiser, uma observação (placa, motorista). Antes de salvar o app já mostra como fica: "com esta retirada, 17.000 de 25.000; ainda vão faltar 8.000".
- **Na venda:** a parte **Retiradas** mostra quanto já saiu, quanto falta, cada caminhão e quanto o cliente já levou em dinheiro comparado ao que pagou. **Enviar resumo** manda pelo WhatsApp algo como "Registrei a retirada de 6.000 Catuaí Vermelho 144 em 05/11. Até agora saíram 13.000 de 25.000 mudas; faltam 12.000."
- **Na lista de vendas:** a venda mostra "13.000 de 25.000 retiradas" com uma barrinha.
- **Venda com várias variedades:** um campo para cada variedade.
- **Lançou errado?** Toque na retirada para corrigir ou apagar (com Desfazer).
- **Quando sai a última muda**, a venda fica como Entregue sozinha.
- **Estoque:** continua baixando na hora da venda, como antes; a retirada só marca o que já saiu do viveiro. A variedade mostra quantas mudas vendidas ainda estão no viveiro esperando retirada, e a contagem de estoque avisa para não contá-las.
- **Cancelar uma venda que já começou a sair** devolve ao estoque só as mudas que não saíram.
- **Vendas de antes do controle de entrega** ganham o botão **Controlar retiradas**.
- **Excel:** colunas Retirado e Falta retirar na aba Vendas e uma aba nova, Retiradas.
- O botão "Marcar como entregue" foi trocado por **Registrar retirada** → **Levou tudo**.

## O que veio na versão 2

- **Telas novas para o celular:** abas embaixo (Painel, Estoque, Vendas, Clientes, Mais), botões grandes, confirmações dentro do app e telas de carregamento, de erro e de "nada aqui ainda".
- **Painel que mostra o que importa:** quanto você tem a receber, estoque total, vendas para entregar, vendas sem preço, variedades com estoque baixo e **Quem me deve**, com botão para cobrar pelo WhatsApp.
- **Vendas completas:** várias variedades na mesma venda, total na hora, receber pagamento aos poucos, marcar entrega, editar, cancelar (as mudas voltam ao estoque) e excluir do histórico.
- **Estoque com histórico:** entrada, perda e contagem, cada uma com motivo opcional; estoque mínimo por variedade.
- **Clientes:** ligar, WhatsApp, extrato de compras e contrato em PDF.
- **Dados mais seguros:** lixeira de 30 dias, backup automático antes de "Apagar todos os dados", "Restaurar backup" mostrando o que vai mudar e aviso quando faz tempo que você não salva um backup.
- **Vários aparelhos ao mesmo tempo:** cada cliente, variedade e venda agora é um registro próprio; dois aparelhos lançando vendas no mesmo instante não sobrescrevem um ao outro.
- **Datas certas:** vendas lançadas à noite não caem mais no dia seguinte.
- **Abre sem piscar a tela de entrada**, funciona sem internet e avisa quando existe versão nova.

## Como publicar (nesta ordem)

**1. Guarde um backup do app atual.** No app de hoje: Ferramentas → Salvar backup. É só garantia: a migração não apaga nem altera nada do que já existe.

**2. Publique as regras do Firestore.** No Console do Firebase: Firestore Database → aba Regras → cole o conteúdo de `firestore.rules` → Publicar. Faça isso **antes** de abrir a versão 2: sem essas regras o app mostra "Acesso negado".

**3. Feche o acesso para outras contas (recomendado).** Esconder o botão "Criar conta" (já vem escondido em `js/config.js`) não impede ninguém de criar conta direto no Firebase. Com a regra padrão, quem criar uma conta não enxerga os seus dados, mas ainda consegue guardar dados próprios no seu projeto. Para fechar de vez, use a variante comentada no fim de `firestore.rules`: troque a regra pela versão com `request.auth.token.email == "seu-email@exemplo.com"` (com o e-mail que você usa para entrar) e publique de novo. Pelo que consegui conferir, o Firebase comum não tem um botão para desligar cadastros; essa regra é o jeito de resolver.

**4. Publique os arquivos** no mesmo lugar onde o app já está hospedado (GitHub Pages, Netlify, Firebase Hosting…). Envie a pasta inteira, sem `node_modules`. Os arquivos antigos `app.js` e `style.css` não são mais usados e podem ser apagados.

**5. Abra o app em cada aparelho.** Se aparecer "Nova versão disponível", toque em Atualizar. Na primeira vez em uma conta com dados, aparece **Atualização dos seus dados** com o resumo do que foi encontrado (por exemplo, "5 clientes, 5 variedades e 8 vendas"). Toque em **Atualizar agora** e espere terminar. Precisa de internet nesse momento.

**6. Confira os números** do resumo com o que você esperava e dê uma olhada no Painel, em Estoque, em Clientes e em Vendas.

> **Atualize todos os aparelhos antes de lançar qualquer coisa.** Um aparelho que continuar com a versão antiga grava no lugar antigo, e a versão 2 não lê mais esse lugar depois da migração.

## Se algo der errado

- **Os dados antigos continuam intactos.** A migração só copia: o documento antigo (`usuarios/<conta>/viveiro/dados`) não é alterado. Se der qualquer erro, a tela explica e dá para tentar de novo.
- **Para voltar à versão antiga:** publique de novo os arquivos antigos. Ela lê o documento antigo, que está como estava. O que você lançar na versão 2 depois da migração não aparece na antiga, então só volte atrás se ainda não lançou nada de importante (ou guarde um backup da versão 2 antes).
- **Para restaurar um backup:** Mais → Restaurar backup. Backups do app antigo também funcionam; o app mostra o que vai ser substituído antes de você confirmar.
- **Apagou sem querer?** Mais → Lixeira guarda clientes, variedades e vendas por 30 dias.

## Contratos em PDF (Cloudinary)

Os PDFs ficam no Cloudinary, enviados sem senha pelo preset `viveiro-cafe`. Quem descobrir o nome da nuvem e do preset (eles aparecem no código do app) consegue enviar arquivos para a sua conta. Para reduzir o risco, no painel do Cloudinary vá em Settings → Upload → Upload presets → `viveiro-cafe` → Edit e:

- preencha **Allowed formats** com `pdf`;
- defina uma pasta fixa para os contratos (por exemplo `contratos`).

O app já recusa arquivos acima de 8 MB, mas isso não vale para quem usar o preset direto. Remover o contrato no app só apaga o link; o arquivo continua no Cloudinary e pode ser excluído por lá, na Media Library.

## Para quem mexe no código

- `npm test` roda os testes automáticos (precisa de Node 18 ou mais novo). Eles cobrem as contas, as retiradas, as caixas e o aluguel, o comprovante (inclusive o PDF e a conferência de CPF e CNPJ), a migração, o backup, o Excel e a lista de arquivos para uso sem internet.
- **Depois de mudar qualquer arquivo do app, rode `npm run versao`** e publique. Isso atualiza `js/versao.js`, que faz os aparelhos perceberem a versão nova e guardarem os arquivos certos para uso sem internet. Se você esquecer, `npm test` avisa. Para mudar o número da versão: `npm run versao 2.3.0` (troca também no `package.json`).
- Para testar no computador: `npx serve .` (ou `python3 -m http.server 8080`) e abra `http://localhost:8080`.
- Ajustes simples ficam em `js/config.js`: estoque mínimo padrão, dias da lixeira, dias para o aviso de backup, botão "Criar conta" e dados do Cloudinary.
- Pastas: `js/` (lógica), `js/telas/` (uma tela por arquivo), `css/estilo.css`, `vendor/` (Firebase, Excel e o gerador de PDF guardados no próprio app, sem depender de CDN), `testes/` e `tools/`.

## O que fica de fora ou merece atenção

- **Não testei com o seu Firebase de verdade.** Os testes rodaram contra um Firebase simulado. Faça a primeira migração com calma, em um aparelho, com o backup do passo 1 guardado.
- **Vendas antigas:** as feitas depois das 21h no app antigo podem estar com um dia a mais (o app antigo usava o horário universal, 3 horas à frente de Brasília). Se isso importar, abra a venda → Editar venda → Data da venda.
- **Excel:** vendas canceladas e itens da lixeira não entram na planilha.
- **Caixas:** o aluguel por dia é um só para todos os clientes (um valor para cada tamanho de caixa) e conta dias corridos, inclusive fins de semana. Mudar o valor nos Ajustes vale para as caixas que saírem dali em diante; as que já saíram continuam com o valor do dia em que saíram. Se algum cliente paga um valor diferente, dá para acrescentar depois um preço próprio por cliente.
- **Comprovante:** não é nota fiscal e não substitui a nota. Ficaram de fora, por enquanto, um campo para guardar o número (ou o PDF) da nota oficial de cada venda e um resumo por cliente com todas as compras; dá para acrescentar depois.
- **Imprimir pelo celular:** depende do aparelho. Se a impressão não abrir pelo app instalado, toque em Enviar PDF e imprima o arquivo.
- **Venda cancelada** não tem comprovante.
- **Datas:** o campo de data usa o formato do aparelho (dia/mês/ano no Brasil).
- **Instalado na tela inicial:** o endereço de abertura do app não mudou, então quem já instalou não precisa instalar de novo. O nome e o ícone novos podem demorar a aparecer.
