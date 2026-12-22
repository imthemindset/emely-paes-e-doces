/* Emely – módulo Financeiro: Vendas, Despesas, Resultados e Metas
 * Contrato esperado do app base (opcional; o módulo funciona sozinho com localStorage):
 *   window.EmelyApp.registerTab({id, titulo, render(container)})
 *   window.EmelyApp.store.get(chave) / .set(chave, valor)   (síncrono ou Promise)
 *   window.EmelyApp.getProdutos() -> [{id, nome, custoUnit, preco}]
 * Chaves usadas: financeiro.vendas, financeiro.despesas, financeiro.config, financeiro.perdas
 */
(function () {
  'use strict';

  // ---------- utilidades ----------
  const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const fmt = (v) => BRL.format(Number.isFinite(v) ? v : 0);
  const pct = (v) => (Number.isFinite(v) ? (v * 100).toFixed(0) + '%' : '–');
  const int = (v) => (Number.isFinite(v) ? Math.ceil(v).toLocaleString('pt-BR') : '–');
  const num = (s) => {
    if (typeof s === 'number') return Number.isFinite(s) ? s : 0;
    let t = String(s ?? '').trim().replace(/[^\d.,-]/g, '');
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.'); // 1.234,56
    else if (/\.\d{3}$/.test(t) && t.split('.').length > 1 && !/\.\d{1,2}$/.test(t)) t = t.replace(/\./g, ''); // 1.234
    const n = parseFloat(t); return Number.isFinite(n) ? n : 0;
  };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const hoje = () => iso(new Date());
  const addDias = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const mesDe = (s) => s.slice(0, 7);
  const fimDoMes = (s) => { const d = parse(s); return iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
  const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  const dataBR = (s) => { const [y, m, d] = s.split('-'); return d + '/' + m + '/' + y; };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content; };

  // ---------- armazenamento ----------
  const App = window.EmelyApp || {};
  const store = App.store || {
    get: (k) => { try { return JSON.parse(localStorage.getItem('emely:' + k)); } catch (e) { return null; } },
    set: (k, v) => localStorage.setItem('emely:' + k, JSON.stringify(v)),
  };
  const CONFIG_PADRAO = {
    // SUPOSIÇÕES – a Emely deve confirmar
    taxas: { 'Pix': 0, 'Dinheiro': 0, 'Cartão débito': 0.02, 'Cartão crédito': 0.04 },
    diasTrabalho: [1, 2, 3, 4, 5, 6], // seg a sáb
    meta: { tipo: 'faturamento', valor: 3000 },
    fixas: [
      { id: 'f1', nome: 'Gás de cozinha', valor: 130 },
      { id: 'f2', nome: 'Parte da conta de luz', valor: 80 },
      { id: 'f3', nome: 'Internet / celular', valor: 60 },
      { id: 'f4', nome: 'DAS MEI', valor: 82 },
    ],
    produtosLocais: [
      { id: 'pao-caseiro', nome: 'Pão Caseiro', custoUnit: 24.69 / 6 + 0.82, preco: 20.10 },
      { id: 'cuca-doce-de-leite', nome: 'Cuca doce de leite', custoUnit: 19.88 / 6 + 0.82, preco: 20.10 },
    ],
  };
  const S = { vendas: [], despesas: [], perdas: [], investimentos: [], assinStatus: {}, contatoStatus: {}, config: null, ok: false };
  async function carregar() {
    const [v, d, c, pd, inv, as, cs] = await Promise.all(['financeiro.vendas', 'financeiro.despesas', 'financeiro.config', 'financeiro.perdas', 'financeiro.investimentos', 'financeiro.assinStatus', 'financeiro.contatoStatus'].map((k) => Promise.resolve(store.get(k))));
    S.assinStatus = as && typeof as === 'object' ? as : {};
    S.contatoStatus = cs && typeof cs === 'object' ? cs : {};
    S.investimentos = Array.isArray(inv) ? inv : [];
    S.vendas = Array.isArray(v) ? v : [];
    S.perdas = Array.isArray(pd) ? pd : [];
    S.despesas = Array.isArray(d) ? d : [];
    S.config = Object.assign({}, CONFIG_PADRAO, c || {});
    await carregarParametros();
    S.ok = true;
  }
  // despesas fixas: a fonte única é a aba Precificação (precificacao.parametros.fixos), quando existir
  async function carregarParametros() {
    let par = null;
    try { par = await Promise.resolve(store.get('precificacao.parametros')); } catch (e) { par = null; }
    S.fixasExternas = par && Array.isArray(par.fixos) && (par.fixos.length || par.metodo === 'planilha') ? par.fixos.map((f, i) => ({ id: 'p' + i, nome: f.nome, valor: num(f.v) })) : null;
  }
  const fixasLista = () => S.fixasExternas || S.config.fixas;
  const salvar = (k) => Promise.resolve(store.set('financeiro.' + k, S[k]));
  function produtos() {
    let lista = null;
    try { lista = typeof App.getProdutos === 'function' ? App.getProdutos() : null; } catch (e) { lista = null; }
    if (!Array.isArray(lista) || !lista.length) return S.config.produtosLocais.map((p) => Object.assign({ local: true }, p));
    const locais = S.config.produtosLocais;
    const norm = (t) => String(t || '').trim().toLowerCase();
    return lista.map((p) => {
      const l = locais.find((x) => x.id === p.id || norm(x.nome) === norm(p.nome)) || {};
      const preco = Number.isFinite(p.preco) && p.preco > 0 ? p.preco : (S.config.precos || {})[p.id] ?? l.preco ?? 0;
      // custo direto (ingredientes + perdas + embalagem); custoUnit da precificação inclui mão de obra e fixos
      const custoUnit = Number.isFinite(p.custoDireto) ? p.custoDireto : Number.isFinite(p.custoUnit) ? p.custoUnit : l.custoUnit ?? 0;
      const ehSugerido = Number.isFinite(p.precoSugerido) && Number.isFinite(p.preco) && Math.abs(Math.round(p.precoSugerido * 100) / 100 - p.preco) < 0.005;
      return { id: p.id, nome: p.nome, preco, custoUnit, ehSugerido, sugerido: Number.isFinite(p.precoSugerido) ? p.precoSugerido : null, partes: p.partes || null, detalhe: typeof p.detalhe === 'function' ? p.detalhe : null, semPreco: !(Number.isFinite(p.preco) && p.preco > 0) };
    });
  }

  // ---------- cálculos ----------
  const ehDiaTrabalho = (s) => S.config.diasTrabalho.includes(parse(s).getDay());
  function diasTrabalhoNoMes(s) {
    let n = 0, d = mesDe(s) + '-01'; const fim = fimDoMes(s);
    while (d <= fim) { if (ehDiaTrabalho(d)) n++; d = addDias(d, 1); }
    return n;
  }
  const totalFixasMes = () => fixasLista().reduce((a, f) => a + num(f.valor), 0);
  const totalVenda = (v) => v.qtd * v.preco - (v.desconto || 0);
  function detVenda(v) { return detVendas([v]); }
  function detVendas(vs) {
    let t = 0, c = 0, tx = 0, q = 0;
    for (const v of vs) { const x = totalVenda(v); t += x; c += v.qtd * num(v.custoUnit); tx += x * (v.taxa || 0); q += v.qtd; }
    const op = t - c, liq = op - tx, um = vs.length === 1, v = vs[0];
    const taxaLinha = um ? '• Taxa ' + v.pagamento + ' (' + (num(v.taxa) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%): ' : '• Taxas de cartão/app: ';
    return (um ? 'Lucro desta venda:\n• Vendido: ' + v.qtd + ' × ' + fmt(v.qtd ? t / v.qtd : 0) + ' = ' + fmt(t) : 'Lucro das vendas do dia (' + vs.length + ' vendas, ' + q + ' un):\n• Vendido: ' + fmt(t)) + '\n' +
      '• Custo (ingredientes + incalculáveis + embalagem' + (vs.every((v) => v.custoReal) ? ', pelo preço pago nos lotes do estoque' : '') + '): ' + fmt(c) + '\n' +
      '= Lucro operacional (antes de taxas e impostos): ' + fmt(op) + '\n' +
      taxaLinha + fmt(tx) + '\n' +
      '• Impostos: R$ 0,00 (MEI paga o DAS fixo por mês)\n' +
      '= Lucro final: ' + fmt(liq) + '\n\n' +
      'Margem de lucro: ' + (t > 0 ? (liq / t * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—') + ' (de cada R$ 100 vendidos, sobram ' + (t > 0 ? fmt(liq / t * 100) : '—') + ')' +
      (um ? '' : '\n\nGastos e perdas do dia não entram aqui; veja o "Lucro do dia" abaixo.');
  }

  function periodo(tipo, ref) {
    if (tipo === 'periodo') { let a = UI.perIni || ref, b = UI.perFim || ref; if (a > b) [a, b] = [b, a]; return { ini: a, fim: b, nome: a === b ? dataBR(a) : 'de ' + dataBR(a) + ' a ' + dataBR(b) }; }
    if (tipo === 'dia') return { ini: ref, fim: ref, nome: dataBR(ref) };
    if (tipo === 'semana') {
      const d = parse(ref); const desloc = (d.getDay() + 6) % 7; // semana começa na segunda
      const ini = addDias(ref, -desloc); const fim = addDias(ini, 6);
      return { ini, fim, nome: 'semana de ' + dataBR(ini) + ' a ' + dataBR(fim) };
    }
    const ini = mesDe(ref) + '-01'; const d = parse(ref);
    return { ini, fim: fimDoMes(ref), nome: MESES[d.getMonth()] + ' de ' + d.getFullYear() };
  }

  function resultado(ini, fim) {
    const vs = S.vendas.filter((v) => v.data >= ini && v.data <= fim);
    const ds = S.despesas.filter((x) => x.data >= ini && x.data <= fim);
    const r = { faturamento: 0, custo: 0, taxas: 0, variaveis: 0, fixasAvulsas: 0, fixasRateio: 0, porProduto: {}, perdas: 0, doacoes: 0, porTipoPerda: {} };
    for (const x of S.perdas.filter((x) => x.data >= ini && x.data <= fim)) {
      const c = num(x.custo); if (TIPOS_PERDA[x.tipo] && TIPOS_PERDA[x.tipo].doacao) r.doacoes += c; else r.perdas += c;
      r.porTipoPerda[x.tipo] = (r.porTipoPerda[x.tipo] || 0) + c;
    }
    for (const v of vs) {
      const tot = totalVenda(v);
      r.faturamento += tot; r.custo += v.qtd * v.custoUnit; r.taxas += tot * (v.taxa || 0);
      const p = r.porProduto[v.nome] || (r.porProduto[v.nome] = { qtd: 0, total: 0, lucro: 0 });
      p.qtd += v.qtd; p.total += tot; p.lucro += tot - v.qtd * v.custoUnit - tot * (v.taxa || 0);
    }
    r.compras = 0;
    for (const x of ds) { if (x.estoque) r.compras += num(x.valor); else if (x.tipo === 'Fixa') r.fixasAvulsas += num(x.valor); else r.variaveis += num(x.valor); }
    // despesas fixas mensais divididas pelos dias de trabalho do mês
    let d = ini;
    while (d <= fim) { if (ehDiaTrabalho(d)) r.fixasRateio += totalFixasMes() / diasTrabalhoNoMes(d); d = addDias(d, 1); }
    r.fixas = r.fixasRateio + r.fixasAvulsas;
    r.margem = r.faturamento - r.custo - r.taxas - r.variaveis;
    r.despesas = r.fixas + r.variaveis;
    r.lucro = r.margem - r.fixas - r.perdas - r.doacoes;
    r.qtd = vs.reduce((a, v) => a + v.qtd, 0);
    return r;
  }

  function meta(ref) {
    const ini = mesDe(ref) + '-01', fim = fimDoMes(ref);
    const mes = resultado(ini, fim);
    const t = hoje() > ref ? hoje() : ref; // conta a partir de hoje (ou do mês escolhido, se futuro)
    const inicioRestante = t < ini ? ini : t;
    // se já registrou venda hoje, hoje ainda conta como dia restante
    let restantes = 0, d = inicioRestante;
    while (d <= fim) { if (ehDiaTrabalho(d)) restantes++; d = addDias(d, 1); }
    const tipo = S.config.meta.tipo, alvo = num(S.config.meta.valor);
    const feito = tipo === 'lucro' ? mes.lucro : mes.faturamento;
    const falta = Math.max(0, alvo - feito);
    const porDia = restantes ? falta / restantes : falta;
    const margemPct = mes.faturamento > 0 ? mes.margem / mes.faturamento : null;
    const fixasMes = totalFixasMes() + mes.fixasAvulsas;
    // ponto de equilíbrio: usa a margem real do mês; sem vendas, usa a margem média dos produtos
    const ps = produtos().filter((p) => p.preco > 0);
    const margemRef = margemPct ?? (ps.length ? ps.reduce((a, p) => a + (p.preco - p.custoUnit) / p.preco, 0) / ps.length : 0);
    const equilibrio = margemRef > 0 ? fixasMes / margemRef : null;
    const unidades = ps.map((p) => {
      const lucroUnit = p.preco - p.custoUnit;
      const porUnid = tipo === 'lucro' ? lucroUnit : p.preco;
      return { nome: p.nome, preco: p.preco, lucroUnit, porDia: porUnid > 0 ? porDia / porUnid : null };
    });
    // as duas metas lado a lado: lucro = faturamento × margem − (fixas + perdas e doações)
    const gastosMes = fixasMes + mes.perdas + mes.doacoes;
    const metaFat = tipo === 'lucro' ? (margemRef > 0 ? (alvo + gastosMes) / margemRef : null) : alvo;
    const metaLucro = tipo === 'lucro' ? alvo : (margemRef > 0 ? alvo * margemRef - gastosMes : null);
    const faltaFat = metaFat != null ? Math.max(0, metaFat - mes.faturamento) : null;
    const faltaLucro = metaLucro != null ? Math.max(0, metaLucro - mes.lucro) : null;
    return { mes, tipo, alvo, feito, falta, restantes, porDia, equilibrio, fixasMes, unidades, atingido: alvo ? feito / alvo : 0,
      metaFat, metaLucro, faltaFat, faltaLucro, margemRef, margemReal: margemPct != null, fatPorDia: faltaFat != null ? (restantes ? faltaFat / restantes : faltaFat) : null };
  }

  // retorno do investimento inicial (payback)
  function roi() {
    const total = S.investimentos.reduce((a, x) => a + num(x.valor), 0);
    const datas = [...S.investimentos.map((x) => x.data), ...S.vendas.map((v) => v.data)].filter(Boolean).sort();
    const inicio = datas[0] || hoje(), fim = hoje();
    const voltou = inicio <= fim ? resultado(inicio, fim).lucro : 0;
    const dias = Math.max(1, Math.round((parse(fim) - parse(inicio)) / 864e5) + 1);
    const media = voltou / Math.max(1, dias / 30.44);
    const falta = Math.max(0, total - Math.max(0, voltou)), pago = total > 0 && voltou >= total;
    const meses = media > 0 ? falta / media : null;
    let prev = null;
    if (meses != null && !pago) { const d = new Date(); d.setDate(d.getDate() + Math.round(meses * 30.44)); prev = MESES[d.getMonth()] + ' de ' + d.getFullYear(); }
    return { total, voltou, media, falta, pago, meses, inicio, prev };
  }

  // ---------- estilos ----------
  const CSS = `
  .fin{font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#3b2417;max-width:980px;margin:0 auto;padding:8px 4px 40px}
  .fin h2{font-size:1.3rem;margin:4px 0 12px}.fin h3{font-size:1.02rem;margin:18px 0 8px}
  .fin-card{background:#fff;border:1px solid #ecdccd;border-radius:12px;padding:14px;margin-bottom:12px}
  .fin-row{display:flex;flex-wrap:wrap;gap:8px;align-items:end}
  .fin label{display:flex;flex-direction:column;font-size:.82rem;color:#7a5a45;gap:4px}
  .fin input,.fin select{font:inherit;font-size:1rem;padding:9px 10px;border:1px solid #d8c3b0;border-radius:8px;background:#fffdfa;color:#3b2417;min-width:0}
  .fin button{font:inherit;cursor:pointer;border-radius:8px;border:1px solid #d8c3b0;background:#fff;padding:9px 14px;color:#3b2417}
  .fin button.fin-pri{background:#8a4b24;border-color:#8a4b24;color:#fff;font-weight:600}
  .fin button.fin-x{border:none;background:none;color:#b0412e;padding:4px 8px;font-size:1.1rem}
  .fin-prod{display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;padding:8px 0;border-bottom:1px dashed #ecdccd}
  .fin-calc{grid-column:1/-1;font-size:.85rem}.fin-calc .cp{color:#7a5a45;margin:0 0 6px}.fin-calc table{width:100%;border-collapse:collapse}.fin-calc th,.fin-calc td{padding:4px 6px;text-align:right;border-bottom:1px solid #f1e6da}.fin-calc th:first-child,.fin-calc td:first-child{text-align:left}.fin-calc th{font-size:.75rem;color:#7a5a45;font-weight:600}.fin-calc .neg{color:#b0412e;font-weight:700}.fin-calc .ok{color:#3f7a2a;font-weight:700}
  .fin-prod small{color:#8c6f5c}
  .fin-qty{display:flex;align-items:center;gap:4px}.fin-qty input{width:64px;text-align:center}
  .fin-qty button{width:40px;height:40px;padding:0;font-size:1.2rem}
  .fin-i{display:inline-grid;place-items:center;width:22px;height:22px;padding:0!important;margin-left:6px;border-radius:50%!important;border:1.5px solid #a8661f!important;color:#a8661f!important;background:transparent!important;font:italic 700 13px/1 Georgia,serif!important;vertical-align:middle;cursor:pointer}
  .fin-pv{margin-right:6px}.fin-pv input{width:84px;text-align:right}
  @media (max-width:480px){.fin-prod{grid-template-columns:1fr}.fin-qty{justify-content:flex-end}}
  .fin table{width:100%;border-collapse:collapse;font-size:.92rem}
  .fin th{text-align:left;font-weight:600;color:#7a5a45;border-bottom:1px solid #ecdccd;padding:6px 4px}
  .fin td{padding:6px 4px;border-bottom:1px solid #f4ebe2;vertical-align:middle}
  .fin td.n,.fin th.n{text-align:right;font-variant-numeric:tabular-nums}
  .fin-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
  @media(max-width:600px){.fin-kpis{grid-template-columns:1fr 1fr;gap:8px}.fin-kpi.big{grid-column:1/-1}.fin input[type=date][data-vd]{width:112px!important;font-size:13px}}
  .fin-kpi{background:#fbf5ef;border-radius:10px;padding:10px 12px}
  .fin-kpi span{display:block;font-size:.78rem;color:#7a5a45}.fin-kpi b{font-size:1.25rem;font-variant-numeric:tabular-nums}
  .fin-kpi.big{background:#8a4b24;color:#fff}.fin-kpi.big span{color:#f3dcc8}
  .fin-kpi.neg b{color:#b0412e}.fin-kpi.big.neg{background:#b0412e}.fin-kpi.big.neg b{color:#fff}
  .fin-seg{display:inline-flex;border:1px solid #d8c3b0;border-radius:8px;overflow:hidden}
  .fin-seg button{border:none;border-radius:0}.fin-seg button.on{background:#8a4b24;color:#fff}
  .fin-bar{height:12px;background:#f1e4d7;border-radius:6px;overflow:hidden;margin:6px 0}
  .fin-bar i{display:block;height:100%;background:#5c8a3a}
  .fin-note{font-size:.8rem;color:#8c6f5c;margin:6px 0 0}
  .fin-sup{background:#fff6c7;border-radius:4px;padding:0 4px}
  .fin-ok{color:#3f7a2a;font-weight:600}.fin-tot{font-weight:700}
  .fin-empty{color:#8c6f5c;padding:8px 0}
  @media (max-width:560px){.fin-hide-sm{display:none}}
  `;
  const info = (texto) => (typeof window.EMELY_INFO === 'function' ? window.EMELY_INFO(texto) : '');
  const infoG = info;
  function css() { if (!document.getElementById('fin-css')) { const s = document.createElement('style'); s.id = 'fin-css'; s.textContent = CSS; document.head.appendChild(s); } }

  // ---------- perdas e doações ----------
  const TIPOS_PERDA = {
    massa: { nome: 'Massa que deu errado', doacao: false },
    produto: { nome: 'Produto perdido (estragou, queimou, caiu)', doacao: false },
    brinde: { nome: 'Brinde (dado de presente)', doacao: true },
    doacao: { nome: 'Doação', doacao: true },
  };
  const nomeTipo = (t) => (TIPOS_PERDA[t] || { nome: t }).nome.replace(/ \(.*\)$/, '');

  // ---------- aba Vendas ----------
  const UI = { vendaData: hoje(), periodoTipo: 'dia', periodoRef: hoje(), despMes: mesDe(hoje()), perIni: mesDe(hoje()) + '-01', perFim: hoje(), perdaData: hoje(), saida: 'gastos', resAba: 'res', vendaAba: 'vendas', ...(() => { try { return JSON.parse(sessionStorage.getItem('emely.ui')) || {}; } catch (e) { return {}; } })(), perdaMes: mesDe(hoje()) };
  const refreshers = new Set();
  // espera o foco chegar no próximo campo antes de decidir se pode redesenhar
  const lembrar = () => { try { sessionStorage.setItem('emely.ui', JSON.stringify({ saida: UI.saida, resAba: UI.resAba, vendaAba: UI.vendaAba })); } catch (e) { /* sem armazenamento */ } };
  const atualizar = () => setTimeout(() => refreshers.forEach((f) => f()), 30);
  /* O app pode ficar aberto no celular de um dia para o outro: datas que estavam em "hoje" passam para o novo dia. */
  UI.base = hoje();
  function virouDia() {
    const h = hoje(), b = UI.base; if (h === b) return false;
    for (const k of ['vendaData', 'periodoRef', 'perFim', 'perdaData']) if (UI[k] === b) UI[k] = h;
    for (const k of ['despMes', 'perdaMes']) if (UI[k] === mesDe(b)) UI[k] = mesDe(h);
    UI.base = h;
    document.querySelectorAll('.fin input[type="date"]').forEach((el) => { if (el.value === b) el.value = h; });
    atualizar(); return true;
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) virouDia(); });
  window.addEventListener('focus', virouDia);
  setInterval(virouDia, 60000);

  function renderVendas(root, completo) {
    const info = completo ? infoG : () => '';
    root.innerHTML = '';
    const ps = produtos();
    let estoque = {};
    try { const e = typeof App.prontos === 'function' ? App.prontos() : null; if (e && typeof e.then !== 'function') estoque = e; } catch (e) { estoque = {}; }
    const formas = Object.keys(S.config.taxas);
    const esc2 = completo ? ' style="display:none"' : '';
    const box = h(`<div class="fin">
      <div class="fin-card">
        <h3 style="margin-top:0">${completo ? 'Preço de cada produto' : 'Quantas de cada?'}${info('"Preço de venda" começa no sugerido. O valor que você colocar aqui fica salvo e vira o preço do produto na aba Vendas (lá ele aparece sem opção de mudar). As vendas são lançadas na aba Vendas.\n\nCusto/un = ingredientes + gastos incalculáveis + embalagem de 1 unidade. Sugerido é o preço pelo método da planilha. Toque no ⓘ do produto para ver como o custo e o sugerido são calculados. O lucro de cada venda aparece no ⓘ da venda, na lista de vendas em Resultados e metas, já com a taxa da forma de pagamento.')}</h3>
        <div data-k="prods">${ps.map((p, i) => `<div class="fin-prod"><div><b>${esc(p.nome)}</b><br><small>${completo ? `Custo ${fmt(p.custoUnit)}/un${p.sugerido != null ? ` • Sugerido <b>${fmt(p.sugerido)}</b>` : ''}` : ''}${estoque[p.id] && estoque[p.id].q > 0 ? `${completo ? ' • ' : ''}${estoque[p.id].q} prontos` : ''} <span data-lu="${i}"></span></small></div>
          <div class="fin-qty">${completo ? `<label class="fin-pv">Preço de venda (R$ cada)<input data-pv="${i}" value="${p.preco ? p.preco.toFixed(2).replace('.', ',') : ''}" inputmode="decimal" placeholder="0,00"></label>` : `<span class="fin-pv" style="align-self:center;font-weight:700">${p.preco ? fmt(p.preco) : 'sem preço'}<input type="hidden" data-pv="${i}" value="${p.preco ? p.preco.toFixed(2).replace('.', ',') : ''}"></span>`}<span${esc2}><button data-m="-1" data-i="${i}" aria-label="menos">−</button><input data-q="${i}" inputmode="numeric" value="0"><button data-m="1" data-i="${i}" aria-label="mais">+</button></span></div>${completo ? `<div class="fin-calc" data-calc="${i}"></div>` : ''}</div>`).join('')}</div>${completo ? '<div class="fin-calc" data-k="media"></div>' : ''}
        <div${esc2}><div style="margin-top:12px"><span data-k="prev">Total: ${fmt(0)}</span></div>
        <div class="fin-row" style="align-items:flex-end;margin-top:8px">
          <label>Data<input type="date" data-k="data" value="${UI.vendaData}"></label>
          <label>Pagamento<select data-k="pag">${formas.map((f) => `<option>${esc(f)}</option>`).join('')}</select></label>
          <button class="fin-pri" data-k="add">Registrar venda</button>
        </div></div>

      </div>
      <div class="fin-card"${esc2}><h3 data-k="tit"></h3><div data-k="lista"></div></div></div>`);
    root.appendChild(box);
    const $ = (k) => root.querySelector(`[data-k="${k}"]`);
    const qs = () => [...root.querySelectorAll('[data-q]')].map((el) => Math.max(0, Math.round(num(el.value))));
    const pvs = () => [...root.querySelectorAll('[data-pv]')].map((el) => Math.max(0, num(el.value)));
    const prev = () => {
      const pv = pvs(), q = qs(); let t = 0, l = 0;
      q.forEach((x, i) => { t += x * pv[i]; l += x * (pv[i] - ps[i].custoUnit); });
      root.querySelectorAll('[data-lu]').forEach((el) => { const i = +el.dataset.lu, p = ps[i];
        const txt = p.detalhe ? p.detalhe(pv[i], 0, '', true) : 'Custo ' + fmt(p.custoUnit) + ' por unidade.';
        if (el.dataset.t !== txt) { el.dataset.t = txt; el.innerHTML = info(txt) + (completo && pv[i] > 0 && pv[i] < p.custoUnit ? ' <b style="color:#b0412e">prejuízo</b>' : ''); } });
      $('prev').innerHTML = `Total: <b>${fmt(t)}</b>`;
      if (completo) root.querySelectorAll('[data-calc]').forEach((el) => {
        const i = +el.dataset.calc, p = ps[i], v = pv[i], pt = p.partes;
        const comp = pt ? `Ingredientes ${fmt(pt.ing)} + incalculáveis ${fmt(pt.inc)} + embalagem ${fmt(pt.emb)} = <b>custo ${fmt(p.custoUnit)}</b>` : `Custo <b>${fmt(p.custoUnit)}</b>`;
        const linhas = Object.entries(S.config.taxas).map(([f, tx]) => { const taxa = v * num(tx), liq = v - p.custoUnit - taxa, mg = v > 0 ? liq / v * 100 : 0;
          return `<tr><td>${esc(f)}${num(tx) ? ` <small>(${(num(tx) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%)</small>` : ''}</td><td>${fmt(taxa)}</td><td class="${liq < 0 ? 'neg' : 'ok'}">${fmt(liq)}</td><td class="${mg < 0 ? 'neg' : ''}">${mg.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</td></tr>`; }).join('');
        el.innerHTML = `<p class="cp">${comp}</p>${v > 0 ? `<table><tr><th>Vendendo a ${fmt(v)} no</th><th>Taxa</th><th>Lucro líquido</th><th>Margem</th></tr>${linhas}</table>` : '<p class="cp">Coloque o preço de venda para ver o lucro.</p>'}`;
      });
      if (completo && $('media')) {
        const com = ps.map((p, i) => [p, pv[i]]).filter(([, v]) => v > 0);
        const linhas = Object.entries(S.config.taxas).map(([f, tx]) => { const ms = com.map(([p, v]) => (v - p.custoUnit - v * num(tx)) / v * 100); const m = ms.length ? ms.reduce((a, x) => a + x, 0) / ms.length : null;
          return `<tr><td>${esc(f)}</td><td class="${m != null && m < 0 ? 'neg' : 'ok'}">${m != null ? m.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—'}</td></tr>`; }).join('');
        $('media').innerHTML = com.length ? `<h3 style="margin:14px 0 6px">Margem média de todos os produtos${info('Média da margem líquida dos ' + com.length + ' produtos, cada um pelo seu preço de venda, já descontando custo e taxa. Muda na hora quando você troca um preço.')}</h3><table><tr><th>Forma de pagamento</th><th>Margem média</th></tr>${linhas}</table>` : '';
      }
    };
    root.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => { const el = root.querySelector(`[data-q="${b.dataset.i}"]`); el.value = Math.max(0, Math.round(num(el.value)) + Number(b.dataset.m)); prev(); });
    root.querySelectorAll('[data-q]').forEach((el) => { el.oninput = prev; el.onfocus = () => el.select(); });
    root.querySelectorAll('[data-pv]').forEach((el) => { el.oninput = prev; el.onfocus = () => el.select();
      el.onchange = async () => { const p = ps[el.dataset.pv]; const v = num(el.value); if (!(v > 0)) return; p.preco = v;
        // o preço colocado na Precificação vira o preço do produto na aba Vendas
        if (window.EMELY_PRECO && typeof window.EMELY_PRECO.set === 'function' && !p.local) { await window.EMELY_PRECO.set(p.id, Object.assign(window.EMELY_PRECO.get(p.id), { preco: v })); if (App.refresh) App.refresh(); }
        else { S.config.precos = Object.assign({}, S.config.precos, { [p.id]: v }); await salvar('config'); }
        atualizar(); }; });
    prev();
    $('data').onchange = (e) => { UI.vendaData = e.target.value || hoje(); lista(); };
    $('add').onclick = async () => {
      const q = qs(); if (!q.some((x) => x > 0)) { alertar($('add'), 'Coloque a quantidade de pelo menos um produto'); return; }
      const pv = pvs();
      if (q.some((x, i) => x > 0 && !(pv[i] > 0))) { alertar($('add'), 'Coloque o valor de cada produto'); return; }
      virouDia();
      const pag = $('pag').value, taxa = S.config.taxas[pag] || 0;
      q.forEach((x, i) => { if (x > 0) { const p = ps[i];
        let cr = null; try { cr = typeof App.custoPronto === 'function' ? App.custoPronto(p.id) : null; } catch (e) { cr = null; }
          S.vendas.push({ id: uid(), data: UI.vendaData, produtoId: p.id, nome: p.nome, qtd: x, preco: pv[i], precoNormal: p.preco, custoUnit: cr != null ? cr : p.custoUnit, custoReal: cr != null, pagamento: pag, taxa, desconto: 0 }); } });
      await salvar('vendas');
      if (typeof App.baixaPronto === 'function') {
        for (let i = 0; i < q.length; i++) if (q[i] > 0 && !ps[i].local) {
          try { await App.baixaPronto(ps[i].id, q[i]); const v = S.vendas.filter((x) => x.produtoId === ps[i].id).pop(); if (v) v.estoque = true; } catch (e) { /* estoque é opcional */ }
        }
        await salvar('vendas');
      }
      root.querySelectorAll('[data-q]').forEach((el) => el.value = 0); root.querySelectorAll('[data-pv]').forEach((el) => { const p = ps[el.dataset.pv]; el.value = p.preco ? p.preco.toFixed(2).replace('.', ',') : ''; }); prev(); atualizar();
      alertar($('add'), 'Venda registrada ✓');
    };
    function lista() {
      const vs = S.vendas.filter((v) => v.data === UI.vendaData);
      const r = resultado(UI.vendaData, UI.vendaData);
      $('tit').textContent = 'Vendas de ' + dataBR(UI.vendaData);
      $('lista').innerHTML = vs.length ? `<table><tr><th>Produto</th><th class="n">Qtd</th><th class="n">Total</th><th class="fin-hide-sm">Pagamento</th><th></th></tr>
        ${vs.map((v) => `<tr><td>${esc(v.nome)}${info(detVenda(v))}</td><td class="n">${v.qtd}</td><td class="n"><input data-vf="${v.id}" value="${totalVenda(v).toFixed(2).replace('.', ',')}" inputmode="decimal" aria-label="Valor da venda" title="Toque para mudar o valor" style="width:92px;text-align:right;padding:5px 6px"></td><td class="fin-hide-sm">${esc(v.pagamento)}</td><td class="n"><button class="fin-x" data-del="${v.id}" title="Apagar">✕</button></td></tr>`).join('')}
        <tr class="fin-tot"><td>Total do dia${info(detVendas(vs))}</td><td class="n">${r.qtd}</td><td class="n">${fmt(r.faturamento)}</td><td colspan="2"></td></tr></table>
        ${completo ? '' : '<!--'}<p class="fin-note">Lucro do dia: <b>${fmt(r.lucro)}</b>${info('Lucro do dia = vendas − custo dos produtos − taxas de cartão − gastos e perdas lançados neste dia.' + (r.fixasRateio ? ' Inclui a parte das contas fixas que cabe a este dia (' + fmt(r.fixasRateio) + ').' : ''))}</p>${completo ? '' : '-->'}`
        : '<p class="fin-empty">Nenhuma venda registrada neste dia.</p>';
      $('lista').querySelectorAll('[data-vf]').forEach((el) => { el.onfocus = () => el.select(); el.onchange = async () => {
        const v = S.vendas.find((x) => x.id === el.dataset.vf); if (!v) return;
        const novo = Math.max(0, num(el.value)); v.desconto = v.qtd * v.preco - novo; await salvar('vendas'); atualizar(); }; });
      $('lista').querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
        if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Apagar?'; setTimeout(() => { b.dataset.confirm = ''; b.textContent = '✕'; }, 3000); return; }
        const vd = S.vendas.find((v) => v.id === b.dataset.del);
        if (vd && vd.estoque && typeof App.baixaPronto === 'function') { try { await App.baixaPronto(vd.produtoId, -vd.qtd); } catch (e) { /* ignora */ } }
        S.vendas = S.vendas.filter((v) => v.id !== b.dataset.del); await salvar('vendas'); atualizar();
      });
    }
    lista();
    const sig = JSON.stringify(ps.map((p) => [p.id, p.nome, p.preco, p.custoUnit]));
    return () => { if (JSON.stringify(produtos().map((p) => [p.id, p.nome, p.preco, p.custoUnit])) !== sig) return renderVendas(root, completo); lista(); };
  }

  function alertar(btn, msg) { const t = btn.textContent; btn.textContent = msg; btn.disabled = true; setTimeout(() => { btn.textContent = t; btn.disabled = false; }, 1600); }

  // ---------- aba Perdas e doações ----------
  function renderPerdas(root) {
    root.innerHTML = '';
    const ps = produtos();
    const recs = (() => { try { const r = typeof App.receitas === 'function' ? App.receitas() : {}; return Object.entries(r || {}).map(([id, x]) => ({ id, nome: x.nome, rend: num(x.rend) })).sort((a, b) => a.nome.localeCompare(b.nome)); } catch (e) { return []; } })();
    const custoRec = (id) => { try { return typeof App.custoReceita === 'function' ? num(App.custoReceita(id)) : 0; } catch (e) { return 0; } };
    root.appendChild(h(`<div class="fin"><p class="fin-note" style="margin:0 0 8px">Massa que deu errado, produto perdido, brindes e doações${info('O estoque é atualizado sozinho: produto perdido ou doado sai dos prontos, e massa que deu errado tira os ingredientes da receita. Apagar um registro devolve ao estoque.\n\nNão conta como venda. O custo (ingredientes e embalagem) entra como gasto e diminui o lucro em Resultados. Perdas e doações aparecem separadas.')}</p>
      <div class="fin-card">
        <div class="fin-row">
          <label>Data<input type="date" data-k="data" value="${UI.perdaData}"></label>
          <label style="flex:1;min-width:200px">O que aconteceu?<select data-k="tipo">${Object.entries(TIPOS_PERDA).map(([k, t]) => `<option value="${k}">${esc(t.nome)}</option>`).join('')}</select></label>
        </div>
        <div class="fin-row" style="margin-top:8px">
          <label style="flex:1;min-width:180px"><span data-k="itlab">Produto</span><select data-k="item"></select></label>
          <label><span data-k="qlab">Quantidade</span><input data-k="qtd" inputmode="decimal" value="1" style="width:90px"></label>
        </div>
        <label style="margin-top:8px">Observação (opcional)<input data-k="obs" placeholder="ex.: massa não cresceu, doado para a igreja"></label>
        <label style="flex-direction:row;align-items:center;gap:6px;margin-top:8px;color:#3b2417"><input type="checkbox" data-k="est" checked style="width:20px;height:20px;padding:0;flex:none;accent-color:#8a4b24"> <span data-k="estlab">Tirar do estoque de produtos prontos</span></label>
        <div class="fin-row" style="justify-content:space-between;margin-top:12px"><span data-k="prev"></span><button class="fin-pri" data-k="add">Registrar</button></div>
      </div>
      <div class="fin-card"><div class="fin-row" style="justify-content:space-between"><h3 style="margin:0">Registradas no mês</h3><label>Mês<input type="month" data-k="mes" value="${UI.perdaMes}"></label></div><div data-k="lista"></div></div></div>`));
    const $ = (k) => root.querySelector(`[data-k="${k}"]`);
    const ehMassa = () => $('tipo').value === 'massa';
    function itens() {
      const massa = ehMassa();
      $('itlab').textContent = massa ? 'Receita' : 'Produto';
      $('qlab').textContent = massa ? 'Quantas receitas?' : 'Quantas unidades?';
      $('estlab').textContent = massa ? 'Tirar os ingredientes da receita do estoque' : 'Tirar do estoque de produtos prontos';
      const lista = massa ? recs : ps;
      $('item').innerHTML = lista.length ? lista.map((x, i) => `<option value="${i}">${esc(x.nome)}</option>`).join('') : '<option value="">Nenhuma receita cadastrada</option>';
      prev();
    }
    function calc() {
      const i = $('item').value; if (i === '') return null;
      const q = Math.max(0, num($('qtd').value));
      if (ehMassa()) { const r = recs[i]; return r && { id: r.id, nome: r.nome, q, unid: q === 1 ? 'receita' : 'receitas', custo: q * custoRec(r.id) }; }
      const p = ps[i]; return p && { id: p.id, nome: p.nome, q, unid: q === 1 ? 'un' : 'un', custo: q * num(p.custoUnit), local: p.local };
    }
    function prev() { const c = calc(); $('prev').textContent = c ? 'Custo: ' + fmt(c.custo) : ''; }
    $('tipo').onchange = itens; $('item').onchange = prev; $('qtd').oninput = prev;
    $('qtd').onfocus = () => $('qtd').select();
    $('data').onchange = (e) => { UI.perdaData = e.target.value || hoje(); };
    $('mes').onchange = (e) => { UI.perdaMes = e.target.value || mesDe(hoje()); lista(); };
    $('add').onclick = async () => {
      const c = calc(); if (!c) return alertar($('add'), 'Escolha o item');
      if (!(c.q > 0)) return alertar($('add'), 'Coloque a quantidade');
      const reg = { id: uid(), data: $('data').value || hoje(), tipo: $('tipo').value, itemId: c.id, nome: c.nome, qtd: c.q, unid: ehMassa() ? 'receita' : 'un', custo: Math.round(c.custo * 100) / 100, obs: $('obs').value.trim() };
      if ($('est').checked) {
        try {
          if (ehMassa() && typeof App.baixaIngredientes === 'function') { reg.ingredientes = await App.baixaIngredientes(c.id, c.q); }
          else if (!ehMassa() && !c.local && typeof App.baixaPronto === 'function') { await App.baixaPronto(c.id, c.q); reg.estoque = true; }
        } catch (e) { /* estoque é opcional */ }
      }
      S.perdas.push(reg); await salvar('perdas');
      $('qtd').value = 1; $('obs').value = ''; UI.perdaMes = mesDe(reg.data); $('mes').value = UI.perdaMes; prev(); atualizar();
      alertar($('add'), 'Registrado ✓');
    };
    function lista() {
      const xs = S.perdas.filter((x) => mesDe(x.data) === UI.perdaMes).sort((a, b) => a.data.localeCompare(b.data));
      const tot = (f) => xs.filter(f).reduce((a, x) => a + num(x.custo), 0);
      const perd = tot((x) => !(TIPOS_PERDA[x.tipo] || {}).doacao), doa = tot((x) => (TIPOS_PERDA[x.tipo] || {}).doacao);
      const qt = (x) => x.unid === 'receita' ? String(x.qtd).replace('.', ',') + (x.qtd === 1 ? ' receita' : ' receitas') : x.qtd + ' un';
      $('lista').innerHTML = xs.length ? `<div class="fin-kpis" style="margin:10px 0">${['massa', 'produto', 'brinde', 'doacao'].map((t) => `<div class="fin-kpi"><span>${esc(nomeTipo(t))}</span><b>${fmt(tot((x) => x.tipo === t))}</b></div>`).join('')}</div>
        <table><tr><th>Data</th><th>O quê</th><th class="n">Qtd</th><th class="n">Custo</th><th></th></tr>
        ${xs.map((x) => `<tr><td>${dataBR(x.data).slice(0, 5)}</td><td>${esc(x.nome)}<br><small class="fin-note">${esc(nomeTipo(x.tipo))}${x.obs ? ' · ' + esc(x.obs) : ''}</small></td><td class="n">${qt(x)}</td><td class="n">${fmt(num(x.custo))}</td><td class="n"><button class="fin-x" data-del="${x.id}" title="Apagar">✕</button></td></tr>`).join('')}
        <tr class="fin-tot"><td colspan="3">Perdas no mês</td><td class="n">${fmt(perd)}</td><td></td></tr>
        <tr class="fin-tot"><td colspan="3">Brindes e doações no mês</td><td class="n">${fmt(doa)}</td><td></td></tr></table>`
        : '<p class="fin-empty">Nada registrado neste mês.</p>';
      $('lista').querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
        if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Apagar?'; setTimeout(() => { b.dataset.confirm = ''; b.textContent = '✕'; }, 3000); return; }
        const x = S.perdas.find((y) => y.id === b.dataset.del);
        if (x && x.estoque && typeof App.baixaPronto === 'function') { try { await App.baixaPronto(x.itemId, -x.qtd); } catch (e) { /* ignora */ } }
        if (x && x.ingredientes && typeof App.devolveIngredientes === 'function') { try { await App.devolveIngredientes(x.ingredientes); } catch (e) { /* ignora */ } }
        S.perdas = S.perdas.filter((y) => y.id !== b.dataset.del); await salvar('perdas'); atualizar();
      });
    }
    itens(); lista();
    const sig = JSON.stringify([ps.map((p) => [p.id, p.nome, p.custoUnit]), recs.map((r) => [r.id, r.nome])]);
    return () => {
      const recs2 = (() => { try { return Object.entries(App.receitas() || {}).map(([id, x]) => [id, x.nome]).sort((a, b) => a[1].localeCompare(b[1])); } catch (e) { return []; } })();
      if (JSON.stringify([produtos().map((p) => [p.id, p.nome, p.custoUnit]), recs2]) !== sig) return renderPerdas(root);
      lista();
    };
  }

  // ---------- aba Despesas ----------
  function renderDespesas(root) {
    root.innerHTML = '';
    const COMPRA = 'Compra de ingredientes';
    const cats = [COMPRA, 'Embalagens', 'Ingredientes extras', 'Transporte/Entrega', 'Divulgação', 'Gás', 'Energia', 'Água', 'Aluguel', 'Equipamentos', 'Impostos (MEI)', 'Outros'];
    root.appendChild(h(`<div class="fin">
      <div class="fin-card" data-k="fcard"><h3 style="margin-top:0">Despesas fixas (repetem todo mês)${info('Contas que você paga mesmo sem vender. São divididas pelos dias de trabalho para calcular o lucro do dia e da semana.')}</h3>
        <p class="fin-note" style="margin-top:0"><span data-k="fsup"><span class="fin-sup">Valores iniciais</span>, troque pelos reais.</span></p>
        <div data-k="fixas"></div>
        <div class="fin-row" style="margin-top:8px"><label style="flex:1">Nova despesa fixa<input data-k="fn" placeholder="ex.: aluguel"></label><label>Valor/mês (R$)<input data-k="fv" inputmode="decimal" style="width:110px"></label><button data-k="fadd">Adicionar</button></div>
      </div>
      <div class="fin-card"><h3 style="margin-top:0">Lançar gasto${info('Comprou ingrediente? Escolha a categoria "Compra de ingredientes": ele entra sozinho no estoque (aba Receitas › Estoque) e o preço da embalagem é atualizado. Essa compra não diminui o lucro na hora, porque o custo do ingrediente já entra em cada venda.\n\nOs outros gastos (entrega, sacolas, divulgação, conserto) entram direto nas despesas.')}</h3>
        <div class="fin-row">
          <label>Data<input type="date" data-k="data" value="${hoje()}"></label>
          <label>Categoria<select data-k="cat">${cats.map((c) => `<option${c === 'Outros' ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
          <label data-k="ingw" style="flex:1;min-width:160px;display:none">Ingrediente<select data-k="ing"></select></label>
          <label data-k="nw" style="display:none">Embalagens<input data-k="n" inputmode="decimal" value="1" style="width:80px"></label>
          <label data-k="descw" style="flex:1;min-width:160px">Descrição<input data-k="desc" placeholder="ex.: sacolas, gasolina"></label>
          <label data-k="tipow">Tipo<select data-k="tipo"><option>Variável</option><option>Fixa</option></select></label>
          <label>Valor (R$)<input data-k="val" inputmode="decimal" style="width:110px"></label>
          <button class="fin-pri" data-k="add">Lançar</button>
        </div>
      </div>
      <div class="fin-card"><div class="fin-row" style="justify-content:space-between"><h3 style="margin:0">Gastos lançados</h3><label>Mês<input type="month" data-k="mes" value="${UI.despMes}"></label></div><div data-k="lista"></div></div></div>`));
    const $ = (k) => root.querySelector(`[data-k="${k}"]`);
    function fixas() {
      if (S.fixasExternas && !S.fixasExternas.length) { $('fcard').style.display = 'none'; return; }
      $('fcard').style.display = '';
      if (S.fixasExternas) {
        $('fcard').innerHTML = `<p style="margin:0">Contas fixas do mês: <b>${fmt(totalFixasMes())}</b>${info('Contas que você paga mesmo sem vender (' + S.fixasExternas.map((f) => f.nome + ' ' + fmt(f.valor)).join(', ') + '). Elas entram sozinhas no lucro, divididas pelos dias de trabalho. Para mudar, toque na engrenagem ⚙️ no topo.')} <a href="#config" class="fin-note">mudar ⚙️</a></p>`;
        return;
      }
      root.querySelector('.fin-card .fin-row').style.display = '';
      $('fsup').style.display = '';
      const fx = S.config.fixas;
      $('fixas').innerHTML = (fx.length ? `<table>${fx.map((f) => `<tr><td>${esc(f.nome)}</td><td class="n"><input data-fv="${f.id}" value="${String(f.valor).replace('.', ',')}" inputmode="decimal" style="width:100px;text-align:right"></td><td class="n"><button class="fin-x" data-fdel="${f.id}">✕</button></td></tr>`).join('')}
        <tr class="fin-tot"><td>Total por mês</td><td class="n">${fmt(totalFixasMes())}</td><td></td></tr></table>` : '<p class="fin-empty">Nenhuma despesa fixa.</p>');
      $('fixas').querySelectorAll('[data-fv]').forEach((el) => el.onchange = async () => { S.config.fixas.find((f) => f.id === el.dataset.fv).valor = num(el.value); await salvar('config'); atualizar(); });
      $('fixas').querySelectorAll('[data-fdel]').forEach((b) => b.onclick = async () => { S.config.fixas = S.config.fixas.filter((f) => f.id !== b.dataset.fdel); await salvar('config'); atualizar(); });
    }
    $('fadd').onclick = async () => { const n = $('fn').value.trim(), v = num($('fv').value); if (!n || !v) return alertar($('fadd'), 'Nome e valor'); S.config.fixas.push({ id: uid(), nome: n, valor: v }); $('fn').value = $('fv').value = ''; await salvar('config'); atualizar(); };
    const ehCompra = () => $('cat').value === COMPRA;
    function modoCompra() {
      const c = ehCompra();
      $('ingw').style.display = $('nw').style.display = c ? '' : 'none';
      $('descw').style.display = $('tipow').style.display = c ? 'none' : '';
      if (c) {
        const ings = Object.entries(App.ingredientes ? App.ingredientes() : {}).sort((a, b) => a[1].nome.localeCompare(b[1].nome));
        const atual = $('ing').value;
        $('ing').innerHTML = ings.map(([i, g]) => `<option value="${esc(i)}" data-p="${num(g.preco)}">${esc(g.nome)}</option>`).join('');
        if (atual) $('ing').value = atual;
        sugere();
      }
    }
    function sugere() { if (!ehCompra() || $('val').dataset.mexeu) return; const o = $('ing').selectedOptions[0]; const n = num($('n').value); $('val').value = o && n > 0 ? (n * num(o.dataset.p)).toFixed(2).replace('.', ',') : ''; }
    $('cat').onchange = () => { delete $('val').dataset.mexeu; modoCompra(); if (!ehCompra()) $('val').value = ''; };
    $('ing').onchange = () => { delete $('val').dataset.mexeu; sugere(); };
    $('n').oninput = sugere;
    $('val').oninput = () => { $('val').dataset.mexeu = '1'; };
    $('add').onclick = async () => {
      if (ehCompra()) {
        const i = $('ing').value, n = num($('n').value);
        if (!i || !(n > 0)) return alertar($('add'), 'Escolha o ingrediente');
        if (!App.compraIngrediente) return alertar($('add'), 'Indisponível');
        await App.compraIngrediente({ i, n, valor: num($('val').value), data: $('data').value || hoje() });
        $('n').value = '1'; delete $('val').dataset.mexeu; sugere(); atualizar(); alertar($('add'), 'Lançado ✓ Entrou no estoque'); return;
      }
      const v = num($('val').value); if (!v) return alertar($('add'), 'Coloque o valor');
      S.despesas.push({ id: uid(), data: $('data').value || hoje(), descricao: $('desc').value.trim() || $('cat').value, categoria: $('cat').value, tipo: $('tipo').value, valor: v });
      $('val').value = $('desc').value = ''; await salvar('despesas'); atualizar(); alertar($('add'), 'Lançado ✓');
    };
    $('mes').onchange = (e) => { UI.despMes = e.target.value || mesDe(hoje()); lista(); };
    function lista() {
      const ds = S.despesas.filter((x) => mesDe(x.data) === UI.despMes).sort((a, b) => a.data.localeCompare(b.data));
      const tot = ds.reduce((a, x) => a + num(x.valor), 0);
      $('lista').innerHTML = ds.length ? `<table><tr><th>Data</th><th>Descrição</th><th class="fin-hide-sm">Tipo</th><th class="n">Valor</th><th></th></tr>
        ${ds.map((x) => `<tr><td>${dataBR(x.data).slice(0, 5)}</td><td>${esc(x.descricao)}<br><small class="fin-note">${esc(x.categoria)}${x.estoque ? ' · entrou no estoque' : ''}</small></td><td class="fin-hide-sm">${esc(x.tipo)}</td><td class="n">${fmt(num(x.valor))}</td><td class="n">${x.estoque ? '' : `<button class="fin-x" data-del="${x.id}">✕</button>`}</td></tr>`).join('')}
        <tr class="fin-tot"><td colspan="3">Total lançado no mês</td><td class="n">${fmt(tot)}</td><td></td></tr></table>
        ${totalFixasMes() ? `<p class="fin-note">Somando as fixas mensais (${fmt(totalFixasMes())}), o mês tem ${fmt(tot + totalFixasMes())} de despesas.</p>` : ''}`
        : `<p class="fin-empty">Nenhum gasto lançado neste mês. Despesas fixas do mês: ${fmt(totalFixasMes())}.</p>`;
      $('lista').querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
        if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Apagar?'; setTimeout(() => { b.dataset.confirm = ''; b.textContent = '✕'; }, 3000); return; }
        const g = S.despesas.find((x) => x.id === b.dataset.del);
        S.despesas = S.despesas.filter((x) => x.id !== b.dataset.del); await salvar('despesas');
        if (g && g.estoque && g.ingId && App.entradaEstoque) await App.entradaEstoque(g.ingId, -num(g.q));
        atualizar();
      });
    }
    fixas(); lista(); modoCompra();
    return () => { fixas(); lista(); modoCompra(); };
  }


  // ---------- aba Vendas (botões: Vendas | Assinatura) ----------
  function renderVendasAba(root) {
    root.innerHTML = '';
    root.appendChild(h(`<div class="fin" style="padding-bottom:0"><h2>Vendas</h2>
      <div class="fin-seg" data-k="vseg"><button data-s="vendas">Vendas</button><button data-s="assin">Assinatura</button></div></div>
      <div data-k="vv"></div><div data-k="va"></div>`));
    const $ = (k) => root.querySelector(`[data-k="${k}"]`);
    let fV = renderVendas($('vv')), fA = renderAssinaturas($('va'));
    const mostrar = () => { $('vv').hidden = UI.vendaAba === 'assin'; $('va').hidden = UI.vendaAba !== 'assin'; $('vseg').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.s === (UI.vendaAba === 'assin' ? 'assin' : 'vendas'))); };
    $('vseg').querySelectorAll('button').forEach((b) => b.onclick = () => { UI.vendaAba = b.dataset.s; lembrar(); mostrar(); });
    mostrar();
    return () => { mostrar(); const a = fV(); if (typeof a === 'function') fV = a; const c = fA(); if (typeof c === 'function') fA = c; };
  }

  // ---------- Assinatura: clientes que compraram no site (página assinatura/) ----------
  const DIAS_SEMANA = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
  const fmtDoc = (d) => { d = String(d || ''); return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : d; };
  const fmtTel = (t) => { t = String(t || '').replace(/\D/g, ''); return t.length === 11 ? t.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3') : t.length === 10 ? t.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3') : t; };
  const zapCli = (t) => { t = String(t || '').replace(/\D/g, ''); if (t.length === 10 || t.length === 11) t = '55' + t; return 'https://wa.me/' + t; };
  const dataHora = (d) => d ? d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'agora';
  function renderAssinaturas(root) {
    root.innerHTML = '';
    root.appendChild(h(`<div class="fin">
      <div class="fin-card"><h3 style="margin-top:0">Assinatura de pães${infoG('Aqui caem sozinhos os clientes que compram a assinatura no site (página de venda da assinatura). Aparece nome, contato, plano, pães, dias escolhidos, valor e as trocas de pão pedidas.\n\nCancelamento e cobrança ficam no Asaas. Quando um cliente cancelar, toque em "Marcar como cancelada" para ele sair das contas desta tela.\n\nAs assinaturas não entram nas vendas do dia nem em Resultados e metas: o dinheiro chega pelo Asaas.')}</h3>
        <div data-k="kpis"><p class="fin-empty">Carregando assinaturas…</p></div></div>
      <div class="fin-card" data-k="prodc" hidden><h3 style="margin-top:0">Pães por semana${infoG('Quantos pães de cada tipo os assinantes ativos levam por semana, já com as trocas de pão que começaram. Embaixo, quem retira em cada dia (1 pão por dia escolhido).')}</h3><div data-k="prod"></div><div data-k="porDia"></div></div>
      <div class="fin-card" data-k="ctc" hidden><h3 style="margin-top:0">Não finalizaram${infoG('Pessoas que preencheram os dados no site (nome, e-mail, celular e CPF/CNPJ) e não concluíram o pagamento. Toque no telefone para chamar no WhatsApp.\n\nQuem compra depois sai desta lista sozinho. Depois de falar com a pessoa, toque em "Já chamei" para guardar no fim da lista.')}</h3><div data-k="contatos"></div></div>
      <div class="fin-card" data-k="trc" hidden><h3 style="margin-top:0">Trocas de pão</h3><div data-k="trocas"></div></div>
      <div class="fin-card"><div class="fin-row" style="justify-content:space-between;align-items:center"><h3 style="margin:0">Assinantes</h3><label style="flex:1;max-width:260px">Procurar<input data-k="busca" placeholder="nome, telefone ou código"></label></div><div data-k="lista"></div><div data-k="canc"></div></div>
    </div>`));
    const $ = (k) => root.querySelector(`[data-k="${k}"]`);
    let dados, erro = '';
    const conta = window.EMELY_CONTA;
    if (conta && typeof conta.assinaturas === 'function' && !root._assin) {
      root._assin = true;
      let off = null;
      conta.assinaturas((st) => { if (!root.isConnected && off) { off(); return; } dados = st; erro = ''; desenhar(); }, (e) => { erro = e && e.code === 'permission-denied' ? 'Esta conta ainda não tem permissão para ver as assinaturas. Peça ao Neto para liberar a leitura de emely/assinaturas no Firebase.' : 'Não foi possível carregar as assinaturas agora. Confira a internet.'; desenhar(); }).then((f) => { off = f; }).catch(() => {});
    } else if (!conta) dados = null;
    $('busca').oninput = () => desenhar();

    const ativo = (p) => S.assinStatus[p.codigo || p.id] !== 'cancelada';
    const diasDe = (p) => { const cod = p.codigo || p.id; const ds = (dados.dias || []).filter((d) => d.codigo === cod).sort((a, b) => (a.criadoEm || 0) - (b.criadoEm || 0)); return ds.length ? ds[ds.length - 1].dias || [] : []; };
    const trocasDe = (p) => (dados.trocas || []).filter((t) => t.doc && t.doc === p.doc).sort((a, b) => String(a.aPartirDe).localeCompare(String(b.aPartirDe)));
    // pães da semana: "3x Pão caseiro + 2x Pão com leite"; trocas que já começaram trocam o pão que sai pelo que entra
    function paesDe(p) {
      let l = [];
      const ids = { [p.paoNome]: p.pao, [p.paoNome2]: p.pao2 };
      String(p.paesPorSemana || '').replace(/(\d+)x ([^+]+)/g, (_, q, n) => { n = n.trim(); l.push({ id: ids[n] || n, nome: n, q: +q }); });
      if (!l.length) l = [{ id: p.pao, nome: p.paoNome || p.pao || 'pão', q: num(p.vezesPorSemana) }];
      for (const t of trocasDe(p)) if (String(t.aPartirDe) <= hoje()) { const x = l.find((y) => y.id === t.sai); if (x) { x.id = t.pao; x.nome = t.paoNome; } }
      const m = {}; l.forEach((x) => { if (m[x.id]) m[x.id].q += x.q; else m[x.id] = Object.assign({}, x); });
      return Object.values(m);
    }
    function pagamentoTxt(p) {
      if (p.pagamentoUrl) return '<span style="color:#b07a1f">aguardando pagamento no link do Asaas</span>';
      if (p.assinaturaId) return '<span class="fin-ok">cartão aprovado (Asaas)</span>';
      return '<span style="color:#b07a1f">pagamento a combinar no WhatsApp</span>';
    }
    function cartao(p) {
      const cod = p.codigo || p.id, dias = diasDe(p), ps = paesDe(p), trs = trocasDe(p), ret = p.receber !== 'entrega', on = ativo(p);
      const end = ret ? 'Retirada' : `Entrega: ${esc([p.rua, p.numero, p.complemento].filter(Boolean).join(', '))}${p.bairro ? ' – ' + esc(p.bairro) : ''}${p.cep ? ' – CEP ' + esc(p.cep) : ''}`;
      return `<div class="fin-prod" style="align-items:start"><div>
        <b>${esc(p.nome || 'Sem nome')}</b> <small>${esc(cod)} • ${dataHora(p.criadoEm)}</small><br>
        <small>${esc(p.paesPorSemana || '')}${ps.length && trs.some((t) => String(t.aPartirDe) <= hoje()) ? ` → agora: ${esc(ps.map((x) => x.q + 'x ' + x.nome).join(' + '))}` : ''}</small><br>
        <small>${end} • Dias: ${dias.length ? esc(dias.join(', ')) : '<span style="color:#b07a1f">ainda não escolheu</span>'}</small><br>
        <small><a href="${zapCli(p.celular)}" target="_blank" rel="noopener">${esc(fmtTel(p.celular))}</a> • ${esc(p.email || '')} • ${p.tipoDoc === 'cnpj' ? 'CNPJ' : 'CPF'} ${esc(fmtDoc(p.doc))}${p.cpfResponsavel ? ' (resp. CPF ' + esc(fmtDoc(p.cpfResponsavel)) + ')' : ''}</small><br>
        <small><b>${fmt(num(p.total))}/mês</b>${num(p.valorCheio) > num(p.total) ? ` <s>${fmt(num(p.valorCheio))}</s>` : ''} • ${pagamentoTxt(p)}</small>
        ${trs.length ? `<br><small>Trocas: ${trs.map((t) => `a partir de ${esc(dataBR(String(t.aPartirDe)))} sai ${esc(t.saiNome || t.sai)}, entra ${esc(t.paoNome || t.pao)}`).join('; ')}</small>` : ''}
        </div><div><button data-st="${esc(cod)}" data-on="${on ? 1 : 0}" style="font-size:.85rem;padding:6px 10px">${on ? 'Marcar como cancelada' : 'Reativar'}</button></div></div>`;
    }
    // quem preencheu os dados e não comprou (some quando aparece um pedido com o mesmo celular ou e-mail)
    function contatosAbertos() {
      const cel = new Set(), em = new Set();
      (dados.pedidos || []).forEach((p) => { if (p.celular) cel.add(String(p.celular).slice(-9)); if (p.email) em.add(String(p.email).toLowerCase()); });
      const vistos = new Map();
      (dados.contatos || []).slice().sort((a, b) => (b.criadoEm || new Date()) - (a.criadoEm || new Date())).forEach((c) => {
        const k = String(c.celular || '').slice(-9) || String(c.email || '').toLowerCase();
        if (!k || vistos.has(k) || (c.celular && cel.has(String(c.celular).slice(-9))) || (c.email && em.has(String(c.email).toLowerCase()))) return;
        vistos.set(k, Object.assign({ k }, c));
      });
      return [...vistos.values()].sort((a, b) => (S.contatoStatus[a.k] ? 1 : 0) - (S.contatoStatus[b.k] ? 1 : 0));
    }
    const msgZap = (c) => `Olá, ${String(c.nome || '').split(' ')[0]}! Aqui é da Dourá Pães Artesanais. Vi que você começou a assinatura de pães no nosso site. Posso te ajudar a concluir?`;
    function desenhar() {
      if (dados === undefined) { if (erro) $('kpis').innerHTML = `<p class="fin-empty">${esc(erro)}</p>`; return; }
      if (dados === null) { $('kpis').innerHTML = '<p class="fin-empty">Sem conexão com a nuvem: as assinaturas aparecem quando o app estiver conectado.</p>'; return; }
      const peds = (dados.pedidos || []).slice().sort((a, b) => (b.criadoEm || new Date()) - (a.criadoEm || new Date()));
      const ativos = peds.filter(ativo), canc = peds.filter((p) => !ativo(p));
      const receita = ativos.reduce((a, p) => a + num(p.total), 0), semana = ativos.reduce((a, p) => a + paesDe(p).reduce((x, y) => x + y.q, 0), 0);
      $('kpis').innerHTML = (erro ? `<p class="fin-note" style="color:#b0412e">${esc(erro)}</p>` : '') + `<div class="fin-kpis"><div class="fin-kpi"><span>Assinantes ativos</span><b>${ativos.length}</b></div><div class="fin-kpi big"><span>Receita por mês</span><b>${fmt(receita)}</b></div><div class="fin-kpi"><span>Pães por semana</span><b>${semana}</b></div></div>`;
      // pães por tipo e por dia
      const porPao = {}; const porDia = {}; let semDias = 0;
      ativos.forEach((p) => { paesDe(p).forEach((x) => { porPao[x.nome] = (porPao[x.nome] || 0) + x.q; }); const ds = diasDe(p); if (!ds.length) semDias++; ds.forEach((d) => { (porDia[d] = porDia[d] || []).push(p.nome); }); });
      $('prodc').hidden = !ativos.length;
      $('prod').innerHTML = `<table><tr><th>Pão</th><th class="n">Por semana</th><th class="n">Por mês (4 semanas)</th></tr>${Object.entries(porPao).sort((a, b) => b[1] - a[1]).map(([n, q]) => `<tr><td>${esc(n)}</td><td class="n">${q}</td><td class="n">${q * 4}</td></tr>`).join('')}</table>`;
      const dias = DIAS_SEMANA.filter((d) => porDia[d]).concat(Object.keys(porDia).filter((d) => !DIAS_SEMANA.includes(d)));
      $('porDia').innerHTML = (dias.length ? `<table style="margin-top:12px"><tr><th>Dia</th><th class="n">Pães</th><th>Quem</th></tr>${dias.map((d) => `<tr><td>${esc(d)}</td><td class="n">${porDia[d].length}</td><td><small>${esc(porDia[d].join(', '))}</small></td></tr>`).join('')}</table>` : '') + (semDias ? `<p class="fin-note">${semDias} ${semDias === 1 ? 'assinante ainda não escolheu' : 'assinantes ainda não escolheram'} os dias.</p>` : '');
      const cts = contatosAbertos();
      $('ctc').hidden = !cts.length;
      $('contatos').innerHTML = cts.map((c) => { const ja = S.contatoStatus[c.k]; return `<div class="fin-prod" style="align-items:start${ja ? ';opacity:.6' : ''}"><div><b>${esc(c.nome || 'Sem nome')}</b> <small>${dataHora(c.criadoEm)}${c.planoNome ? ' • plano ' + esc(c.planoNome) : ''}</small><br>
        <small>${c.celular ? `<a href="${zapCli(c.celular)}?text=${encodeURIComponent(msgZap(c))}" target="_blank" rel="noopener">${esc(fmtTel(c.celular))}</a> • ` : ''}${esc(c.email || '')}${c.doc ? ` • ${c.tipoDoc === 'cnpj' ? 'CNPJ' : 'CPF'} ${esc(fmtDoc(c.doc))}` : ''}${c.cpfResponsavel ? ' (resp. CPF ' + esc(fmtDoc(c.cpfResponsavel)) + ')' : ''}${ja ? ' • já chamei em ' + esc(dataBR(ja)) : ''}</small></div>
        <div><button data-ct="${esc(c.k)}" style="font-size:.85rem;padding:6px 10px">${ja ? 'Desfazer' : 'Já chamei'}</button></div></div>`; }).join('');
      root.querySelectorAll('[data-ct]').forEach((b) => b.onclick = async () => {
        S.contatoStatus = Object.assign({}, S.contatoStatus);
        if (S.contatoStatus[b.dataset.ct]) delete S.contatoStatus[b.dataset.ct]; else S.contatoStatus[b.dataset.ct] = hoje();
        await salvar('contatoStatus'); desenhar();
      });
      // trocas que ainda vão começar (e as dos últimos 30 dias)
      const lim = addDias(hoje(), -30), trs = (dados.trocas || []).filter((t) => String(t.aPartirDe) >= lim).sort((a, b) => String(a.aPartirDe).localeCompare(String(b.aPartirDe)));
      $('trc').hidden = !trs.length;
      $('trocas').innerHTML = `<table><tr><th>A partir de</th><th>Cliente</th><th>Sai</th><th>Entra</th></tr>${trs.map((t) => `<tr${String(t.aPartirDe) < hoje() ? ' style="opacity:.6"' : ''}><td>${esc(dataBR(String(t.aPartirDe)))}</td><td>${esc(t.nome || fmtDoc(t.doc))}</td><td>${esc(t.saiNome || t.sai)}</td><td>${esc(t.paoNome || t.pao)}</td></tr>`).join('')}</table>`;
      // lista
      const q = $('busca').value.trim().toLowerCase(), qd = q.replace(/\D/g, '');
      const filtra = (l) => !q ? l : l.filter((p) => String(p.nome || '').toLowerCase().includes(q) || String(p.codigo || p.id).toLowerCase().includes(q) || String(p.email || '').includes(q) || (qd && (String(p.celular || '').includes(qd) || String(p.doc || '').includes(qd))));
      const la = filtra(ativos), lc = filtra(canc);
      $('lista').innerHTML = la.length ? la.map(cartao).join('') : `<p class="fin-empty">${peds.length ? 'Ninguém encontrado.' : 'Nenhuma assinatura vendida ainda. Quando alguém comprar no site, aparece aqui sozinho.'}</p>`;
      $('canc').innerHTML = lc.length ? `<details style="margin-top:12px"><summary>Canceladas (${lc.length})</summary>${lc.map(cartao).join('')}</details>` : '';
      root.querySelectorAll('[data-st]').forEach((b) => b.onclick = async () => {
        if (b.dataset.on === '1' && b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Confirmar cancelamento?'; setTimeout(() => { if (b.isConnected) { b.dataset.confirm = ''; b.textContent = 'Marcar como cancelada'; } }, 3000); return; }
        const cod = b.dataset.st;
        S.assinStatus = Object.assign({}, S.assinStatus);
        if (b.dataset.on === '1') S.assinStatus[cod] = 'cancelada'; else delete S.assinStatus[cod];
        await salvar('assinStatus'); desenhar();
      });
    }
    desenhar();
    return () => desenhar();
  }

  // ---------- aba Saídas (gastos + perdas e doações) ----------
  function renderSaidas(root) {
    root.innerHTML = '';
    root.appendChild(h(`<div class="fin" style="padding-bottom:0"><h2>Saídas</h2>
      <div class="fin-seg" data-k="sseg"><button data-s="gastos">Gastos</button><button data-s="perdas">Perdas e doações</button></div></div>
      <div data-k="sg"></div><div data-k="sp"></div>`));
    const $ = (k) => root.querySelector(`[data-k="${k}"]`);
    let fG = renderDespesas($('sg')), fP = renderPerdas($('sp'));
    const mostrar = () => { $('sg').hidden = UI.saida !== 'gastos'; $('sp').hidden = UI.saida !== 'perdas'; $('sseg').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.s === UI.saida)); };
    $('sseg').querySelectorAll('button').forEach((b) => b.onclick = () => { UI.saida = b.dataset.s; lembrar(); mostrar(); });
    mostrar();
    return () => { mostrar(); const a = fG(); if (typeof a === 'function') fG = a; const c = fP(); if (typeof c === 'function') fP = c; };
  }

  // ---------- aba Resultados e metas (botões: Resultados e metas | Precificação, que é uma cópia da aba Vendas) ----------
  function renderResultadosAba(root) {
    root.innerHTML = '';
    root.appendChild(h(`<div class="fin" style="padding-bottom:0"><h2>Resultados e metas</h2>
      <div class="fin-seg" data-k="rseg"><button data-s="res">Resultados e metas</button><button data-s="prec">Precificação</button></div></div>
      <div data-k="rr"></div><div data-k="rp"></div>`));
    const $ = (k) => root.querySelector(`[data-k="${k}"]`);
    let fR = renderResultados($('rr')), fV = renderVendas($('rp'), true);
    const mostrar = () => { $('rr').hidden = UI.resAba !== 'res'; $('rp').hidden = UI.resAba !== 'prec'; $('rseg').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.s === UI.resAba)); };
    $('rseg').querySelectorAll('button').forEach((b) => b.onclick = () => { UI.resAba = b.dataset.s; lembrar(); mostrar(); });
    mostrar();
    return () => { mostrar(); const a = fR(); if (typeof a === 'function') fR = a; const c = fV(); if (typeof c === 'function') fV = c; };
  }

  // ---------- aba Resultados e Metas ----------
  function renderResultados(root) {
    root.innerHTML = '';
    root.appendChild(h(`<div class="fin">
      <div class="fin-card"><div class="fin-row">
        <div class="fin-seg" data-k="seg"><button data-t="dia">Dia</button><button data-t="semana">Semana</button><button data-t="mes">Mês</button><button data-t="periodo">Período</button></div>
        <label data-k="refw">Data de referência<input type="date" data-k="ref" value="${UI.periodoRef}"></label>
        <label data-k="iniw">De<input type="date" data-k="ini" value="${UI.perIni}"></label><label data-k="fimw">Até<input type="date" data-k="fim" value="${UI.perFim}"></label>
      </div></div>
      <div class="fin-card"><h3 data-k="tit" style="margin-top:0"></h3><div data-k="kpis"></div><div data-k="prods"></div></div>
      <div class="fin-card"><h3 data-k="vtit" style="margin-top:0"></h3><div data-k="vlista"></div></div>
      <div class="fin-card"><h3 style="margin-top:0">Meta do mês${info('O tipo e o valor da meta, os dias de trabalho e as taxas de cartão ficam na engrenagem ⚙️ (Configurações), no topo.')}</h3><div data-k="meta"></div>
        <p class="fin-note"><a href="#config">Mudar a meta ⚙️</a></p></div>
      <div class="fin-card"><h3 style="margin-top:0">Investimento inicial e retorno${info('Registre aqui o que foi comprado para começar o negócio: utensílios, equipamentos, formas, batedeira, forno, embalagens de estoque e outros objetos.\n\n"Já voltou" é o lucro final somado desde a primeira compra ou venda registrada (já descontando custos, taxas, contas do mês, perdas e doações).\n\nO tempo para o investimento se pagar usa o lucro médio por mês até agora. É uma estimativa: muda conforme as vendas.')}</h3>
        <div data-k="roi"></div>
        <div class="fin-row" style="margin-top:12px">
          <label style="flex:1;min-width:160px">O que foi comprado<input data-k="ii" placeholder="ex.: batedeira, formas"></label>
          <label>Valor (R$)<input data-k="iv" inputmode="decimal" style="width:110px"></label>
          <label>Data<input type="date" data-k="id" value="${hoje()}"></label>
          <button class="fin-pri" data-k="iadd">Adicionar</button>
        </div>
        <div data-k="ilista" style="margin-top:10px"></div></div></div>`));
    const $ = (k) => root.querySelector(`[data-k="${k}"]`);
    $('seg').querySelectorAll('button').forEach((b) => b.onclick = () => { UI.periodoTipo = b.dataset.t; desenhar(); });
    $('ref').onchange = (e) => { UI.periodoRef = e.target.value || hoje(); desenhar(); };
    $('ini').onchange = (e) => { UI.perIni = e.target.value || hoje(); desenhar(); };
    $('iadd').onclick = async () => {
      const it = $('ii').value.trim(), v = num($('iv').value); if (!it || !v) return alertar($('iadd'), 'Item e valor');
      S.investimentos.push({ id: uid(), item: it, valor: v, data: $('id').value || hoje() }); $('ii').value = $('iv').value = '';
      await salvar('investimentos'); atualizar(); alertar($('iadd'), 'Adicionado ✓');
    };
    $('fim').onchange = (e) => { UI.perFim = e.target.value || hoje(); desenhar(); };
    const kpi = (lab, v, cls = '') => `<div class="fin-kpi ${cls}"><span>${lab}</span><b>${v}</b></div>`;
    function desenhar() {
      $('seg').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === UI.periodoTipo));
      const livre = UI.periodoTipo === 'periodo';
      $('refw').style.display = livre ? 'none' : ''; $('iniw').style.display = $('fimw').style.display = livre ? '' : 'none';
      const p = periodo(UI.periodoTipo, UI.periodoRef); const r = resultado(p.ini, p.fim);
      $('tit').textContent = 'Resultado – ' + p.nome;
      $('kpis').innerHTML = `<div class="fin-kpis">${kpi('Vendeu', fmt(r.faturamento))}${kpi('Unidades vendidas', r.qtd.toLocaleString('pt-BR'))}
        ${kpi('Custo dos produtos', fmt(r.custo))}${kpi('Despesas', fmt(r.despesas))}${kpi('Taxas de cartão', fmt(r.taxas))}${kpi('Perdas', fmt(r.perdas))}${kpi('Brindes e doações', fmt(r.doacoes))}
        ${kpi('Lucro final', fmt(r.lucro), 'big' + (r.lucro < 0 ? ' neg' : ''))}</div>
        <p class="fin-note">${r.fixas ? 'Despesas fixas do período: ' + fmt(r.fixas) + (UI.periodoTipo !== 'mes' ? ' (parte proporcional aos dias de trabalho)' : '') + '. ' : ''}Gastos: ${fmt(r.variaveis)}.${r.compras ? ' Compras de ingredientes: ' + fmt(r.compras) + ' (foram para o estoque; o custo entra no lucro quando o produto é vendido).' : ''}${r.perdas || r.doacoes ? ' Perdas e doações: ' + Object.entries(r.porTipoPerda).map(([t, v]) => esc(nomeTipo(t)) + ' ' + fmt(v)).join(', ') + ' (custo dos ingredientes, já descontado do lucro).' : ''}</p>`;
      const pp = Object.entries(r.porProduto).sort((a, b) => b[1].total - a[1].total);
      $('prods').innerHTML = pp.length ? `<h3>Por produto${info('Lucro bruto = vendido − custo dos ingredientes e embalagem − taxas. As despesas entram só no lucro final.')}</h3><table><tr><th>Produto</th><th class="n">Qtd</th><th class="n">Vendido</th><th class="n">Lucro bruto</th></tr>
        ${pp.map(([n, x]) => `<tr><td>${esc(n)}</td><td class="n">${x.qtd}</td><td class="n">${fmt(x.total)}</td><td class="n">${fmt(x.lucro)}</td></tr>`).join('')}</table>
` : '<p class="fin-empty">Sem vendas neste período.</p>';
      const vs = S.vendas.filter((v) => v.data >= p.ini && v.data <= p.fim).sort((a, b) => b.data.localeCompare(a.data));
      $('vtit').innerHTML = 'Vendas – ' + esc(p.nome) + info('Todas as vendas registradas no período escolhido acima. Toque no ⓘ de cada uma para ver o lucro e a margem.\n\nSe uma venda ficou com a data errada, toque na data e corrija: ela passa para o dia certo e as contas se ajustam.');
      $('vlista').innerHTML = vs.length ? `<table><tr><th>Data</th><th>Produto</th><th class="n">Qtd</th><th class="n">Total</th><th class="fin-hide-sm">Pagamento</th></tr>
        ${vs.map((v) => `<tr><td><input type="date" data-vd="${v.id}" value="${v.data}" aria-label="Data da venda" style="width:128px;padding:4px"></td><td>${esc(v.nome)}${info(detVenda(v))}</td><td class="n">${v.qtd}</td><td class="n">${fmt(totalVenda(v))}</td><td class="fin-hide-sm">${esc(v.pagamento)}</td></tr>`).join('')}
        <tr class="fin-tot"><td colspan="2">Total${info(detVendas(vs))}</td><td class="n">${vs.reduce((a, v) => a + v.qtd, 0)}</td><td class="n">${fmt(vs.reduce((a, v) => a + totalVenda(v), 0))}</td><td class="fin-hide-sm"></td></tr></table>`
        : '<p class="fin-empty">Nenhuma venda neste período.</p>';
      $('vlista').querySelectorAll('[data-vd]').forEach((el) => el.onchange = async () => {
        const v = S.vendas.find((x) => x.id === el.dataset.vd); if (!v || !el.value) return;
        v.data = el.value; await salvar('vendas'); atualizar();
      });
      const refMeta = livre ? p.fim : UI.periodoRef;
      const m = meta(refMeta); const nomeM = periodo('mes', refMeta).nome;
      $('meta').innerHTML = `<p style="margin:0">Meta de <b>${m.tipo === 'lucro' ? 'lucro' : 'faturamento'}</b> em ${nomeM}: <b>${fmt(m.alvo)}</b>. Até agora: <b>${fmt(m.feito)}</b> (${pct(m.atingido)}).</p>
        <div class="fin-bar"><i style="width:${Math.max(0, Math.min(100, m.atingido * 100))}%"></i></div>
        <div class="fin-kpis" style="margin:8px 0">${[['Meta de vendas (faturamento)', m.metaFat, m.mes.faturamento, m.faltaFat, m.tipo === 'faturamento'], ['Meta de lucro (o que sobra)', m.metaLucro, m.mes.lucro, m.faltaLucro, m.tipo === 'lucro']].map(([lab, alvo, feito, falta, escolhida]) => `<div class="fin-kpi"${escolhida ? ' style="outline:2px solid #8a4b24"' : ''}><span>${lab}${escolhida ? '' : ' (estimada)'}</span><b>${alvo != null ? fmt(alvo) : '–'}</b><small style="display:block;color:#7a5a45;margin-top:2px">Até agora ${fmt(feito)}<br>Falta ${falta != null ? fmt(falta) : '–'}</small></div>`).join('')}</div>
        <p class="fin-note" style="margin-top:0">${m.tipo === 'lucro' ? 'Para sobrar ' + fmt(m.alvo) + ', precisa vender cerca de ' + (m.metaFat != null ? '<b>' + fmt(m.metaFat) + '</b>' : '–') + ' no mês.' : 'Vendendo ' + fmt(m.alvo) + ', devem sobrar cerca de ' + (m.metaLucro != null ? '<b>' + fmt(m.metaLucro) + '</b>' : '–') + ' no mês.'}${info('A meta escolhida tem borda. A outra é uma estimativa: de cada R$ 100 vendidos sobram cerca de R$ ' + (m.margemRef * 100).toFixed(0) + ' depois do custo dos produtos, taxas e gastos variáveis (' + (m.margemReal ? 'pelas vendas deste mês' : 'pelos preços das receitas, porque ainda não há vendas no mês') + '). Depois disso ainda saem as contas fixas do mês (' + fmt(m.fixasMes) + ') e as perdas e doações.')}</p>
        ${m.falta <= 0 ? '<p class="fin-ok">Meta batida! 🎉</p>' : `<div class="fin-kpis">${kpi('Dias de trabalho restantes', m.restantes)}${kpi('Precisa vender por dia', m.fatPorDia != null ? fmt(m.fatPorDia) : '–', 'big')}${m.tipo === 'lucro' ? kpi('Precisa sobrar por dia', fmt(m.porDia)) : ''}</div>
        <h3>Quantos vender por dia (se fosse só um produto)${info(m.tipo === 'lucro' ? 'Pelo lucro de cada unidade (preço − custo). As despesas fixas do mês inteiro já estão descontadas do lucro até agora.' : 'Vendendo vários produtos, divida: por exemplo, metade da quantidade de um e metade da do outro.')}</h3><table><tr><th>Produto</th><th class="n">${m.tipo === 'lucro' ? 'Lucro/unid.' : 'Preço'}</th><th class="n">Unid. por dia</th></tr>
        ${m.unidades.map((u) => `<tr><td>${esc(u.nome)}</td><td class="n">${fmt(m.tipo === 'lucro' ? u.lucroUnit : u.preco)}</td><td class="n"><b>${int(u.porDia)}</b></td></tr>`).join('')}</table>
`}
        <p class="fin-note">Ponto de equilíbrio do mês (vender isso para lucro zero): <b>${m.equilibrio ? fmt(m.equilibrio) : '–'}</b>, com despesas fixas de ${fmt(m.fixasMes)}.</p>`;
      const ri = roi();
      $('roi').innerHTML = ri.total > 0 ? `<div class="fin-kpis">${kpi('Total investido', fmt(ri.total))}${kpi('Já voltou', fmt(Math.max(0, ri.voltou)), ri.voltou < 0 ? 'neg' : '')}${kpi(ri.pago ? 'Situação' : 'Falta voltar', ri.pago ? 'Pago ✓' : fmt(ri.falta))}${kpi('Se paga em', ri.pago ? 'já se pagou' : ri.meses == null ? '–' : ri.meses < 1 ? 'menos de 1 mês' : 'cerca de ' + Math.ceil(ri.meses) + (Math.ceil(ri.meses) === 1 ? ' mês' : ' meses'), 'big')}</div>
        <div class="fin-bar"><i style="width:${Math.max(0, Math.min(100, ri.total ? ri.voltou / ri.total * 100 : 0))}%"></i></div>
        <p class="fin-note">${ri.meses == null && !ri.pago ? (ri.voltou < 0 ? 'Desde ' + dataBR(ri.inicio) + ' o resultado está em ' + fmt(ri.voltou) + ' (as contas do mês ainda passam das vendas), então não dá para estimar. ' : '') + 'Registre as vendas e volte aqui.' : `Lucro médio: ${fmt(ri.media)} por mês, desde ${dataBR(ri.inicio)}.${ri.prev ? ' Previsão: ' + ri.prev + '.' : ''}`}</p>`
        : '<p class="fin-empty">Nenhum investimento registrado ainda.</p>';
      const iv = [...S.investimentos].sort((a, b) => a.data.localeCompare(b.data));
      $('ilista').innerHTML = iv.length ? `<table><tr><th>Data</th><th>Item</th><th class="n">Valor</th><th></th></tr>${iv.map((x) => `<tr><td>${dataBR(x.data).slice(0, 5)}</td><td>${esc(x.item)}</td><td class="n">${fmt(num(x.valor))}</td><td class="n"><button class="fin-x" data-idel="${x.id}" title="Apagar">✕</button></td></tr>`).join('')}</table>` : '';
      $('ilista').querySelectorAll('[data-idel]').forEach((b) => b.onclick = async () => {
        if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Apagar?'; setTimeout(() => { b.dataset.confirm = ''; b.textContent = '✕'; }, 3000); return; }
        S.investimentos = S.investimentos.filter((x) => x.id !== b.dataset.idel); await salvar('investimentos'); atualizar();
      });
    }
    desenhar();
    return desenhar;
  }

  // ---------- Configurações (dentro da engrenagem) ----------
  let cfgSalvo = null, desenharCfg = null;
  const mudouCfg = () => { if (!cfgSalvo) cfgSalvo = JSON.stringify(S.config); atualizar(); if (App.refresh) App.refresh(); document.dispatchEvent(new CustomEvent('emely-config-mudou')); };
  async function salvarConfig() { await salvar('config'); cfgSalvo = null; }
  function descartarConfig() { if (cfgSalvo) { S.config = JSON.parse(cfgSalvo); cfgSalvo = null; } if (desenharCfg) desenharCfg(); atualizar(); if (App.refresh) App.refresh(); }
  function renderConfig(root) {
    root.innerHTML = '';
    root.appendChild(h(`<div class="fin" style="padding:0;max-width:none">
      <div class="fin-card" style="margin-top:18px"><h3 style="margin-top:0">Meta do mês</h3>
        <div class="fin-row">
          <label>Tipo de meta<select data-k="mtipo"><option value="faturamento">Faturamento (quanto vender)</option><option value="lucro">Lucro (quanto sobrar)</option></select></label>
          <label>Valor da meta por mês (R$)<input data-k="mval" inputmode="decimal" style="width:130px"></label>
        </div>
        <div style="margin-top:12px"><span class="fin-note">Dias de trabalho${info('Usados para dividir as contas do mês por dia e para calcular quanto vender por dia.')}</span><br><span data-k="dias"></span></div>
      </div>
      <div class="fin-card"><h3 style="margin-top:0">Taxas por forma de pagamento${info('Coloque as taxas da sua maquininha. Vale para as próximas vendas.\n\nO preço sugerido das receitas usa a média dessas taxas, pesada pelo jeito que os clientes costumam pagar (pelas vendas registradas). Sem vendas ainda, usa a média simples.')}</h3><div data-k="taxas"></div></div></div>`));
    const $ = (k) => root.querySelector(`[data-k="${k}"]`);
    $('mtipo').onchange = async (e) => { S.config.meta.tipo = e.target.value; mudouCfg(); };
    $('mval').onchange = async (e) => { S.config.meta.valor = num(e.target.value); mudouCfg(); };
    function desenhar(forcar) {
      const ativo = document.activeElement;
      if (forcar !== true && root.contains(ativo) && /^(INPUT|SELECT)$/.test(ativo.tagName)) return;
      $('mtipo').value = S.config.meta.tipo; $('mval').value = String(num(S.config.meta.valor)).replace('.', ',');
      $('dias').innerHTML = DIAS.map((d, i) => `<label style="display:inline-flex;flex-direction:row;align-items:center;gap:3px;margin-right:8px;color:#3b2417"><input type="checkbox" style="width:18px;height:18px;padding:0" data-dia="${i}" ${S.config.diasTrabalho.includes(i) ? 'checked' : ''}>${d}</label>`).join('');
      $('dias').querySelectorAll('[data-dia]').forEach((c) => c.onchange = async () => {
        const sel = [...$('dias').querySelectorAll('[data-dia]:checked')].map((x) => Number(x.dataset.dia));
        if (!sel.length) { c.checked = true; return; }
        S.config.diasTrabalho = sel; mudouCfg();
      });
      $('taxas').innerHTML = `<div class="fin-row">${Object.entries(S.config.taxas).map(([f, t]) => `<label>${esc(f)} (%)<input data-tx="${esc(f)}" value="${String(+(t * 100).toFixed(2)).replace('.', ',')}" inputmode="decimal" style="width:90px"></label>`).join('')}</div>`;
      $('taxas').querySelectorAll('[data-tx]').forEach((el) => el.onchange = async () => { S.config.taxas[el.dataset.tx] = num(el.value) / 100; mudouCfg(); });
    }
    desenharCfg = () => desenhar(true);
    desenhar();
    return desenhar;
  }

  // ---------- registro ----------
  const ABAS = [
    { id: 'vendas', titulo: 'Vendas', fn: renderVendasAba },
    { id: 'saidas', titulo: 'Saídas', fn: renderSaidas },
    { id: 'resultados', titulo: 'Resultados e metas', fn: renderResultadosAba },
  ];
  const pronto = carregar();
  pronto.then(() => { if (App.refresh) App.refresh(); });
  function montar(aba) {
    return (container) => {
      css();
      const go = () => {
        let f = aba.fn(container);
        // não redesenha enquanto a pessoa está digitando: espera o foco sair da aba
        const seguro = () => {
          const a = document.activeElement;
          if (a && container.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) {
            if (!container._finPend) { container._finPend = true; container.addEventListener('focusout', () => setTimeout(() => { container._finPend = false; seguro(); }, 0), { once: true }); }
            return;
          }
          const r = f(); if (typeof r === 'function') f = r;
        };
        seguro._c = container; refreshers.add(seguro);
      };
      // Remove refreshers de containers que saíram da tela
      refreshers.forEach((f) => { if (f._c && !document.body.contains(f._c)) refreshers.delete(f); });
      if (S.ok) go(); else pronto.then(go);
    };
  }
  const API = { abas: ABAS.map((a) => ({ id: a.id, titulo: a.titulo, render: montar(a) })), pronto, resultado, meta, estado: S,
    taxaMedia() {
      if (!S.ok) return { pct: 0, base: 'ainda carregando' };
      let tot = 0, tx = 0;
      for (const v of S.vendas) { const t = totalVenda(v); tot += t; tx += t * (v.taxa || 0); }
      if (tot > 0) return { pct: tx / tot * 100, base: 'pelas formas de pagamento das vendas registradas' };
      const ts = Object.values(S.config.taxas).map(Number).filter(Number.isFinite);
      return { pct: ts.length ? ts.reduce((a, b) => a + b, 0) / ts.length * 100 : 0, base: 'simples das formas de pagamento, porque ainda não há vendas' };
    },
    salvarConfig, descartarConfig,
    async apagarCompra(id) { await pronto; const c = S.despesas.find((x) => x.id === id && x.estoque); if (!c) return null; S.despesas = S.despesas.filter((x) => x.id !== id); await salvar('despesas'); atualizar(); return c; },
    async moverCompras(de, para) { await pronto; let k = 0; for (const x of S.despesas) if (x.estoque && x.data === de) { x.data = para; k++; } if (k) { await salvar('despesas'); atualizar(); } return k; },
    async registrarCompra({ data, ingId, nome, q, un, valor, texto }) {
      await pronto;
      S.despesas.push({ id: uid(), data: data || hoje(), descricao: nome + ' (' + (texto || q + ' ' + (un || '')) + ')', categoria: 'Compra de ingredientes', tipo: 'Estoque', estoque: true, ingId, q, valor: num(valor) });
      await salvar('despesas'); atualizar();
    },
    recarregar: async () => { if (S.ok) { await carregarParametros(); atualizar(); } } };
  { const c = document.getElementById('cfg-fin'); if (c) montar({ id: 'config', fn: renderConfig })(c); }
  window.EmelyFinanceiro = API;
  if (typeof App.registerTab === 'function') API.abas.forEach((a) => App.registerTab(a));
  // links antigos: #despesas e #perdas agora ficam dentro de Saídas
  const velho = () => { if (location.hash === '#assinaturas') { UI.vendaAba = 'assin'; lembrar(); location.replace('#vendas'); atualizar(); return; }
    const m = { '#despesas': 'gastos', '#perdas': 'perdas' }[location.hash]; if (m) { UI.saida = m; location.replace('#saidas'); atualizar(); } };
  window.addEventListener('hashchange', velho); velho();
  window.addEventListener('hashchange', async () => {
    if (S.ok && ['#saidas', '#resultados', '#vendas', '#config'].includes(location.hash)) { await carregarParametros(); atualizar(); }
  });
  if (typeof App.onChange === 'function') App.onChange(async () => { if (S.ok) { await carregarParametros(); atualizar(); } });
})();
