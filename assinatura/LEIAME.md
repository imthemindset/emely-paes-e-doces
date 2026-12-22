# Assinatura de pães (marca Dourá · pães e doces): página de venda

Endereço: https://imthemindset.github.io/emely-paes-e-doces/assinatura/

- Página de venda com os 3 planos (1, 2 ou 4 pães por semana), como funciona, pães e dúvidas.
- Checkout em 3 etapas: (1) nome, e-mail, celular, CPF ou CNPJ (com CNPJ abre o CPF do responsável);
  (2) cidade Sinop fixa, CEP (preenche rua e bairro sozinho pelo ViaCEP), bairro, endereço, 1x, 2x ou 4x por semana e o pão;
  (3) total com a taxa de entrega, cartão de crédito (Pix tirado a pedido do Neto), aceite dos termos e Finalizar.
- Depois de finalizar: código do pedido e botão do WhatsApp com "Olá, conclui minha compra de pão recorrente".
- Trocar meu pão (`#troca`): o assinante digita o CPF/CNPJ e o e-mail da compra; a página procura a assinatura (pelo código embaralhado dos dois juntos, em `emely/assinaturas/assinantes`), mostra o nome e só então libera a troca. Ninguém consegue achar um cliente só pelo CPF. Depois escolhe o novo pão e a data. A página só aceita datas com 10 dias de
  antecedência e 1 troca por mês por CPF/CNPJ; depois manda a confirmação pelo WhatsApp.

## O que mudar em `config.json`

| Campo | O que é |
|---|---|
| `emPreparacao` | `true` mostra a faixa vermelha "página em preparação". Trocar para `false` quando os valores forem reais. |
| `testeSemValidacao` | `true` deixa avançar no checkout sem preencher ou conferir os dados (só para testes). **Trocar para `false` antes de vender.** |
| `whatsappSuporte` | Número do suporte com 55 + DDD, só números (ex.: `5566999998888`). **Está de exemplo.** |
| `planos` | Nome, vezes por semana e `desconto` (% da assinatura daquele plano: 1 pão 5%, 2 pães 10%, 4 pães 12%) e `selo` opcional (ex.: "Mais escolhido") (os dias de entrega são combinados depois do pagamento). O preço do mês sai dos pães: preço de cada pão × pães na semana × `semanasNoMes`. |
| `descontoAssinatura` | Desconto da assinatura em % sobre o total (pães + entrega). No pagamento aparece o valor cheio riscado e embaixo o valor da assinatura. Hoje 10%. |
| `paes[].preco` | Preço de venda de cada pão, o mesmo da Precificação do app da Emely. |
| `paes` | Pães que o cliente pode escolher. |
| `paes[].foto` | Foto do pão, que aparece quando o cliente seleciona aquele pão. Coloque a foto na pasta `assinatura/fotos/` (ex.: `fotos/pao-caseiro.jpg`, de preferência deitada e com até 300 KB) e escreva o caminho aqui. Vazio mostra "Foto em breve". |
| `diasDisponiveis` | Dias que o cliente pode escolher depois do pagamento (escolhe 1, 2 ou 4, conforme o plano). |
| `entregaAtiva` | `false` deixa a Entrega bloqueada (aparece como "Em breve") e a Retirada como única opção. `true` religa a entrega com as taxas abaixo. |
| `taxaEntrega` | Taxa **por entrega** de cada bairro; `padrao` vale para bairro fora da lista. Entrega do mês = taxa × vezes por semana × `semanasNoMes`. Hoje: Jardim Maringá e 3 bairros vizinhos a R$ 5, o resto a R$ 9. |
| `retirada` | Retirada sem taxa. No checkout aparece só `rua` e `bairro`; `enderecoCompleto` (com número) aparece depois do pagamento no cartão. Atenção: o que está no config.json pode ser lido por quem abrir o arquivo; para esconder de verdade, deixe vazio e mande o número pelo WhatsApp. |
| `termos` | Texto dos termos (um parágrafo por linha). **Rascunho.** |
| `pagamento.modo` | `manual` (pedido registrado, cobrança combinada no WhatsApp) ou `asaas` (cobrança automática). |
| `pagamento.endpoint` | Endereço do servidor de pagamento (veja abaixo). |
| `registrarNoFirebase` | `true` grava pedidos e trocas no Firebase. Só ligar depois de publicar as regras abaixo. |

## Guardar pedidos e trocas no Firebase

Os pedidos ficam em `emely/assinaturas/pedidos/<código>` e as trocas em `emely/assinaturas/trocas/<cpf>-<ano>-<mês>`.
No console do Firebase (projeto `financial-planner-e90e2`), Firestore Database > Regras, adicione dentro de
`match /databases/{database}/documents { ... }`, junto do bloco da Emely que já existe:

```
match /emely/assinaturas/pedidos/{id} {
  allow create: if id.matches('EM-[A-Z0-9]{4,10}')
    && request.resource.data.criadoEm == request.time
    && request.resource.data.status == 'novo'
    && request.resource.data.size() <= 40;
}
match /emely/assinaturas/assinantes/{id} {
  allow get: if id.matches('[a-f0-9]{64}');
  allow create: if id.matches('[a-f0-9]{64}')
    && request.resource.data.keys().hasOnly(['nome', 'paes', 'criadoEm'])
    && request.resource.data.criadoEm == request.time;
}
match /emely/assinaturas/dias/{id} {
  allow create: if request.resource.data.criadoEm == request.time
    && request.resource.data.codigo is string && request.resource.data.dias is list
    && request.resource.data.size() <= 5;
}
match /emely/assinaturas/contatos/{id} {
  allow create: if id.matches('[a-z0-9]{10}-[0-9]{1,2}')
    && request.resource.data.keys().hasOnly(['nome', 'email', 'celular', 'doc', 'tipoDoc', 'cpfResponsavel', 'plano', 'planoNome', 'criadoEm'])
    && request.resource.data.criadoEm == request.time
    && request.resource.data.nome is string && request.resource.data.nome.size() <= 80
    && request.resource.data.email is string && request.resource.data.email.size() <= 120
    && request.resource.data.celular is string && request.resource.data.celular.size() <= 13;
}
match /emely/assinaturas/trocas/{id} {
  allow create: if request.resource.data.criadoEm == request.time
    && request.resource.data.doc.matches('[0-9]{11}|[0-9]{14}')
    && request.resource.data.mes == string(request.time.year()) + '-' + string(request.time.month())
    && id == request.resource.data.doc + '-' + request.resource.data.mes;
}
```

Qualquer pessoa pode **criar** um pedido, mas ninguém de fora consegue ler nem mudar; só o Neto e a Emely leem
(pelo bloco `/emely/{document=**}` que já existe). Como a troca usa o CPF + mês como nome, uma segunda troca no
mesmo mês é recusada pelo próprio Firebase. Depois de publicar as regras, troque `registrarNoFirebase` para `true`.

## Ligar o pagamento automático (Asaas)

Cartão recorrente e Pix precisam de uma conta num gateway. O caminho preparado é o **Asaas** (conta PJ/MEI, aceita
assinatura no cartão e no Pix):

1. Criar a conta no Asaas e, no cadastro, informar o site `imthemindset.github.io` (o Asaas só volta para sites cadastrados).
2. Em Integrações, gerar a **chave de API** (primeiro dá para testar com uma conta Sandbox).
3. Criar uma conta grátis na Cloudflare > Workers > Create, colar `servidor/asaas-worker.js` e preencher as variáveis
   que estão no começo do arquivo (`ASAAS_API_KEY` como segredo).
4. No `config.json`: `pagamento.modo` = `asaas` e `pagamento.endpoint` = endereço do Worker (ex.: `https://emely-pagamento.SEU-USUARIO.workers.dev`).

Com isso: no cartão, o cliente digita o cartão na página segura do Asaas e os próximos meses são cobrados sozinhos;
no Pix, o 1º Pix abre na hora e os próximos chegam por e-mail/SMS do Asaas. O servidor recalcula o preço com o
`config.json` publicado, então o cliente não consegue mudar o valor. A chave do Asaas nunca fica no GitHub.
Cancelamento: a Emely cancela a assinatura no painel do Asaas quando o cliente pedir no WhatsApp.

## Depois do pagamento

O endereço completo da retirada fica na variável `ENDERECO_RETIRADA` do Worker (não no config.json, que é público) e só
aparece depois do cartão aprovado. O cliente escolhe os dias e toca em **Confirmar dias**: isso grava os dias, manda o
e-mail de boas-vindas e só então mostra o botão do WhatsApp.

A tela final mostra a escolha dos dias (1, 2 ou 4, conforme o plano), o endereço da retirada (se escolheu retirada) e o
botão do WhatsApp, que já leva o código do pedido e os dias escolhidos. No modo `asaas` isso aparece quando o cliente
volta do pagamento; no modo `manual`, logo depois de finalizar. Os dias também ficam em `emely/assinaturas/dias`.

## E-mail de boas-vindas e boas-vindas no WhatsApp (automático)

Fica no mesmo servidor (`servidor/asaas-worker.js`). O WhatsApp sai pela rota `/webhook` no 1º pagamento confirmado.
O e-mail de boas-vindas (dados do cliente, plano, pães, dias escolhidos, endereço da retirada, forma de pagamento,
valor, próxima cobrança e o link dos termos, que abre em `#termos`) sai pela rota `/boas-vindas`, que a página chama quando o cliente termina de
escolher os dias. O servidor confere no Asaas o código do pedido + e-mail e o pagamento confirmado, grava os dias
na descrição da assinatura (" | Dias: ...") e só manda uma vez.
Precisa de:

1. **Asaas**: em Integrações > Webhooks, cadastrar `https://<servidor>/webhook` com os eventos de cobrança e um token
   (o mesmo de `WEBHOOK_TOKEN`).
2. **E-mail (Resend, grátis até 3.000 e-mails/mês)**: criar conta em resend.com, verificar um domínio próprio
   (ex.: doura.com.br) e gerar a chave (`RESEND_API_KEY`, `EMAIL_FROM`). Sem domínio próprio o e-mail não sai para clientes.
3. **WhatsApp (API oficial da Meta)**: conta no Meta Business, um número que NÃO esteja em uso no app do WhatsApp,
   e um modelo de mensagem aprovado, ex. `boas_vindas_assinatura`:
   "Olá, {{1}}! Parabéns pela escolha da assinatura de pães Dourá. Seja bem-vindo(a)!".
   Guardar `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` e `WHATSAPP_TEMPLATE`. A Meta cobra por conversa iniciada pela empresa.

Enquanto isso não existir, a Emely manda os termos e as boas-vindas à mão quando o cliente chamar no WhatsApp.

## Dados do cartão na página

Na etapa de pagamento o cliente digita o cartão na própria página. Com `pagamento.modo` = `asaas`, os dados vão
direto para o servidor (`servidor/asaas-worker.js`), que cria a assinatura no cartão no Asaas e cobra o 1º mês na
hora; os próximos são cobrados sozinhos. O cartão **não** é salvo no Firebase, no navegador nem no pedido.
No modo `manual` os campos do cartão ficam escondidos (não há como cobrar); no modo de teste aparecem só para ver
e nada é enviado. Na retirada, a página pede também o CEP e o número do titular (o Asaas exige).
