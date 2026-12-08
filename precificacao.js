/* Aba Precificação – dona: thread "Montar precificação dos produtos".
   Usa ingredientes e receitas da base (rend e emb vêm da receita).
   Guarda: store "precificacao.parametros" e "precificacao.produtos" ({idReceita:{min,preco}}). */
(function () {
  const E = window.EMELY || window.EmelyApp;
  if (!E) return;
  const { esc, brl, nf, num } = E.util;
  const vin = v => String(Math.round(num(v) * 100) / 100).replace('.', ','); /* sem separador de milhar: num() não entende "2.500,00" */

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
  let P = structuredClone(PADRAO), PR = {}, sel = null, el = null, pendente = false;

  const minPadrao = r => /p[aã]o/i.test(r.nome) ? 180 : /cuca/i.test(r.nome) ? 120 : 60;
  const fixoTotal = () => P.fixos.reduce((s, f) => s + num(f.v), 0);
  const valorHora = () => num(P.horas) > 0 ? num(P.prolabore) / num(P.horas) : 0;
  const fixoHora = () => num(P.horas) > 0 ? fixoTotal() / num(P.horas) : 0;

  function calcula(id, r) {
    const rend = num(r.rend);
    const pr = PR[id] || {};
    const min = pr.min != null && pr.min !== '' ? num(pr.min) : minPadrao(r);
    if (!(rend > 0)) return null;
    const ing = E.custoReceita(id) * (1 + num(P.perdas) / 100) / rend;
    const emb = num(r.emb);
    const mo = min / 60 * valorHora() / rend;
    const fx = min / 60 * fixoHora() / rend;
    const custo = ing + emb + mo + fx;
    const div = 1 - num(P.margem) / 100 - num(P.taxas) / 100;
    const sugerido = div > 0 ? custo / div : NaN;
    const atual = pr.preco != null && pr.preco !== '' ? num(pr.preco) : null;
    const lucroAtual = atual != null ? atual * (1 - num(P.taxas) / 100) - custo : null;
    const antigo = E.custoReceita(id) * 1.25 * 3 / rend + emb;
    return { rend, min, minSup: pr.min == null || pr.min === '', ing, emb, mo, fx, custo, sugerido, atual, lucroAtual, antigo, div };
  }

  function lista() {
    const R = E.receitas();
    return Object.entries(R).sort((a, b) => (a[1].cat || '').localeCompare(b[1].cat || '') || a[1].nome.localeCompare(b[1].nome))
      .map(([id, r]) => ({ id, r, c: calcula(id, r) }));
  }

  function render(forcar) {
    if (!el) return;
    const foco = el.contains(document.activeElement) ? document.activeElement.id : '';
    const L = lista();
    if (sel && !L.find(x => x.id === sel)) sel = null;
    if (!sel && L.length) sel = L[0].id;
    /* não refaz a lista enquanto alguém digita nela (dados chegando do banco); refaz ao sair */
    if (forcar !== true && el.querySelector('#pz-prods').contains(document.activeElement)) { renderTicket(L); renderParams(); pendente = true; return; }
    pendente = false;
    el.querySelector('#pz-prods').innerHTML = L.length ? L.map(({ id, r, c }) => {
      const pr = PR[id] || {};
      return `<div class="row" data-pid="${esc(id)}" style="cursor:pointer;${id === sel ? 'background:var(--card);border-radius:10px;padding-inline:10px' : ''}">
        <div class="nm"><b>${esc(r.nome)}</b>${r.sup ? '<span class="tag sup">receita suposição</span>' : ''}
        <small>${c ? `Custo ${brl(c.custo)}/un · sugerido <b style="color:var(--goi)">${brl(c.sugerido)}</b>${c.atual != null ? ` · hoje ${brl(c.atual)}` : ''}` : 'Defina o rendimento na aba Receitas'}</small></div>
        <div style="width:110px"><label for="pz-m-${esc(id)}">Trabalho (min)</label><input id="pz-m-${esc(id)}" class="pz-min" data-id="${esc(id)}" inputmode="numeric" value="${esc(pr.min ?? '')}" placeholder="${c ? c.min : ''}"></div>
        <div style="width:120px"><label for="pz-p-${esc(id)}">Preço hoje (R$)</label><input id="pz-p-${esc(id)}" class="pz-preco" data-id="${esc(id)}" inputmode="decimal" value="${pr.preco != null && pr.preco !== '' ? esc(vin(pr.preco)) : ''}" placeholder="—"></div>
      </div>`;
    }).join('') : '<p class="empty">Nenhuma receita ainda. Cadastre na aba Receitas.</p>';
    renderTicket(L);
    renderParams();
    if (foco && document.activeElement?.id !== foco) { const f = document.getElementById(foco); if (f && f.closest('#pz-prods')) f.focus(); }
  }

  function renderTicket(L) {
    const t = el.querySelector('#pz-ticket');
    const x = L.find(y => y.id === sel);
    if (!x || !x.c) { t.innerHTML = '<h3>Preço sugerido</h3><p class="empty">Escolha um produto com rendimento definido.</p>'; return; }
    const { r, c } = x;
    const linha = (n, v, extra = '') => `<tr><td>${n}${extra}</td><td class="num">${brl(v)}</td></tr>`;
    t.innerHTML = `<h3>${esc(r.nome)}: preço sugerido por unidade</h3>
      <div class="big">${c.div > 0 ? brl(c.sugerido) : '—'}</div>
      <div class="kpis"><span>Custo <b>${brl(c.custo)}</b></span><span>Lucro <b>${c.div > 0 ? brl(c.sugerido * num(P.margem) / 100) : '—'}</b></span><span>Rende <b>${nf(c.rend)}</b> un</span></div>
      ${c.div > 0 ? '' : '<p class="banner">Margem + taxas passam de 100%. Ajuste os parâmetros.</p>'}
      <table><tbody>
        ${linha('Ingredientes', c.ing, ` <small style="color:var(--mute)">(+${nf(num(P.perdas))}% perdas)</small>`)}
        ${linha('Embalagem', c.emb)}
        ${linha('Seu trabalho', c.mo, ` <small style="color:var(--mute)">(${nf(c.min)} min por receita${c.minSup ? ', suposição' : ''})</small>`)}
        ${linha('Custos fixos rateados', c.fx)}
        <tr><td><b>Custo total</b></td><td class="num"><b>${brl(c.custo)}</b></td></tr>
        ${linha('Taxas de venda', c.div > 0 ? c.sugerido * num(P.taxas) / 100 : 0, ` <small style="color:var(--mute)">(${nf(num(P.taxas), 1)}%)</small>`)}
        ${linha('Lucro', c.div > 0 ? c.sugerido * num(P.margem) / 100 : 0, ` <small style="color:var(--mute)">(${nf(num(P.margem), 1)}%)</small>`)}
      </tbody></table>
      ${c.atual != null ? `<p class="${c.lucroAtual < 0 ? 'banner' : 'note'}">No preço de hoje (${brl(c.atual)}) você ${c.lucroAtual < 0 ? '<b>perde</b>' : 'ganha'} ${brl(Math.abs(c.lucroAtual))} por unidade${c.atual > 0 ? ` (${nf(c.lucroAtual / c.atual * 100, 1)}% do preço)` : ''}.</p>` : ''}
      <p class="note">Pelo método antigo da planilha: ${brl(c.antigo)}${(window.EMELY_INFO || (() => ''))('Método antigo da planilha: ingredientes + 25%, × 3, + embalagem. A diferença é que aqui o seu tempo e os custos fixos entram com valor real.')}</p>`;
  }

  function renderParams() {
    const box = el.querySelector('#pz-params');
    if (box.contains(document.activeElement)) { atualizaResumo(); return; }
    const f = (k, l, suf) => `<div><label for="pz-${k}">${l}</label><input id="pz-${k}" data-k="${k}" class="pz-par" inputmode="decimal" value="${esc(vin(P[k]))}"${suf ? ` aria-describedby="pz-${k}-s"` : ''}></div>`;
    box.innerHTML = `
      ${P.sup ? '<p class="banner">Estes são valores de exemplo. Coloque os seus números aqui e o tempo de trabalho e o preço de cada produto lá em cima. Tudo se recalcula sozinho e fica salvo.</p>' : ''}
      <div class="grid" style="margin-top:14px">
        <div>
          <h3>Seu trabalho e lucro</h3>
          <div class="f2" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:12px">
            ${f('prolabore', 'Quanto quer tirar por mês (R$)')}
            ${f('horas', 'Horas de produção por mês')}
            ${f('margem', 'Margem de lucro (% do preço)')}
            ${f('taxas', 'Taxas de cartão/app (%)')}
            ${f('perdas', 'Perdas de ingredientes (%)')}
          </div>
          <div class="kpis" id="pz-res" style="margin-top:14px"></div>
        </div>
        <div>
          <h3>Custos fixos do mês</h3>
          <div id="pz-fixos">${P.fixos.map((x, k) => `<div class="it" style="grid-template-columns:minmax(0,1fr) 120px 44px"><input class="pz-fn" data-k="${k}" value="${esc(x.nome)}" aria-label="Custo fixo"><input class="pz-fv" data-k="${k}" inputmode="decimal" value="${esc(vin(x.v))}" aria-label="Valor de ${esc(x.nome)}"><button class="x" data-fr="${k}" aria-label="Remover ${esc(x.nome)}">×</button></div>`).join('')}</div>
          <div class="bar"><button class="btn ghost" id="pz-fadd">+ Custo fixo</button></div>
        </div>
      </div>
      <p class="note">Como o preço é formado${(window.EMELY_INFO || (() => ''))('Custo = ingredientes (+ perdas) + embalagem + seu tempo × valor da sua hora + tempo × custo fixo por hora, tudo dividido pelo rendimento.\n\nPreço = custo ÷ (1 − margem − taxas). Assim a margem é sobre o preço e as taxas já ficam pagas.')}</p>`;
    atualizaResumo();
  }
  function atualizaResumo() {
    const r = el.querySelector('#pz-res');
    if (r) r.innerHTML = `<span>Sua hora <b>${brl(valorHora())}</b></span><span>Fixos no mês <b>${brl(fixoTotal())}</b></span><span>Fixo por hora <b>${brl(fixoHora())}</b></span>`;
  }

  let tP, tR;
  const salvaP = () => { clearTimeout(tP); tP = setTimeout(() => E.store.set('precificacao.parametros', P).catch(() => E.util.msg('Não foi possível salvar os parâmetros agora.')), 600); };
  const salvaR = () => { clearTimeout(tR); tR = setTimeout(() => E.store.set('precificacao.produtos', PR).catch(() => E.util.msg('Não foi possível salvar agora.')), 600); };

  function mount(sec) {
    el = sec;
    sec.innerHTML = `<h2>Precificação</h2>
      <p class="sub">Quanto custa cada unidade e por quanto vender. Clique num produto para ver a conta.</p>
      <div class="grid" style="margin-top:16px">
        <div><div id="pz-prods"></div></div>
        <aside class="ticket" id="pz-ticket" aria-live="polite"></aside>
      </div>
      <h2 style="margin-top:36px">Parâmetros</h2>
      <div id="pz-params"></div>`;
    sec.addEventListener('click', e => {
      const row = e.target.closest('[data-pid]');
      if (row && !e.target.closest('input')) { sel = row.dataset.pid; render(true); return; }
      if (e.target.id === 'pz-fadd') { P.fixos.push({ nome: 'Novo custo', v: 0 }); salvaP(); el.querySelector('#pz-params').innerHTML = ''; renderParams(); render(); return; }
      const fr = e.target.closest('[data-fr]');
      if (fr) { P.fixos.splice(+fr.dataset.fr, 1); salvaP(); el.querySelector('#pz-params').innerHTML = ''; document.activeElement.blur(); renderParams(); render(); }
    });
    sec.addEventListener('focusout', () => setTimeout(() => { if (pendente && !el.querySelector('#pz-prods').contains(document.activeElement)) render(); if (!el.querySelector('#pz-params').contains(document.activeElement)) renderParams(); }));
    sec.addEventListener('focusin', e => { const row = e.target.closest('[data-pid]'); if (row && sel !== row.dataset.pid) { sel = row.dataset.pid; renderTicket(lista()); row.parentElement.querySelectorAll('[data-pid]').forEach(r => r.style.cssText = 'cursor:pointer;' + (r === row ? 'background:var(--card);border-radius:10px;padding-inline:10px' : '')); } });
    sec.addEventListener('change', e => {
      const t = e.target;
      if (t.matches('.pz-min, .pz-preco')) {
        const id = t.dataset.id; PR[id] = PR[id] || {};
        const v = t.value.trim();
        PR[id][t.matches('.pz-min') ? 'min' : 'preco'] = v === '' ? null : num(v);
        salvaR(); setTimeout(() => render(true));
      } else if (t.matches('.pz-par')) { P[t.dataset.k] = num(t.value); P.sup = false; salvaP(); setTimeout(render); }
      else if (t.matches('.pz-fv')) { P.fixos[+t.dataset.k].v = num(t.value); P.sup = false; salvaP(); setTimeout(render); }
      else if (t.matches('.pz-fn')) { P.fixos[+t.dataset.k].nome = t.value.trim() || 'Sem nome'; salvaP(); }
    });
    render();
  }

  E.addTab({ id: 'precificacao', label: 'Precificação', mount });
  E.onChange(render);
  if (E.setProdutos) E.setProdutos(() => lista().map(({ id, r, c }) => ({
    id, nome: r.nome, custoUnit: c ? c.custo : 0, custoDireto: c ? c.ing + c.emb : 0,
    preco: c ? (c.atual != null ? c.atual : (c.div > 0 ? Math.round(c.sugerido * 100) / 100 : null)) : null,
    precoSugerido: c && c.div > 0 ? c.sugerido : null
  })));

  (async () => {
    try {
      const [p, pr] = await Promise.all([E.store.get('precificacao.parametros'), E.store.get('precificacao.produtos')]);
      if (p && typeof p === 'object') P = Object.assign(structuredClone(PADRAO), p);
      if (pr && typeof pr === 'object') PR = pr;
      if (el) { el.querySelector('#pz-params').innerHTML = ''; }
      render();
    } catch (e) { console.error(e); }
  })();
})();
