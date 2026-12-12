/* Preço dos produtos (método da planilha: ingredientes + % incalculáveis, × multiplicador, ÷ rendimento, + embalagem).
   - Cada receita pode ter "preço que cobra hoje", em store "precificacao.produtos" ({idReceita:{preco}}).
   - Ajustes (incalc %, mult) em store "precificacao.parametros" (fixos sempre vazio), mostrados nas Configurações (#pz-params).
   - Expõe window.EMELY_PRECO para o editor de receitas, e setProdutos para Vendas/Resultados. */
(function () {
  const E = window.EMELY || window.EmelyApp;
  if (!E) return;
  const { esc, brl, nf, num } = E.util;
  const info = t => (window.EMELY_INFO ? window.EMELY_INFO(t) : '');
  const vin = v => String(Math.round(num(v) * 100) / 100).replace('.', ','); /* sem separador de milhar */

  /* Método da planilha original: ingredientes + X% de gastos incalculáveis (gás, luz...), vezes 3 (lucro e mão de obra),
     dividido pelo rendimento, mais a embalagem. Sem contas fixas e sem tempo de trabalho. */
  const PADRAO = { incalc: 25, mult: 3, taxas: 4, metodo: 'planilha', fixos: [] };
  let P = structuredClone(PADRAO), PR = {}, el = null, PE = {}; /* PE: embalagens mudadas e ainda não salvas */

  /* taxa de venda: média das taxas por forma de pagamento (Configurações), pesada pelas vendas já registradas */
  const taxaInfo = () => { try { const f = window.EmelyFinanceiro; if (f && f.taxaMedia) return f.taxaMedia(); } catch (e) {} return { pct: num(P.taxas), base: 'padrão' }; };
  const taxas = () => taxaInfo().pct;

  /* r = receita (pode ser a que está sendo editada, ainda não salva); pr = {preco} */
  function calcula(r, pr) {
    pr = pr || {};
    const rend = num(r.rend);
    if (!(rend > 0)) return null;
    const custoIng = E.custoDe ? E.custoDe(r) : 0;          /* ingredientes da receita inteira */
    const ing = custoIng / rend;
    const inc = ing * num(P.incalc) / 100;
    const emb = num(r.emb);
    const custo = ing + inc + emb;                           /* custo de 1 unidade */
    const sugerido = (ing + inc) * num(P.mult) + emb;
    const atual = pr.preco != null && pr.preco !== '' ? num(pr.preco) : null;
    return { rend, custoIng, ing, inc, emb, custo, direto: custo, sugerido, atual, div: 1 };
  }

  /* explicação do preço de 1 unidade, vendida por "preco" (padrão: sugerido), com taxa de cartão "tx" em % */
  function detalhe(c, preco, tx, txNome, soCusto) {
    if (!c) return '';
    const N = nf(num(P.mult), 1).replace(/,0$/, '');
    if (soCusto) return 'Como é feito o cálculo (1 unidade):\n' +
      '• Ingredientes: ' + brl(c.ing) + ' (receita inteira ' + brl(c.custoIng) + ' ÷ ' + nf(c.rend) + ' un)\n' +
      '• Gastos incalculáveis (' + nf(num(P.incalc)) + '%: gás, luz etc.): ' + brl(c.inc) + '\n' +
      '• Embalagem: ' + brl(c.emb) + '\n' +
      '= Custo: ' + brl(c.custo) + '\n\n' +
      'Preço sugerido: (ingredientes + incalculáveis) × ' + N + ' + embalagem = ' + brl(c.sugerido) + '\n\n' +
      'O lucro aparece no ⓘ de cada venda na lista de vendas de Resultados e metas, porque depende da forma de pagamento.';
    const pv = Number.isFinite(preco) && preco > 0 ? preco : c.sugerido;
    const t = Number.isFinite(tx) ? tx : taxas();
    const op = pv - c.custo, taxa = pv * t / 100, liq = op - taxa;
    return 'Como é feito o cálculo (1 unidade):\n' +
      '• Ingredientes: ' + brl(c.ing) + ' (receita inteira ' + brl(c.custoIng) + ' ÷ ' + nf(c.rend) + ' un)\n' +
      '• Gastos incalculáveis (' + nf(num(P.incalc)) + '%: gás, luz etc.): ' + brl(c.inc) + '\n' +
      '• Embalagem: ' + brl(c.emb) + '\n' +
      '= Custo: ' + brl(c.custo) + '\n\n' +
      'Preço sugerido: (ingredientes + incalculáveis) × ' + nf(num(P.mult), 1).replace(/,0$/, '') + ' + embalagem = ' + brl(c.sugerido) + '\n' +
      (Math.abs(pv - c.sugerido) >= 0.005 ? 'Vendendo por: ' + brl(pv) + '\n' : '') + '\n' +
      '• Lucro operacional (seu trabalho e lucro, antes de impostos): ' + brl(op) + '\n' +
      '• Taxa de cartão/app (' + nf(t, 1) + '%' + (txNome ? ', ' + txNome : '') + '): ' + brl(taxa) + '\n' +
      '• Impostos: R$ 0,00 (MEI paga o DAS fixo por mês)\n' +
      '= Lucro líquido: ' + brl(liq) + (pv > 0 ? ' (' + nf(liq / pv * 100, 0) + '% do preço)' : '') + '\n\n' +
      'Os gastos incalculáveis e o "× ' + nf(num(P.mult), 1).replace(/,0$/, '') + '" ficam na engrenagem ⚙️.';
  }

  /* bloco de preço mostrado no fim do editor de receita */
  function bloco(r, pr) {
    const c = calcula(r, pr);
    if (!c) return '<p class="note">Coloque quanto a receita rende para ver o custo e o preço sugerido.</p>';
    return `<div class="kpis" style="margin-top:14px">
      <span>Custo da receita <b>${brl(c.custo * c.rend)}</b></span>
      <span>Custo/un <b>${brl(c.custo)}</b></span>
      <span>Preço sugerido/un <b style="color:var(--goi)">${brl(c.sugerido)}</b>${info(detalhe(c, c.atual))}</span>
    </div>
    ${subiu(c) ? `<p class="banner" style="margin-top:8px">Os ingredientes subiram (o sugerido usa o preço da última compra). O sugerido está ${nf((c.sugerido / c.atual - 1) * 100)}% acima do que você cobra hoje.</p>` : ''}
    ${c.atual != null ? `<p class="${c.atual < c.custo ? 'banner' : 'note'}" style="margin-top:8px">Cobrando ${brl(c.atual)}, ${c.atual < c.custo ? 'você <b>perde</b> <b>' + brl(c.custo - c.atual) + '</b>' : 'o lucro operacional é <b>' + brl(c.atual - c.custo) + '</b>'} por unidade.</p>` : ''}`;
  }

  const subiu = () => false; /* Neto pediu (12/12) para tirar o aviso de ingredientes que subiram */
  function resumoCard(id, r) {
    const c = calcula(r, PR[id]);
    if (!c) return '';
    return `Custo ${brl(c.custo)}/un · Sugerido <b>${brl(c.sugerido)}</b>/un${c.atual != null ? ` · cobra ${brl(c.atual)}` : ''}${subiu(c) ? '<br><b style="color:var(--goi)">⚠ Os ingredientes subiram: o sugerido passou ' + nf((c.sugerido / c.atual - 1) * 100) + '% do que você cobra.</b>' : ''}`;
  }

  /* ---------- bloco "Preço dos produtos" nas Configurações ---------- */
  function renderParams() {
    el = document.getElementById('pz-params');
    if (!el) return;
    if (el.contains(document.activeElement)) return;
    const f = (k, l) => `<div><label for="pz-${k}">${l}</label><input id="pz-${k}" data-k="${k}" class="pz-par" inputmode="decimal" value="${esc(vin(P[k]))}"></div>`;
    el.innerHTML = `<p class="note" style="margin-top:0">Preço sugerido = (ingredientes + gastos incalculáveis) × multiplicador ÷ rendimento + embalagem. É o método da planilha.${info('Gastos incalculáveis cobrem gás, luz, água e o que não dá para medir por receita. O multiplicador paga o seu trabalho e o lucro.\n\nPor isso não existem contas fixas separadas: elas já estão dentro desses números.')}</p>
      <div class="f2" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:12px">
        ${f('incalc', 'Gastos incalculáveis (%)')}
        ${f('mult', 'Multiplicador (lucro e mão de obra)')}
      </div>
      <h3 style="margin-top:18px">Embalagem de cada produto (R$ por unidade)${info('Custo da embalagem de 1 unidade (saquinho, caixa, etiqueta). Entra no custo e no preço sugerido de Receitas e Vendas assim que você salvar.')}</h3>
      <div id="pz-emb">${Object.entries(E.receitas()).sort((a, b) => a[1].nome.localeCompare(b[1].nome)).map(([id, r]) => `<div class="it" style="grid-template-columns:minmax(0,1fr) 110px"><span style="align-self:center">${esc(r.nome)}</span><input class="pz-emb" data-id="${esc(id)}" inputmode="decimal" value="${esc(vin(PE[id] != null ? PE[id] : r.emb))}" aria-label="Embalagem de ${esc(r.nome)}"></div>`).join('') || '<p class="note">Nenhuma receita ainda.</p>'}</div>`;
  }
  const atualizaResumo = () => {};

  let tP, tR;
  /* Configurações só gravam ao tocar em Salvar: as mudanças ficam em P (para ver o efeito) e PS guarda o último salvo */
  let PS = structuredClone(P);
  const salvaP = () => document.dispatchEvent(new CustomEvent('emely-config-mudou'));
  async function salvarAjustes() {
    await E.store.set('precificacao.parametros', P); PS = structuredClone(P);
    const pe = PE; PE = {};
    for (const [id, v] of Object.entries(pe)) if (E.setEmb) await E.setEmb(id, v);
    renderParams();
    if (window.EmelyFinanceiro && window.EmelyFinanceiro.recarregar) window.EmelyFinanceiro.recarregar();
  }
  function descartarAjustes() { P = structuredClone(PS); PE = {}; const box = document.getElementById('pz-params'); if (box) box.innerHTML = ''; renderParams(); avisar(); }
  const salvaR = () => { clearTimeout(tR); tR = setTimeout(() => E.store.set('precificacao.produtos', PR).catch(() => E.util.msg('Não foi possível salvar agora.')), 300); };
  const avisar = () => { if (E.refresh) E.refresh(); };

  function ligar() {
    const box = document.getElementById('pz-params');
    if (!box || box.dataset.ok) return;
    box.dataset.ok = '1';
    box.addEventListener('change', e => {
      const t = e.target;
      if (t.matches('.pz-par')) { P[t.dataset.k] = num(t.value); salvaP(); avisar(); }
      else if (t.matches('.pz-emb')) { PE[t.dataset.id] = num(t.value); salvaP(); }
    });
    box.addEventListener('focusout', () => setTimeout(() => { if (!box.contains(document.activeElement)) renderParams(); }));
  }

  window.EMELY_PRECO = {
    calcula, bloco, detalhe, resumoCard, salvarAjustes, descartarAjustes,
    custoUnitDe: (ingTotal, unidades, r) => unidades > 0 ? ingTotal / unidades * (1 + num(P.incalc) / 100) + num(r && r.emb) : 0,
    get: id => Object.assign({}, PR[id] || {}),
    async set(id, pr) {
      const v = { preco: pr && pr.preco != null && pr.preco !== '' ? num(pr.preco) : null };
      if (v.preco == null) delete PR[id]; else PR[id] = v;
      salvaR();
    }
  };

  if (E.setProdutos) E.setProdutos(() => Object.entries(E.receitas()).map(([id, r]) => {
    const c = calcula(r, PR[id]);
    return {
      id, nome: r.nome, custoUnit: c ? c.custo : 0, custoDireto: c ? c.custo : 0,
      preco: c ? (c.atual != null ? c.atual : Math.round(c.sugerido * 100) / 100) : null,
      precoSugerido: c ? c.sugerido : null,
      partes: c ? { ing: c.ing, inc: c.inc, emb: c.emb } : null,
      detalhe: c ? (preco, tx, nome, soCusto) => detalhe(c, preco, tx, nome, soCusto) : null
    };
  }));

  ligar(); renderParams();
  window.addEventListener('hashchange', () => { if (location.hash === '#config') renderParams(); });
  if (E.onChange) E.onChange(() => { if (location.hash === '#config') renderParams(); });
  (async () => {
    try {
      const [p, pr] = await Promise.all([E.store.get('precificacao.parametros'), E.store.get('precificacao.produtos')]);
      if (p && typeof p === 'object' && p.metodo === 'planilha') P = Object.assign(structuredClone(PADRAO), p);
      else { P = Object.assign(structuredClone(PADRAO), { taxas: p && p.taxas != null ? p.taxas : PADRAO.taxas }); await E.store.set('precificacao.parametros', P); } /* método da planilha: sem contas fixas (Saídas e Resultados leem daqui) */
      PS = structuredClone(P);
      if (pr && typeof pr === 'object') PR = pr;
      const box = document.getElementById('pz-params'); if (box) box.innerHTML = '';
      renderParams(); avisar();
      if (window.EmelyFinanceiro && window.EmelyFinanceiro.recarregar) window.EmelyFinanceiro.recarregar();
    } catch (e) { console.error(e); }
  })();
})();
