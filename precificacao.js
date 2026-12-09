/* Preço dos produtos (antes era a aba Precificação; agora fica dentro de Receitas).
   - Cada receita tem: tempo de trabalho (min) e "preço hoje", guardados em store "precificacao.produtos" ({idReceita:{min,preco}}).
   - Ajustes gerais (sua hora, contas fixas, margem, taxas, perdas) em store "precificacao.parametros",
     mostrados no bloco recolhível "Ajustes do preço" da aba Receitas (#pz-params).
   - Expõe window.EMELY_PRECO para o editor de receitas, e setProdutos para Vendas/Resultados. */
(function () {
  const E = window.EMELY || window.EmelyApp;
  if (!E) return;
  const { esc, brl, nf, num } = E.util;
  const info = t => (window.EMELY_INFO ? window.EMELY_INFO(t) : '');
  const vin = v => String(Math.round(num(v) * 100) / 100).replace('.', ','); /* sem separador de milhar */

  const PADRAO = {
    prolabore: 2500, horas: 100, margem: 25, taxas: 4, perdas: 5,
    fixos: [
      { nome: 'Gás', v: 130 }, { nome: 'Energia elétrica', v: 150 }, { nome: 'Água', v: 50 },
      { nome: 'Internet / celular', v: 50 }, { nome: 'MEI (DAS)', v: 82 },
      { nome: 'Manutenção de utensílios', v: 50 }, { nome: 'Entrega / combustível', v: 100 },
      { nome: 'Divulgação', v: 50 }
    ],
    sup: true
  };
  let P = structuredClone(PADRAO), PR = {}, el = null;

  const minPadrao = r => /p[aã]o/i.test(r.nome || '') ? 60 : /cuca/i.test(r.nome || '') ? 40 : 30;
  /* taxa de venda: média das taxas por forma de pagamento (Configurações), pesada pelas vendas já registradas */
  const taxaInfo = () => { try { const f = window.EmelyFinanceiro; if (f && f.taxaMedia) return f.taxaMedia(); } catch (e) {} return { pct: num(P.taxas), base: 'padrão' }; };
  const taxas = () => taxaInfo().pct;
  const fixoTotal = () => P.fixos.reduce((s, f) => s + num(f.v), 0);
  const valorHora = () => num(P.horas) > 0 ? num(P.prolabore) / num(P.horas) : 0;
  const fixoHora = () => num(P.horas) > 0 ? fixoTotal() / num(P.horas) : 0;

  /* r = receita (pode ser a que está sendo editada, ainda não salva); pr = {min, preco} */
  function calcula(r, pr) {
    pr = pr || {};
    const rend = num(r.rend);
    if (!(rend > 0)) return null;
    const min = pr.min != null && pr.min !== '' ? num(pr.min) : minPadrao(r);
    const custoIng = E.custoDe ? E.custoDe(r) : 0;
    const ing = custoIng * (1 + num(P.perdas) / 100) / rend;
    const emb = num(r.emb);
    const mo = min / 60 * valorHora() / rend;
    const fx = min / 60 * fixoHora() / rend;
    const custo = ing + emb + mo + fx;
    const div = 1 - num(P.margem) / 100 - taxas() / 100;
    const sugerido = div > 0 ? custo / div : NaN;
    const atual = pr.preco != null && pr.preco !== '' ? num(pr.preco) : null;
    const lucroAtual = atual != null ? atual * (1 - taxas() / 100) - custo : null;
    const antigo = custoIng * 1.25 * 3 / rend + emb;
    return { rend, min, minSup: pr.min == null || pr.min === '', ing, emb, mo, fx, custo, direto: ing + emb, sugerido, atual, lucroAtual, antigo, div };
  }

  /* bloco de preço mostrado no fim do editor de receita */
  function bloco(r, pr) {
    const c = calcula(r, pr);
    if (!c) return '<p class="note">Coloque quanto a receita rende para ver o custo e o preço sugerido.</p>';
    const rd = c.rend, un = rd === 1 ? 'unidade' : 'unidades', minUn = c.min / rd;
    const det = 'Preço sugerido por UNIDADE: ' + (c.div > 0 ? brl(c.sugerido) : '—') + '\n' +
      'A receita rende ' + nf(rd) + ' ' + un + ', então tudo abaixo é a parte de 1 unidade:\n\n' +
      '• Ingredientes (+' + nf(num(P.perdas)) + '% de perdas): ' + brl(c.ing) + '\n• Embalagem: ' + brl(c.emb) + '\n' +
      '• Seu trabalho: ' + nf(c.min) + ' min na receita ÷ ' + nf(rd) + ' = ' + nf(minUn, 0) + ' min por unidade, a ' + brl(valorHora()) + '/hora: ' + brl(c.mo) + (c.minSup ? ' (tempo estimado: coloque o seu tempo real na receita)' : '') + '\n' +
      '• Contas fixas do mês (pelo mesmo tempo): ' + brl(c.fx) + '\n' +
      '= Custo total por unidade: ' + brl(c.custo) + '\n' +
      '• Taxas de cartão (' + nf(taxas(), 1) + '%): ' + brl(c.div > 0 ? c.sugerido * taxas() / 100 : 0) + '\n• Lucro (' + nf(num(P.margem), 1) + '%): ' + brl(c.div > 0 ? c.sugerido * num(P.margem) / 100 : 0) + '\n\n' +
      'Receita inteira (' + nf(rd) + ' ' + un + '): custo ' + brl(c.custo * rd) + ', vendendo tudo pelo sugerido entra ' + (c.div > 0 ? brl(c.sugerido * rd) : '—') + '.\n\n' +
      'O que mais pesa é o seu tempo. Conte só o tempo que você está trabalhando (sem forno e descanso da massa). Sua hora, contas do mês e margem ficam na engrenagem ⚙️.';
    return `<div class="kpis" style="margin-top:14px">
      <span>Custo para fazer 1 un <b>${brl(c.direto)}</b></span>
      <span>Custo total/un <b>${brl(c.custo)}</b></span>
      <span>Preço sugerido/un <b style="color:var(--goi)">${c.div > 0 ? brl(c.sugerido) : '—'}</b>${info(det)}</span>
      <span>Receita inteira (${nf(c.rend)} un) <b>${c.div > 0 ? brl(c.sugerido * c.rend) : '—'}</b></span>
    </div>
    ${c.minSup ? '<p class="note" style="margin-top:6px">O tempo de trabalho ainda é estimado (' + nf(c.min) + ' min). Coloque o seu tempo real para o preço ficar certo.</p>' : ''}
    ${c.div > 0 ? '' : '<p class="banner">Margem + taxas passam de 100%. Corrija na engrenagem ⚙️.</p>'}
    ${c.atual != null ? `<p class="${c.lucroAtual < 0 ? 'banner' : 'note'}" style="margin-top:8px">Cobrando ${brl(c.atual)}, você ${c.lucroAtual < 0 ? '<b>perde</b>' : 'ganha'} <b>${brl(Math.abs(c.lucroAtual))}</b> por unidade, já pagando seu trabalho e as contas.</p>` : ''}`;
  }

  function resumoCard(id, r) {
    const c = calcula(r, PR[id]);
    if (!c) return '';
    return `Sugerido <b>${c.div > 0 ? brl(c.sugerido) : '—'}</b>/un${c.atual != null ? ` · cobra ${brl(c.atual)}` : ''}`;
  }

  /* ---------- bloco "Ajustes do preço" ---------- */
  function renderParams() {
    el = document.getElementById('pz-params');
    if (!el) return;
    if (el.contains(document.activeElement)) { atualizaResumo(); return; }
    const f = (k, l) => `<div><label for="pz-${k}">${l}</label><input id="pz-${k}" data-k="${k}" class="pz-par" inputmode="decimal" value="${esc(vin(P[k]))}"></div>`;
    el.innerHTML = `
      ${P.sup ? '<p class="banner">Estes são valores de exemplo. Coloque os seus números: tudo se recalcula sozinho e fica salvo.</p>' : ''}
      <div class="grid" style="margin-top:6px">
        <div>
          <h3>Seu trabalho e lucro</h3>
          <div class="f2" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:12px">
            ${f('prolabore', 'Quanto quer tirar por mês (R$)')}
            ${f('horas', 'Horas de produção por mês')}
            ${f('margem', 'Margem de lucro (% do preço)')}
            ${f('perdas', 'Perdas de ingredientes (%)')}
          </div>
          <div class="kpis" id="pz-res" style="margin-top:14px"></div>
        </div>
        <div>
          <h3>Contas fixas do mês${info('Contas que você paga mesmo sem vender. Elas entram no preço sugerido de cada receita e também nas abas Despesas e Resultados.')}</h3>
          <div id="pz-fixos">${P.fixos.map((x, k) => `<div class="it" style="grid-template-columns:minmax(0,1fr) 120px 44px"><input class="pz-fn" data-k="${k}" value="${esc(x.nome)}" aria-label="Conta fixa"><input class="pz-fv" data-k="${k}" inputmode="decimal" value="${esc(vin(x.v))}" aria-label="Valor de ${esc(x.nome)}"><button class="x" data-fr="${k}" aria-label="Remover ${esc(x.nome)}">×</button></div>`).join('')}</div>
          <div class="bar"><button class="btn ghost" id="pz-fadd">+ Conta fixa</button></div>
        </div>
      </div>`;
    atualizaResumo();
  }
  function atualizaResumo() {
    const r = document.getElementById('pz-res');
    if (r) r.innerHTML = `<span>Sua hora <b>${brl(valorHora())}</b></span><span>Contas no mês <b>${brl(fixoTotal())}</b></span><span>Contas por hora <b>${brl(fixoHora())}</b></span>`;
  }

  let tP, tR;
  /* Configurações só gravam ao tocar em Salvar: as mudanças ficam em P (para ver o efeito) e PS guarda o último salvo */
  let PS = structuredClone(P);
  const salvaP = () => document.dispatchEvent(new CustomEvent('emely-config-mudou'));
  async function salvarAjustes() {
    await E.store.set('precificacao.parametros', P); PS = structuredClone(P);
    if (window.EmelyFinanceiro && window.EmelyFinanceiro.recarregar) window.EmelyFinanceiro.recarregar();
  }
  function descartarAjustes() { P = structuredClone(PS); const box = document.getElementById('pz-params'); if (box) box.innerHTML = ''; renderParams(); avisar(); }
  const salvaR = () => { clearTimeout(tR); tR = setTimeout(() => E.store.set('precificacao.produtos', PR).catch(() => E.util.msg('Não foi possível salvar agora.')), 300); };
  const avisar = () => { if (E.refresh) E.refresh(); };

  function ligar() {
    const box = document.getElementById('pz-params');
    if (!box || box.dataset.ok) return;
    box.dataset.ok = '1';
    box.addEventListener('click', e => {
      if (e.target.id === 'pz-fadd') { P.fixos.push({ nome: 'Nova conta', v: 0 }); salvaP(); box.innerHTML = ''; renderParams(); avisar(); return; }
      const fr = e.target.closest('[data-fr]');
      if (fr) { P.fixos.splice(+fr.dataset.fr, 1); salvaP(); document.activeElement.blur(); box.innerHTML = ''; renderParams(); avisar(); }
    });
    box.addEventListener('change', e => {
      const t = e.target;
      if (t.matches('.pz-par')) { P[t.dataset.k] = num(t.value); P.sup = false; salvaP(); atualizaResumo(); avisar(); }
      else if (t.matches('.pz-fv')) { P.fixos[+t.dataset.k].v = num(t.value); P.sup = false; salvaP(); atualizaResumo(); avisar(); }
      else if (t.matches('.pz-fn')) { P.fixos[+t.dataset.k].nome = t.value.trim() || 'Sem nome'; salvaP(); }
    });
    box.addEventListener('focusout', () => setTimeout(() => { if (!box.contains(document.activeElement)) renderParams(); }));
  }

  window.EMELY_PRECO = {
    calcula, bloco, resumoCard, salvarAjustes, descartarAjustes,
    get: id => Object.assign({}, PR[id] || {}),
    async set(id, pr) {
      const v = { min: pr && pr.min != null && pr.min !== '' ? num(pr.min) : null, preco: pr && pr.preco != null && pr.preco !== '' ? num(pr.preco) : null };
      if (v.min == null && v.preco == null) delete PR[id]; else PR[id] = v;
      salvaR();
    },
    minPadrao
  };

  if (E.setProdutos) E.setProdutos(() => Object.entries(E.receitas()).map(([id, r]) => {
    const c = calcula(r, PR[id]);
    return {
      id, nome: r.nome, custoUnit: c ? c.custo : 0, custoDireto: c ? c.direto : 0,
      preco: c ? (c.atual != null ? c.atual : (c.div > 0 ? Math.round(c.sugerido * 100) / 100 : null)) : null,
      precoSugerido: c && c.div > 0 ? c.sugerido : null
    };
  }));

  ligar(); renderParams();
  (async () => {
    try {
      const [p, pr] = await Promise.all([E.store.get('precificacao.parametros'), E.store.get('precificacao.produtos')]);
      if (p && typeof p === 'object') P = Object.assign(structuredClone(PADRAO), p);
      else await E.store.set('precificacao.parametros', P); /* uma fonte só para as contas fixas (Saídas e Resultados leem daqui) */
      PS = structuredClone(P);
      if (pr && typeof pr === 'object') PR = pr;
      const box = document.getElementById('pz-params'); if (box) box.innerHTML = '';
      renderParams(); avisar();
      if (window.EmelyFinanceiro && window.EmelyFinanceiro.recarregar) window.EmelyFinanceiro.recarregar();
    } catch (e) { console.error(e); }
  })();
})();
