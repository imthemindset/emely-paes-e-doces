/* Servidor de pagamento da assinatura (Cloudflare Worker, plano grátis).
   Recebe o pedido da página, recalcula o preço com o config.json publicado (o cliente não consegue mudar o valor)
   e cria a cobrança recorrente no Asaas:
     - Cartão de crédito: Checkout do Asaas com recorrência mensal (o cliente digita o cartão na página do Asaas,
       e os próximos meses são cobrados sozinhos no mesmo cartão).
     - Pix: assinatura mensal no Asaas; devolve o link do Pix do 1º mês; os próximos chegam por e-mail/SMS do Asaas.
   Variáveis (Cloudflare > Worker > Settings > Variables):
     ASAAS_API_KEY  (segredo)  chave da API do Asaas ($aact_...)
     ASAAS_BASE     https://api.asaas.com/v3  (produção)  ou  https://api-sandbox.asaas.com/v3  (testes)
     CONFIG_URL     https://imthemindset.github.io/emely-paes-e-doces/assinatura/config.json
     SITE           https://imthemindset.github.io   (origem liberada para chamar este servidor) */

export default {
  async fetch(req, env) {
    const cors = { 'Access-Control-Allow-Origin': env.SITE || '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
    const resp = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'POST') return resp({ erro: 'Use POST.' }, 405);

    try {
      const p = await req.json();
      const C = await (await fetch(env.CONFIG_URL, { cf: { cacheTtl: 60 } })).json();
      const plano = C.planos.find(x => x.id === p.plano);
      const pao = C.paes.find(x => x.id === p.pao);
      const so = v => String(v || '').replace(/\D/g, '');
      const pao2 = p.pao2 ? C.paes.find(x => x.id === p.pao2) : null;
      if (!plano || !pao || (p.pao2 && !pao2)) return resp({ erro: 'Plano ou pão inválido.' }, 400);
      if (p.pagamento !== 'cartao')   // Pix desligado a pedido do Neto (14/12); o código do Pix abaixo fica para o futuro return resp({ erro: 'Forma de pagamento inválida.' }, 400);
      const doc = so(p.doc);
      if (![11, 14].includes(doc.length) || !p.nome || !p.email) return resp({ erro: 'Dados do cliente incompletos.' }, 400);

      // mesmo cálculo da página
      const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
      const k = Object.keys(C.taxaEntrega.bairros).find(n => norm(n) === norm(p.bairro));
      const taxa = k ? C.taxaEntrega.bairros[k] : C.taxaEntrega.padrao;
      const entrega = p.receber === 'retirada' ? 0 : Math.round(taxa * plano.vezes * C.semanasNoMes * 100) / 100;
      const n = plano.vezes, q = pao2 ? [Math.ceil(n / 2), Math.floor(n / 2)] : [n, 0];
      const cheioPaes = Math.round((q[0] * pao.preco + q[1] * (pao2 || pao).preco) * C.semanasNoMes * 100) / 100;

      const total = Math.round((cheioPaes + entrega) * (1 - (C.descontoAssinatura || 0) / 100) * 100) / 100;

      const asaas = async (metodo, caminho, corpo) => {
        const r = await fetch(env.ASAAS_BASE + caminho, {
          method: metodo,
          headers: { 'Content-Type': 'application/json', 'access_token': env.ASAAS_API_KEY, 'User-Agent': 'emely-assinatura' },
          body: corpo ? JSON.stringify(corpo) : undefined
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error((j.errors && j.errors.map(e => e.description).join(' ')) || 'Erro no Asaas (' + r.status + ').');
        return j;
      };
      const hoje = new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10); // horário de Cuiabá
      const descricao = `Assinatura ${plano.nome} - ${pao.nome}${pao2 ? ' + ' + pao2.nome : ''} (${p.codigo})`;
      const endereco = { address: p.rua, addressNumber: p.numero, complement: p.complemento, province: p.bairro, postalCode: so(p.cep) };

      if (p.pagamento === 'cartao') {
        const volta = (env.SITE || '') + '/emely-paes-e-doces/assinatura/';
        const ck = await asaas('POST', '/checkouts', {
          billingTypes: ['CREDIT_CARD'],
          chargeTypes: ['RECURRENT'],
          minutesToExpire: 1440,
          externalReference: p.codigo,
          callback: { successUrl: volta + '#pago', cancelUrl: volta, expiredUrl: volta },
          items: [{ name: `Assinatura ${plano.nome}`, description: descricao, quantity: 1, value: total }],
          customerData: { name: p.nome, cpfCnpj: doc, email: p.email, phone: so(p.celular), ...endereco },
          subscription: { cycle: 'MONTHLY', nextDueDate: hoje }
        });
        return resp({ url: ck.link, id: ck.id });
      }

      // Pix: cliente + assinatura mensal + link do 1º Pix
      const cli = await asaas('POST', '/customers', { name: p.nome, cpfCnpj: doc, email: p.email, mobilePhone: so(p.celular), externalReference: p.codigo, ...endereco });
      const ass = await asaas('POST', '/subscriptions', { customer: cli.id, billingType: 'PIX', value: total, nextDueDate: hoje, cycle: 'MONTHLY', description: descricao, externalReference: p.codigo });
      const cobr = await asaas('GET', `/subscriptions/${ass.id}/payments`);
      const primeira = cobr.data && cobr.data[0];
      return resp({ url: primeira ? primeira.invoiceUrl : '', id: ass.id });
    } catch (e) {
      return resp({ erro: e.message || 'Erro ao gerar o pagamento.' }, 502);
    }
  }
};
