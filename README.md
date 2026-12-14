# Emely Pães e Doces

App da Emely para produção, receitas, ingredientes e estoque, precificação, vendas, despesas e metas.
Abre no navegador do celular ou do computador. Não precisa de conta nem de instalar nada.

## Onde ficam os dados

Igual ao Plann-C: cada pessoa entra com e-mail e senha, e os dados ficam no Firebase
(mesmo projeto do Plann-C, numa área separada: `emely/negocio/...`).
A Emely e o Neto veem os mesmos dados, em qualquer celular ou computador.

O app não tem cadastro: as contas são criadas no console do Firebase (Authentication > Users > Add user), e só entra quem estiver liberado nas regras do Firestore (veja abaixo).
O botão **Baixar cópia** (no fim da página) gera um arquivo com tudo, para guardar como segurança.

Dica: no celular, abra o site e use "Adicionar à tela inicial" para ele virar um ícone como um app.

## Liberar quem pode ver os dados (uma vez só)

No console do Firebase, projeto `financial-planner-e90e2`, em Firestore Database > Regras,
adicione este bloco dentro de `match /databases/{database}/documents { ... }`, com os e-mails certos:

```
match /emely/{document=**} {
  allow read, write: if request.auth != null
    && request.auth.token.email in ['EMAIL_DO_NETO', 'EMAIL_DA_EMELY'];
}
```

## Assinatura de pães

Página de venda pública em `assinatura/` (https://imthemindset.github.io/emely-paes-e-doces/assinatura/). Veja `assinatura/LEIAME.md`.

## Arquivos

- `index.html`: Produção, Receitas, Ingredientes e a cópia de segurança.
- `precificacao.js`: preço sugerido de cada receita e os ajustes de preço (na engrenagem ⚙️ Configurações).
- `financeiro.js`: abas Vendas, Saídas (gastos, perdas e doações), Resultados e metas (com investimento inicial e retorno).
- `armazenamento.js`: login e dados no Firebase (substitui o banco do Claude); se a nuvem não carregar, usa o navegador.
- `manifest.webmanifest` e `icons/`: para instalar na tela inicial.
- `dados-iniciais.js`: ingredientes e receitas de partida, usados só na primeira vez que o banco está vazio.

O site é publicado pelo GitHub Pages a partir da branch `main`.
