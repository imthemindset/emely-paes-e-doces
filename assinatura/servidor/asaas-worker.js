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
     SITE           https://imthemindset.github.io   (origem liberada para chamar este servidor)
     ENDERECO_RETIRADA  endereço completo da retirada; só aparece para o cliente depois do pagamento aprovado
                        (fica aqui e não no config.json, que é público)
   Boas-vindas (opcional). WhatsApp: no 1º pagamento, pelo webhook do Asaas (<este servidor>/webhook).
   E-mail (dados do cliente, pães, dias, pagamento e termos): rota /boas-vindas, chamada pela página quando o cliente escolhe os dias.
     WEBHOOK_TOKEN     (segredo) o mesmo "token de autenticação" cadastrado no webhook do Asaas
     RESEND_API_KEY    (segredo) chave do Resend (resend.com) para mandar o e-mail de boas-vindas
     EMAIL_FROM        ex.: Dourá <assinatura@seudominio.com.br>  (domínio verificado no Resend)
     WHATSAPP_TOKEN    (segredo) token da API oficial do WhatsApp (Meta > WhatsApp Business Platform)
     WHATSAPP_PHONE_ID id do número do WhatsApp na Meta
     WHATSAPP_TEMPLATE nome do modelo de mensagem aprovado na Meta (padrão: boas_vindas_assinatura), com 1 variável: o nome */

export default {
  async fetch(req, env) {
    const cors = { 'Access-Control-Allow-Origin': env.SITE || '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
    const resp = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'POST') return resp({ erro: 'Use POST.' }, 405);
    const rotaUrl = new URL(req.url).pathname;
    if (rotaUrl === '/webhook') return webhook(req, env);
    if (rotaUrl === '/boas-vindas') return boasVindas(req, env, resp);

    try {
      const p = await req.json();
      const C = await (await fetch(env.CONFIG_URL, { cf: { cacheTtl: 60 } })).json();
      const plano = C.planos.find(x => x.id === p.plano);
      const pao = C.paes.find(x => x.id === p.pao);
      const so = v => String(v || '').replace(/\D/g, '');
      const pao2 = p.pao2 ? C.paes.find(x => x.id === p.pao2) : null;
      if (!plano || !pao || (p.pao2 && !pao2) || (pao2 && plano.vezes < 2)) return resp({ erro: 'Plano ou pão inválido.' }, 400);
      // Pix desligado a pedido do Neto (14/12); o código do Pix abaixo fica para o futuro
      if (p.pagamento !== 'cartao') return resp({ erro: 'Forma de pagamento inválida.' }, 400);
      const doc = so(p.doc);
      if (![11, 14].includes(doc.length) || !p.nome || !p.email) return resp({ erro: 'Dados do cliente incompletos.' }, 400);

      // mesmo cálculo da página
      const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
      const k = Object.keys(C.taxaEntrega.bairros).find(n => norm(n) === norm(p.bairro));
      const taxa = k ? C.taxaEntrega.bairros[k] : C.taxaEntrega.padrao;
      const entrega = p.receber === 'retirada' ? 0 : Math.round(taxa * plano.vezes * C.semanasNoMes * 100) / 100;
      const n = plano.vezes, q = pao2 ? [Math.ceil(n / 2), Math.floor(n / 2)] : [n, 0];
      const cheioPaes = Math.round((q[0] * pao.preco + q[1] * (pao2 || pao).preco) * C.semanasNoMes * 100) / 100;

      const total = Math.round((cheioPaes + entrega) * (1 - ((plano.desconto != null ? plano.desconto : C.descontoAssinatura) || 0) / 100) * 100) / 100;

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
      const descricao = `Assinatura ${plano.nome} - ${pao2 ? `${q[0]}x ${pao.nome} + ${q[1]}x ${pao2.nome}` : `${n}x ${pao.nome}`} por semana (${p.codigo})`;
      const endereco = { address: p.rua, addressNumber: p.numero, complement: p.complemento, province: p.bairro, postalCode: so(p.cep) };

      // Cartão digitado na própria página: cria cliente + assinatura no cartão (cobra o 1º mês na hora; os próximos sozinhos).
      // Os dados do cartão só passam por aqui a caminho do Asaas; nada é gravado.
      const cc = p.cartao;
      if (p.pagamento === 'cartao' && cc && cc.numero) {
        const cli = await asaas('POST', '/customers', { name: p.nome, cpfCnpj: doc, email: p.email, mobilePhone: so(p.celular), externalReference: p.codigo, ...endereco });
        const ass = await asaas('POST', '/subscriptions', {
          customer: cli.id, billingType: 'CREDIT_CARD', value: total, nextDueDate: hoje, cycle: 'MONTHLY', description: descricao, externalReference: p.codigo,
          creditCard: { holderName: cc.nome, number: so(cc.numero), expiryMonth: cc.mes, expiryYear: cc.ano, ccv: so(cc.cvv) },
          creditCardHolderInfo: { name: p.nome, email: p.email, cpfCnpj: doc, mobilePhone: so(p.celular),
            postalCode: so(p.cep || p.titularCep), addressNumber: p.numero || p.titularNumero },
          remoteIp: req.headers.get('CF-Connecting-IP') || ''
        });
        return resp({ pago: true, id: ass.id, endereco: env.ENDERECO_RETIRADA || '' });
      }
      if (p.pagamento === 'cartao') {   // sem os dados do cartão: manda para a página de pagamento do Asaas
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

/* ---------- E-mail de boas-vindas: a página chama quando o cliente termina de escolher os dias ----------
   Confere no Asaas que o pedido (código + e-mail) existe e já tem pagamento confirmado. Manda uma vez só:
   grava os dias na descrição da assinatura e não manda de novo se já estiverem lá. */
async function boasVindas(req, env, resp) {
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const brl = v => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');
  const dataBR = s => s ? s.split('-').reverse().join('/') : '';
  const asaas = async (metodo, caminho, corpo) => {
    const r = await fetch(env.ASAAS_BASE + caminho, { method: metodo, headers: { 'Content-Type': 'application/json', access_token: env.ASAAS_API_KEY, 'User-Agent': 'emely-assinatura' }, body: corpo ? JSON.stringify(corpo) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('Asaas ' + r.status);
    return j;
  };
  try {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return resp({ ok: false, motivo: 'e-mail não configurado' });
    const p = await req.json();
    const codigo = String(p.codigo || ''), email = String(p.email || '').trim().toLowerCase();
    if (!/^EM-[A-Z0-9]{6,12}$/.test(codigo) || !email) return resp({ erro: 'Pedido inválido.' }, 400);
    const C = await (await fetch(env.CONFIG_URL, { cf: { cacheTtl: 60 } })).json();
    const dias = (Array.isArray(p.dias) ? p.dias : []).filter(d => C.diasDisponiveis.includes(d));
    if (!dias.length || dias.length !== new Set(dias).size || dias.length > 7) return resp({ erro: 'Dias inválidos.' }, 400);

    const lista = await asaas('GET', `/subscriptions?externalReference=${encodeURIComponent(codigo)}&limit=1`);
    const ass = lista.data && lista.data[0];
    if (!ass) return resp({ erro: 'Pedido não encontrado.' }, 404);
    const cli = await asaas('GET', `/customers/${ass.customer}`);
    if (String(cli.email || '').trim().toLowerCase() !== email) return resp({ erro: 'Pedido não encontrado.' }, 404);
    if (/ \| Dias: /.test(ass.description || '')) return resp({ ok: true, jaEnviado: true });
    const pags = await asaas('GET', `/subscriptions/${ass.id}/payments?limit=20`);
    const pago = (pags.data || []).find(x => ['CONFIRMED', 'RECEIVED'].includes(x.status));
    if (!pago) return resp({ erro: 'Pagamento ainda não confirmado.' }, 409);

    // marca antes de mandar, para não repetir
    await asaas('POST', `/subscriptions/${ass.id}`, { description: `${ass.description} | Dias: ${dias.join(', ')}` });

    const desc = String(ass.description || '');
    const m = desc.match(/^Assinatura (.+?) - (.+?) por semana/);
    const plano = m ? m[1] : '', paes = m ? m[2] : desc.replace(/ \(EM-.*$/, '');
    const cc = pago.creditCard || {};
    const formaPag = ass.billingType === 'CREDIT_CARD'
      ? `Cartão de crédito${cc.creditCardBrand ? ' ' + cc.creditCardBrand.charAt(0) + cc.creditCardBrand.slice(1).toLowerCase() : ''}${cc.creditCardNumber ? ' final ' + cc.creditCardNumber : ''}, cobrança automática todo mês`
      : (ass.billingType === 'PIX' ? 'Pix, cobrança enviada todo mês' : ass.billingType);
    const retirada = p.receber !== 'entrega';
    const endRet = env.ENDERECO_RETIRADA || C.retirada.enderecoCompleto || `${C.retirada.rua}, ${C.retirada.bairro}, ${C.cidade} (o número vai pelo WhatsApp)`;
    const nome = String(cli.name || '').split(' ')[0] || 'cliente';
    const zap = `https://wa.me/${C.whatsappSuporte}`;
    const termosUrl = (env.SITE || 'https://imthemindset.github.io') + '/emely-paes-e-doces/assinatura/#termos';
    const linha = (k, v) => `<tr><td style="padding:6px 12px 6px 0;color:#7a6a58;vertical-align:top">${esc(k)}</td><td style="padding:6px 0"><b>${esc(v)}</b></td></tr>`;
    const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#2b2118;line-height:1.5">
<h2 style="margin:0 0 4px">Bem-vindo(a) à assinatura Dourá!</h2>
<p>Olá, ${esc(nome)}! Parabéns pela escolha. Sua assinatura de pães está confirmada. Seguem os dados:</p>
<h3 style="margin:20px 0 6px">Seus dados</h3><table>${linha('Nome', cli.name || '')}${linha('E-mail', cli.email || '')}${linha('Celular', cli.mobilePhone || cli.phone || '')}${linha('CPF/CNPJ', cli.cpfCnpj || '')}</table>
<h3 style="margin:20px 0 6px">Sua assinatura</h3><table>${linha('Pedido', codigo)}${plano ? linha('Plano', plano) : ''}${linha('Pães por semana', paes)}${linha(retirada ? 'Dias de retirada' : 'Dias de entrega', dias.join(', '))}${retirada ? linha('Retirada', `${endRet}, das 12h às 19h`) : ''}</table>
<h3 style="margin:20px 0 6px">Pagamento</h3><table>${linha('Forma de pagamento', formaPag)}${linha('Valor mensal', brl(ass.value))}${linha('Próxima cobrança', dataBR(ass.nextDueDate))}</table>
<p style="margin-top:20px">Dúvidas, troca de pão ou mudança de dia: é só chamar no <a href="${esc(zap)}">WhatsApp</a>.</p>
<p>Os termos da sua assinatura estão aqui: <a href="${esc(termosUrl)}">ver os termos da assinatura</a>.</p>
</div>`;
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [cli.email], subject: 'Bem-vindo(a) à assinatura de pães Dourá', html })
    });
    return resp({ ok: r.ok });
  } catch (e) {
    console.error(e);
    return resp({ erro: 'Não foi possível enviar agora.' }, 502);
  }
}

/* ---------- Webhook do Asaas: no 1º pagamento confirmado manda as boas-vindas no WhatsApp
   (o e-mail de boas-vindas sai pela rota /boas-vindas, quando o cliente escolhe os dias) ---------- */
async function webhook(req, env) {
  const ok = new Response('ok');
  if (!env.WEBHOOK_TOKEN || req.headers.get('asaas-access-token') !== env.WEBHOOK_TOKEN) return new Response('negado', { status: 401 });
  const ev = await req.json().catch(() => ({}));
  if (!['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED'].includes(ev.event) || !ev.payment || !ev.payment.subscription) return ok;
  const asaas = async caminho => (await fetch(env.ASAAS_BASE + caminho, { headers: { access_token: env.ASAAS_API_KEY, 'User-Agent': 'emely-assinatura' } })).json();
  try {
    // só no primeiro pagamento da assinatura
    const pags = await asaas(`/subscriptions/${ev.payment.subscription}/payments?limit=20`);
    const pagos = (pags.data || []).filter(x => ['CONFIRMED', 'RECEIVED'].includes(x.status));
    if (pagos.length !== 1 || pagos[0].id !== ev.payment.id) return ok;
    const cli = await asaas(`/customers/${ev.payment.customer}`);
    const nome = String(cli.name || '').split(' ')[0] || 'cliente';
    const tarefas = [];
    const fone = String(cli.mobilePhone || cli.phone || '').replace(/\D/g, '');
    if (env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID && fone) {
      tarefas.push(fetch(`https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_ID}/messages`, {
        method: 'POST', headers: { Authorization: 'Bearer ' + env.WHATSAPP_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp', to: fone.length <= 11 ? '55' + fone : fone, type: 'template',
          template: { name: env.WHATSAPP_TEMPLATE || 'boas_vindas_assinatura', language: { code: 'pt_BR' }, components: [{ type: 'body', parameters: [{ type: 'text', text: nome }] }] }
        })
      }));
    }
    await Promise.all(tarefas);
  } catch (e) { console.error(e); }
  return ok;
}
