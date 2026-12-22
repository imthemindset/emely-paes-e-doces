/* Dourá Pães Artesanais (Emely): página de venda da assinatura de pães.
   Tudo que muda (preços, pães, bairros e taxas, WhatsApp, termos, pagamento) fica em config.json.
   Pagamento: modo "manual" (pedido registrado, cobrança combinada pelo WhatsApp) ou
   modo "asaas" (envia o pedido para o servidor em servidor/asaas-worker.js, que cria a assinatura no Asaas
   e devolve o link de pagamento do cartão ou Pix). */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const so = v => String(v || '').replace(/\D/g, '');
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FIREBASE = {
    apiKey: 'AIzaSyCdLPPg0DNm99j5sL02QGONqa_LQZ4Ns7M',
    authDomain: 'financial-planner-e90e2.firebaseapp.com',
    projectId: 'financial-planner-e90e2',
    appId: '1:313457678965:web:3d2059b93cc7cabf59f63c'
  };
  let C, etapa = 1, enviando = false;
  const P = { plano: null, pao: null, tipos: 1, pao2: null, receber: 'entrega', dias: [] };
  let pago = false, bvEmail = '', bvEnviado = false, endRet = '', diasOk = false;
  const retirada = () => P.receber === 'retirada';

  /* ---------- validações e máscaras ---------- */
  function cpfOk(c) {
    c = so(c); if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
    for (let t = 9; t < 11; t++) { let s = 0; for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i); if (((s * 10) % 11) % 10 !== +c[t]) return false; }
    return true;
  }
  function cnpjOk(c) {
    c = so(c); if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
    const dv = n => { let s = 0, p = n - 7; for (let i = 0; i < n; i++) { s += +c[i] * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
    return dv(12) === +c[12] && dv(13) === +c[13];
  }
  const docOk = d => so(d).length === 14 ? cnpjOk(d) : cpfOk(d);
  function mascDoc(v) {
    v = so(v).slice(0, 14);
    if (v.length <= 11) return v.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
    return v.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
  }
  const mascCpf = v => mascDoc(so(v).slice(0, 11));
  const mascCel = v => { v = so(v).slice(0, 11); return v.length > 10 ? v.replace(/(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3') : v.replace(/(\d{2})(\d{0,4})(\d{0,4})/, (m, a, b, c) => `(${a}${a.length === 2 ? ') ' : ''}${b}${c ? '-' + c : ''}`); };
  const mascCep = v => so(v).slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2');
  // cartão: só existe na memória da página até ir para a cobrança; nunca vai para o Firebase nem para o navegador
  function cartao() {
    const v = so($('#cc-val').value);
    return { numero: so($('#cc-num').value), nome: $('#cc-nome').value.trim(), mes: v.slice(0, 2), ano: v.length > 2 ? '20' + v.slice(2, 4) : '', cvv: so($('#cc-cvv').value) };
  }
  function luhn(n) {
    if (n.length < 13 || n.length > 19) return false;
    let s = 0; for (let i = 0; i < n.length; i++) { let x = +n[n.length - 1 - i]; if (i % 2) { x *= 2; if (x > 9) x -= 9; } s += x; }
    return s % 10 === 0;
  }
  function validadeOk(m, a) {
    if (!/^\d{2}$/.test(m) || !/^\d{4}$/.test(a) || +m < 1 || +m > 12) return false;
    const hoje = new Date(); return +a > hoje.getFullYear() || (+a === hoje.getFullYear() && +m >= hoje.getMonth() + 1);
  }
  const limparCartao = () => { ['#cc-num', '#cc-nome', '#cc-val', '#cc-cvv', '#cc-cep', '#cc-numend'].forEach(s => { $(s).value = ''; $(s).removeAttribute('aria-invalid'); }); $$('.erro-campo').forEach(p => { p.textContent = ''; }); };
  const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());
  const mascarar = (el, f) => el.addEventListener('input', () => { el.value = f(el.value); el.removeAttribute('aria-invalid'); });

  /* ---------- números ---------- */
  const plano = () => C.planos.find(p => p.id === P.plano);
  const pao = id => C.paes.find(p => p.id === (id || P.pao));
  function bairroEscolhido() { const v = $('#bairro').value; return v === '__outro' ? $('#bairroOutro').value.trim() : v; }
  function taxaPorEntrega() {
    const b = bairroEscolhido(), t = C.taxaEntrega.bairros;
    const k = Object.keys(t).find(n => norm(n) === norm(b));
    return k ? t[k] : C.taxaEntrega.padrao;
  }
  function valores() {
    const pl = plano(); if (!pl) return null;
    const entregas = pl.vezes * C.semanasNoMes;
    const entrega = retirada() ? 0 : Math.round(taxaPorEntrega() * entregas * 100) / 100;
    const q = qtdPaes(), p1 = pao(), p2 = P.tipos === 2 && P.pao2 ? pao(P.pao2) : p1;
    const semana = p1 ? q[0] * p1.preco + q[1] * (p2 || p1).preco : 0;   // preço de cada pão × quantos na semana
    const r2 = x => Math.round(x * 100) / 100;
    const cheioPaes = r2(semana * C.semanasNoMes);                       // pães do mês pelo preço normal
    const cheio = r2(cheioPaes + entrega);
    const total = r2(cheio * (1 - desc(pl) / 100));   // desconto da assinatura (de cada plano) sobre o total
    return { cheioPaes, plano: cheioPaes, entrega, entregas, cheio, total };
  }

  /* dois tipos: divide os pães da semana (2x = 1 + 1; 4x = 2 + 2); o plano de 1 pão só tem um tipo */
  function qtdPaes() { const n = plano() ? plano().vezes : 0; return P.tipos === 2 ? [Math.ceil(n / 2), Math.floor(n / 2)] : [n, 0]; }
  function rotulosPao() {
    const um = plano() && plano().vezes < 2;
    $('#box-tipos').hidden = !!um;
    if (um && P.tipos === 2) { P.tipos = 1; const r = document.querySelector('input[name=tipos][value="1"]'); if (r) r.checked = true; }
    const dois = P.tipos === 2, q = qtdPaes();
    $('#box-pao2').hidden = !dois;
    $('#lg-pao').textContent = dois ? `Primeiro pão (${q[0]} por semana)` : 'Qual pão?';
    $('#lg-pao2').textContent = `Segundo pão (${q[1]} por semana)`;
    if (!dois) { P.pao2 = null; $$('input[name=pao2]').forEach(r => { r.checked = false; }); }
  }

  // entrega desligada por enquanto (config entregaAtiva=false): fica visível mas bloqueada, como a cidade; taxas continuam no config
  function travarEntrega() {
    if (C.entregaAtiva !== false) return;
    const ent = document.querySelector('input[name=receber][value=entrega]'), ret = document.querySelector('input[name=receber][value=retirada]');
    ent.disabled = true; ent.checked = false; ret.checked = true; P.receber = 'retirada';
    ent.nextElementSibling.querySelector('small').textContent = 'Em breve';
  }
  function mostrarReceber() {
    $('#box-endereco').hidden = retirada();
    $('#box-retirada').hidden = true;   // o aviso da retirada fica no resumo lateral (só na etapa 2)
    $('#box-retirada').innerHTML = `<b>Retirada:</b> ${esc(C.retirada.rua)}, ${esc(C.retirada.bairro)}, ${esc(C.cidade)}. O endereço completo aparece depois do pagamento.`;
    $('#box-titcep').hidden = $('#box-titnum').hidden = !retirada();   // na retirada, o Asaas pede o endereço do titular do cartão
    $('#txt-dias').textContent = `Os dias da ${retirada() ? 'retirada' : 'entrega'} são escolhidos com você depois do pagamento.`;
  }

  /* ---------- telas ---------- */
  function rota() {
    const h = location.hash;
    if (h === '#pago') {   // volta do pagamento no cartão (Asaas)
      if (!$('#fim-cod').textContent) { $('#fim-cod').parentElement.hidden = true; $('#fim-cod').textContent = '-'; }
      pago = true; $('#fim-pagar').hidden = true;
      $('#fim-texto').textContent = 'Pagamento recebido! ' + textoDias();
    }
    if (h === '#pago' || h === '#concluido') posPagamento();
    if (h === '#termos' && !$('#dlg-termos').open) $('#dlg-termos').showModal();   // link do e-mail de boas-vindas
    if (h === '#privacidade' && !$('#dlg-priv').open) $('#dlg-priv').showModal();
    const v = h === '#pago' ? 'fim' : h === '#checkout' ? 'checkout' : h === '#troca' ? 'troca' : h === '#concluido' && $('#fim-cod').textContent ? 'fim' : 'venda';
    ['venda', 'checkout', 'troca', 'fim'].forEach(n => { $('#v-' + n).hidden = n !== v; });
    $('#menu').hidden = v !== 'venda'; $('#cta-fixo').hidden = v !== 'venda';   // menu (com "Trocar meu pão") só na página de venda
    if (v === 'checkout' && !P.plano) { P.plano = C.planos[0].id; }
    if (v === 'checkout') { rotulosPao(); mostrarEtapa(etapa); }
    if (v === 'venda' && h.length > 1) { const alvo = document.getElementById(h.slice(1)); if (alvo) alvo.scrollIntoView(); }
    else scrollTo(0, 0);
  }
  function irCheckout(id) { P.plano = id; etapa = 1; marcarPlano(); location.hash = '#checkout'; }

  function montar() {
    if (C.testeSemValidacao) C.avisoPreparacao += ' Modo de teste: o checkout avança sem conferir os dados.';
    if (C.emPreparacao) { $('#prep').textContent = C.avisoPreparacao; $('#prep').hidden = false; }
    $$('[data-antec]').forEach(e => { e.textContent = C.troca.antecedenciaDias; });
    // campos do cartão só com a cobrança online ligada (ou no modo de teste, só para ver)
    $('#box-cartao').hidden = C.pagamento.modo !== 'asaas' && !C.testeSemValidacao;
    if (C.testeSemValidacao && C.pagamento.modo !== 'asaas') $('#cc-nota').textContent = 'Modo de teste: os dados do cartão não são enviados nem cobrados.';
    $('#cidade').value = `${C.cidade} - ${C.uf}`;
    $('#lista-planos').innerHTML = C.planos.map((p, i) => `
      <article class="plano${p.selo ? ' dest' : ''}"${p.selo ? ` data-selo="${esc(p.selo)}"` : ''}>
        <h3>${esc(p.nome)}</h3>
        ${desc(p) ? `<div class="de">a partir de <s>${brl(aPartirDe(p))}</s></div>` : ''}
        <div class="preco"><small>${desc(p) ? 'por' : 'a partir de'}</small> ${brl(aPartirDe(p) * (1 - desc(p) / 100))} <small>/mês${C.entregaAtiva === false ? '' : ' + entrega'}</small></div>
        <ul>${desc(p) ? `<li><b style="color:var(--goi)">${desc(p)}% de desconto</b> na assinatura</li>` : ''}<li>Você escolhe os dias de ${C.entregaAtiva === false ? 'retirada' : 'entrega'}</li>${p.vezes > 1 ? '<li>Um tipo de pão ou dois diferentes</li>' : ''}<li>Troca do pão 1x por mês</li><li>Cancele quando quiser</li></ul>
        <button class="btn" type="button" data-assinar="${esc(p.id)}">Assinar ${esc(p.nome.toLowerCase())}</button>
      </article>`).join('');
    $('#lista-paes').innerHTML = C.paes.map(p => `<div class="plano">${p.foto ? `<img class="mini" src="${esc(p.foto)}" alt="" loading="lazy"${foco(p)}>` : `<span class="mini${/leite/i.test(p.nome) ? ' leite' : ''}" aria-hidden="true"></span>`}<h3>${esc(p.nome)}</h3><p style="color:var(--mute)">${esc(p.desc || '')}</p></div>`).join('');
    const maxDesc = Math.max(0, ...C.planos.map(desc));
    if (maxDesc) { $('#flut-desc').textContent = `Até ${maxDesc}% de desconto`; $('#vt-desc').textContent = `Até ${maxDesc}% off`; }
    $('#op-planos').innerHTML = C.planos.map(p => `<label class="opc"><input type="radio" name="plano" value="${esc(p.id)}"><span>${esc(p.nome)}</span></label>`).join('');
    const opPaes = nome => C.paes.map((p, i) => `<label class="opc"><input type="radio" name="${nome}" value="${esc(p.id)}"${nome === 't-pao' && i === 0 ? ' checked' : ''}><span>${esc(p.nome)}<small>${esc(p.desc || '')}</small>${foto(p)}</span></label>`).join('');
    $('#op-paes').innerHTML = opPaes('pao');
    $('#op-paes2').innerHTML = opPaes('pao2');
    $('#t-sai').innerHTML = '<option value="">Selecione</option>' + C.paes.map(p => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join('');
    $('#t-paes').innerHTML = opPaes('t-pao');
    $('#bairro').innerHTML = '<option value="">Selecione o bairro</option>' +
      Object.keys(C.taxaEntrega.bairros).sort((a, b) => a.localeCompare(b, 'pt-BR')).map(b => `<option>${esc(b)}</option>`).join('') +
      '<option value="__outro">Outro bairro</option>';
    $('#privacidade').innerHTML = (C.privacidade || []).map(t => t.startsWith('## ') ? `<h4>${esc(t.slice(3))}</h4>` : `<p>${esc(t)}</p>`).join('');
    $('#termos').innerHTML = C.termos.map(t => t.startsWith('## ') ? `<h4>${esc(t.slice(3))}</h4>` : `<p>${esc(t)}</p>`).join('');
    $('#fim-zap').href = zap(C.mensagemWhatsapp);
    $('#op-dias').innerHTML = C.diasDisponiveis.map(d => `<label class="opc"><input type="checkbox" name="dia" value="${esc(d)}"><span>${esc(d)}</span></label>`).join('');
  }
  // foto do pão: aparece só quando o pão está selecionado; sem foto no config, mostra "foto em breve"
  const foco = p => p.focoFoto ? ` style="object-position:${esc(p.focoFoto)}"` : '';   // enquadramento da foto (config paes[].focoFoto)
  const foto = p => p.foto ? `<img class="foto" src="${esc(p.foto)}" alt="${esc(p.nome)}" loading="lazy"${foco(p)}>` : '<i class="foto vazia">Foto em breve</i>';
  const desc = pl => (pl && pl.desconto != null ? pl.desconto : C.descontoAssinatura) || 0;   // % de desconto do plano
  const aPartirDe = pl => Math.min(...C.paes.map(x => x.preco)) * pl.vezes * C.semanasNoMes;
  const zap = msg => `https://wa.me/${so(C.whatsappSuporte)}?text=${encodeURIComponent(msg)}`;
  // plano que veio escolhido da página de venda: só um resumo com "Trocar"; sem plano, as opções aparecem
  let planoAberto = false;
  function mostrarPlano() {
    const pl = plano(), resumido = !!pl && !planoAberto;
    $('#plano-resumo').hidden = !resumido;
    $('#box-planos').hidden = resumido;
    if (pl) $('#plano-nome').textContent = pl.nome;
  }
  function marcarPlano() { $$('input[name=plano]').forEach(r => { r.checked = r.value === P.plano; }); }

  function mostrarEtapa(n) {
    etapa = n; mostrarPlano();
    $$('[data-etapa]').forEach(d => { d.hidden = +d.dataset.etapa !== n; });
    $$('.passos li').forEach(li => { const p = +li.dataset.p; li.className = p === n ? 'on' : p < n ? 'ok' : ''; li.toggleAttribute('aria-current', p === n); });
    $('#avancar').textContent = n === 3 ? 'Finalizar compra' : 'Continuar';
    $('#voltar').textContent = n === 1 ? 'Voltar aos planos' : 'Voltar';
    erro('');
    resumo();
    guardar();
  }

  /* ---------- manter tudo ao recarregar a página (só nesta aba) ---------- */
  const CHAVE = 'emely-assinatura-estado';
  const CAMPOS = ['nome', 'email', 'celular', 'doc', 'docResp', 'cep', 'bairro', 'bairroOutro', 'rua', 'numero', 'compl', 't-doc', 't-email', 't-data'];
  function guardar() {
    const f = {}; CAMPOS.forEach(id => { f[id] = $('#' + id).value; });
    const radios = {}; $$('input[type=radio]:checked').forEach(r => { radios[r.name] = r.value; });
    const fim = { cod: $('#fim-cod').textContent, texto: $('#fim-texto').textContent, pagar: $('#fim-pagar').hidden ? '' : $('#fim-pagar').href, pagarTxt: $('#fim-pagar').textContent };
    try { sessionStorage.setItem(CHAVE, JSON.stringify({ P, etapa, f, radios, aceite: $('#aceite').checked, aceitePriv: $('#aceite-priv').checked, fim, pago, bvEmail, bvEnviado, endRet, diasOk })); } catch (e) {}
  }
  function restaurar() {
    let e; try { e = JSON.parse(sessionStorage.getItem(CHAVE)); } catch (x) {}
    if (!e) return;
    Object.assign(P, e.P || {}); etapa = e.etapa || 1; pago = !!e.pago; bvEmail = e.bvEmail || ''; bvEnviado = !!e.bvEnviado; endRet = e.endRet || ''; diasOk = !!e.diasOk;
    CAMPOS.forEach(id => { if (e.f && e.f[id] != null) $('#' + id).value = e.f[id]; });
    Object.entries(e.radios || {}).forEach(([n, v]) => { const r = document.querySelector(`input[name="${n}"][value="${CSS.escape(v)}"]`); if (r) r.checked = true; });
    $('#aceite').checked = !!e.aceite;
    $('#aceite-priv').checked = !!e.aceitePriv;
    $('#box-resp').hidden = so($('#doc').value).length <= 11;
    $('#box-outro').hidden = $('#bairro').value !== '__outro';
    cepUltimo = so($('#cep').value);
    mostrarReceber(); rotulosPao(); marcarPlano();
    buscarAssinatura();
    if (e.fim && e.fim.cod) {
      $('#fim-cod').textContent = e.fim.cod; $('#fim-texto').textContent = e.fim.texto;
      if (e.fim.pagar) { $('#fim-pagar').href = e.fim.pagar; $('#fim-pagar').textContent = e.fim.pagarTxt; $('#fim-pagar').hidden = false; }
    }
  }
  function resumo() {
    const pl = plano(), pa = pao(), v = valores();
    let h = '';
    if (pl) h += linha('Plano', esc(pl.nome));
    if (pa) {
      const q = qtdPaes();
      if (P.tipos === 2 && P.pao2) h += linha('Pães', `${esc(pa.nome)} (${q[0]}x)<br>${esc(pao(P.pao2).nome)} (${q[1]}x)`);
      else h += linha('Pão', esc(pa.nome));
    }
    if (etapa === 3 && v) {
      h += linha(`Pães (${v.entregas} no mês)`, brl(v.cheioPaes)) + (retirada() ? linha('Retirada', 'sem taxa') : linha(`Entrega (${v.entregas} no mês)`, brl(v.entrega)));
      if (v.cheio > v.total) h += `<p class="cheio"><s>${brl(v.cheio)}</s></p><p class="rotulo">Assinatura</p>`;
      h += `<p class="total">${brl(v.total)}</p><p style="color:var(--mute);font-size:14px">por mês · ${retirada() ? 'retirada no ' + esc(C.retirada.bairro) + ', ' : (bairroEscolhido() ? esc(bairroEscolhido()) + ', ' : '')}${esc(C.cidade)}</p>`;
    }
    if (etapa === 2 && retirada()) h += linha('Retirada', `${esc(C.retirada.bairro)}, ${esc(C.cidade)}`) + '<p style="color:var(--mute);font-size:13px;margin-top:6px">Endereço completo após o pagamento.</p>';
    $('#resumo').innerHTML = h || '<p style="color:var(--mute)">Escolha um plano.</p>';
  }
  const linha = (a, b) => `<div class="linha"><span>${a}</span><span>${b}</span></div>`;
  function erro(t, campo) {
    $('#erro').textContent = t;
    if (campo) { campo.setAttribute('aria-invalid', 'true'); campo.focus(); }
    return !t;
  }

  /* ---------- validação por etapa ---------- */
  function validar(n) {
    if (n === 1 && !$('#aceite-priv').checked) return erro('Para continuar, marque que concorda com a política de privacidade.', $('#aceite-priv'));
    if (C.testeSemValidacao) {   // modo de teste: avança sem conferir os dados
      if (!P.plano) P.plano = C.planos[0].id;
      if (!P.pao) P.pao = C.paes[0].id;
      if (P.tipos === 2 && !P.pao2) P.pao2 = (C.paes.find(p => p.id !== P.pao) || C.paes[0]).id;
      return erro('');
    }
    if (n === 1) {
      if ($('#nome').value.trim().split(/\s+/).length < 2) return erro('Escreva o nome completo.', $('#nome'));
      if (!emailOk($('#email').value)) return erro('Confira o e-mail.', $('#email'));
      if (so($('#celular').value).length !== 11) return erro('Confira o celular com DDD (11 números).', $('#celular'));
      const d = so($('#doc').value);
      if (d.length !== 11 && d.length !== 14) return erro('Digite o CPF (11 números) ou o CNPJ (14 números).', $('#doc'));
      if (!docOk(d)) return erro(d.length === 14 ? 'Esse CNPJ não é válido.' : 'Esse CPF não é válido.', $('#doc'));
      if (d.length === 14 && !cpfOk($('#docResp').value)) return erro('Digite um CPF válido do responsável.', $('#docResp'));
    }
    if (n === 2 && !retirada()) {
      if (so($('#cep').value).length !== 8) return erro('Digite o CEP com 8 números.', $('#cep'));
      if (cepFora) return erro(`Esse CEP não é de ${C.cidade}. Por enquanto entregamos só em ${C.cidade}.`, $('#cep'));
      if (!$('#bairro').value) return erro('Escolha o bairro.', $('#bairro'));
      if ($('#bairro').value === '__outro' && !$('#bairroOutro').value.trim()) return erro('Escreva o nome do bairro.', $('#bairroOutro'));
      if (!$('#rua').value.trim()) return erro('Escreva a rua.', $('#rua'));
      if (!$('#numero').value.trim()) return erro('Escreva o número (ou S/N).', $('#numero'));
    }
    if (n === 2) {
      if (!P.plano) return erro('Escolha quantos pães por semana.');
      if (!P.pao) return erro(P.tipos === 2 ? 'Escolha o primeiro pão.' : 'Escolha o pão.');
      if (P.tipos === 2 && !P.pao2) return erro('Escolha o segundo pão.');
      if (P.tipos === 2 && P.pao2 === P.pao) return erro('Os dois pães precisam ser diferentes, ou escolha "Um tipo só".');
    }
    if (n === 3) {
      const cc = cartao();
      if (!$('#box-cartao').hidden && !luhn(cc.numero)) return erro('Confira o número do cartão.', $('#cc-num'));
      if (!$('#box-cartao').hidden && cc.nome.split(/\s+/).length < 2) return erro('Escreva o nome como está no cartão.', $('#cc-nome'));
      if (!$('#box-cartao').hidden && !validadeOk(cc.mes, cc.ano)) return erro('Confira a validade do cartão (MM/AA).', $('#cc-val'));
      if (!$('#box-cartao').hidden && retirada() && so($('#cc-cep').value).length !== 8) return erro('Digite o CEP do titular do cartão.', $('#cc-cep'));
      if (!$('#box-cartao').hidden && retirada() && !$('#cc-numend').value.trim()) return erro('Digite o número do endereço do titular.', $('#cc-numend'));
      if (!$('#box-cartao').hidden && !/^\d{3,4}$/.test(cc.cvv)) return erro('Confira o CVV (3 ou 4 números no verso).', $('#cc-cvv'));
      if (!$('#aceite').checked) return erro('Para finalizar, marque que aceita os termos.', $('#aceite'));
    }
    return true;
  }

  /* ---------- CEP (ViaCEP) ---------- */
  let cepFora = false, cepUltimo = '';
  async function buscarCep() {
    const cep = so($('#cep').value);
    if (cep.length !== 8 || cep === cepUltimo) return;
    cepUltimo = cep; cepFora = false;
    try {
      const ctl = new AbortController(); setTimeout(() => ctl.abort(), 6000);
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: ctl.signal });
      const j = await r.json();
      if (j.erro) { erro('Não achamos esse CEP. Confira os números ou preencha o endereço.'); return; }
      if (norm(j.localidade) !== norm(C.cidade)) { cepFora = true; erro(`Esse CEP é de ${j.localidade}. Por enquanto entregamos só em ${C.cidade}.`, $('#cep')); return; }
      erro('');
      if (j.logradouro && !$('#rua').value.trim()) $('#rua').value = j.logradouro;
      if (j.bairro) {
        const op = [...$('#bairro').options].find(o => norm(o.value) === norm(j.bairro));
        if (op) { $('#bairro').value = op.value; $('#box-outro').hidden = true; }
        else { $('#bairro').value = '__outro'; $('#box-outro').hidden = false; $('#bairroOutro').value = j.bairro; }
      }
      ($('#rua').value ? $('#numero') : $('#rua')).focus();
      resumo();
    } catch (e) { /* sem internet ou ViaCEP fora do ar: a pessoa preenche à mão */ }
  }

  /* ---------- Firebase (opcional) ---------- */
  let fbp;
  function firebase() {
    if (!fbp) fbp = (async () => {
      const b = 'https://www.gstatic.com/firebasejs/10.12.0/';
      const [app, fs] = await Promise.all([import(b + 'firebase-app.js'), import(b + 'firebase-firestore.js')]);
      return { fs, db: fs.getFirestore(app.initializeApp(FIREBASE, 'emely-assinatura')) };
    })();
    return fbp;
  }
  // chave da assinatura: CPF/CNPJ + e-mail embaralhados (SHA-256). Sem os dois juntos não dá para achar ninguém.
  async function chaveAssinante(doc, email) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(so(doc) + '|' + String(email).trim().toLowerCase()));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  async function gravar(colecao, id, dados) {
    const { fs, db } = await firebase();
    await fs.setDoc(fs.doc(db, 'emely', 'assinaturas', colecao, id), Object.assign({}, dados, { criadoEm: fs.serverTimestamp() }));
  }

  /* ---------- contato de quem começou a compra (para a Dourá chamar quem não finalizou) ----------
     Dados da etapa 1 + plano (pedido do Neto, 22/12); nunca o cartão. Só o Neto e a Emely leem. Um registro por pessoa e aba. */
  const contatosEnviados = new Set();
  function salvarContato() {
    if (!C.registrarNoFirebase || !$('#aceite-priv').checked) return;
    const nome = $('#nome').value.trim().slice(0, 80), email = $('#email').value.trim().toLowerCase().slice(0, 120), celular = so($('#celular').value).slice(0, 13);
    if (!nome || (celular.length < 10 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return;
    let sess; try { sess = sessionStorage.getItem('emely-contato'); } catch (e) {}
    if (!sess) { sess = Array.from(crypto.getRandomValues(new Uint8Array(10)), b => '0123456789abcdefghijklmnopqrstuvwxyz'[b % 36]).join(''); try { sessionStorage.setItem('emely-contato', sess); } catch (e) {} }
    const pl = P.plano ? plano() : null, doc = so($('#doc').value).slice(0, 14), resp = doc.length === 14 ? so($('#docResp').value).slice(0, 11) : '';
    const chave = [nome, email, celular, doc, resp].join('|'); if (contatosEnviados.has(chave)) return; contatosEnviados.add(chave);
    gravar('contatos', `${sess}-${contatosEnviados.size}`, { nome, email, celular, doc, tipoDoc: doc.length === 14 ? 'cnpj' : 'cpf', cpfResponsavel: resp, plano: pl ? pl.id : '', planoNome: pl ? pl.nome || `${pl.vezes} por semana` : '' })
      .catch(e => console.warn('Contato não gravado', e));
  }

  /* ---------- finalizar ---------- */
  function pedido() {
    const pl = plano(), pa = pao(), v = valores(), d = so($('#doc').value);
    return {
      codigo: 'EM-' + Date.now().toString(36).slice(-4).toUpperCase() + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'[b % 36]).join(''),
      nome: $('#nome').value.trim(), email: $('#email').value.trim().toLowerCase(), celular: so($('#celular').value),
      doc: d, tipoDoc: d.length === 14 ? 'cnpj' : 'cpf', cpfResponsavel: d.length === 14 ? so($('#docResp').value) : '',
      receber: P.receber,
      cidade: C.cidade, uf: C.uf, cep: retirada() ? '' : so($('#cep').value), bairro: retirada() ? '' : bairroEscolhido(), rua: retirada() ? '' : $('#rua').value.trim(),
      numero: retirada() ? '' : $('#numero').value.trim(), complemento: retirada() ? '' : $('#compl').value.trim(),
      plano: pl.id, vezesPorSemana: pl.vezes, pao: pa.id, paoNome: pa.nome,
      tiposDePao: P.tipos, pao2: P.tipos === 2 ? P.pao2 : '', paoNome2: P.tipos === 2 ? pao(P.pao2).nome : '',
      paesPorSemana: P.tipos === 2 ? `${qtdPaes()[0]}x ${pa.nome} + ${qtdPaes()[1]}x ${pao(P.pao2).nome}` : `${pl.vezes}x ${pa.nome}`,
      pagamento: document.querySelector('input[name=pag]:checked').value,
      valorCheio: v.cheio, descontoAssinatura: desc(pl), valorPlano: v.plano, valorEntrega: v.entrega, total: v.total, aceitouTermos: true, status: 'novo'
    };
  }
  async function finalizar() {
    if (enviando) return; enviando = true;
    const btn = $('#avancar'); btn.disabled = true; btn.textContent = 'Finalizando…';
    const ped = pedido();
    let pagarUrl = ''; pago = C.pagamento.modo !== 'asaas';
    try {
      if (C.pagamento.modo === 'asaas') {
        if (!C.pagamento.endpoint) throw new Error('O pagamento online ainda não foi ligado.');
        // o cartão vai só nesta chamada para o servidor de pagamento, que repassa ao Asaas; não entra no pedido salvo
        const r = await fetch(C.pagamento.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({}, ped, { cartao: cartao(), titularCep: so($('#cc-cep').value), titularNumero: $('#cc-numend').value.trim() })) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !(j.url || j.pago)) throw new Error(j.erro || 'Não conseguimos aprovar o cartão agora.');
        if (j.pago) { ped.status = 'novo'; ped.assinaturaId = j.id || ''; endRet = j.endereco || ''; }
        else { pagarUrl = j.url; ped.assinaturaId = j.id || ''; ped.pagamentoUrl = j.url; pago = false; }
      }
      if (C.registrarNoFirebase) {
        try {
          await gravar('pedidos', ped.codigo, ped);
          const paes = [ped.pao].concat(ped.pao2 ? [ped.pao2] : []);
          gravar('assinantes', await chaveAssinante(ped.doc, ped.email), { nome: ped.nome, paes }).catch(() => {});   // já existe = cliente que voltou
        } catch (e) { console.error('Pedido não gravado no Firebase', e); if (C.pagamento.modo !== 'asaas') throw new Error('Não conseguimos registrar o pedido agora.'); }
      }
    } catch (e) {
      enviando = false; btn.disabled = false; btn.textContent = 'Finalizar compra';
      erro(`${e.message} Tente de novo em instantes ou chame a gente no WhatsApp.`);
      return;
    }
    limparCartao();
    bvEmail = ped.email; bvEnviado = false; diasOk = false; P.dias = [];
    $('#fim-cod').textContent = ped.codigo;
    try { sessionStorage.setItem('emely-receber', ped.receber); } catch (e) {}
    const pix = ped.pagamento === 'pix';
    if (pagarUrl) {
      $('#fim-pagar').href = pagarUrl; $('#fim-pagar').hidden = false;
      $('#fim-pagar').textContent = pix ? `Pagar ${brl(ped.total)} no Pix` : `Pagar ${brl(ped.total)} no cartão`;
      $('#fim-texto').textContent = pix ? 'Falta só pagar o Pix do primeiro mês. Nos próximos meses a cobrança chega no seu e-mail e celular.' : 'Falta só colocar os dados do cartão. Nos próximos meses a cobrança é automática no mesmo cartão.';
    } else if (C.pagamento.modo === 'asaas') {
      pago = true;
      $('#fim-texto').textContent = `Pagamento aprovado: ${brl(ped.total)} por mês no cartão. ` + textoDias();
    } else {
      $('#fim-texto').textContent = `Total de ${brl(ped.total)} por mês no cartão de crédito. Escolha os dias abaixo e chame a gente no WhatsApp para receber o link de pagamento do primeiro mês.`;
    }
    guardar();
    location.hash = '#concluido';
  }

  /* ---------- depois do pagamento: dias e endereço da retirada ---------- */
  function textoDias() {
    const n = plano() ? plano().vezes : 0, dias = n === 1 ? 'o dia' : 'os dias';
    return C.emailBoasVindas
      ? `Escolha ${dias} abaixo e toque em Confirmar: em seguida você recebe no e-mail as boas-vindas com os dados da assinatura e os termos.`
      : `Escolha ${dias} abaixo, toque em Confirmar e fale com a gente no WhatsApp para concluir.`;
  }
  function posPagamento() {
    $('#pos-pag').hidden = !pago;
    const pl = plano(), n = pl ? pl.vezes : 0, quando = retirada() ? 'retirada' : 'entrega';
    $('#fim-retirada').hidden = !retirada();
    $('#fim-retirada').innerHTML = `<b>Endereço da retirada:</b> ${esc(endRet || C.retirada.enderecoCompleto || `${C.retirada.rua}, ${C.retirada.bairro}, ${C.cidade} (o número vai pelo WhatsApp)`)}`;
    $('#lg-dias').textContent = n === 1 ? `Escolha o dia de ${quando} na semana` : `Escolha ${n} dias de ${quando} na semana`;
    $$('#op-dias input').forEach(i => { i.checked = (P.dias || []).includes(i.value); });
    marcarDias();
  }
  function marcarDias() {
    const pl = plano(), n = pl ? pl.vezes : 0, sel = $$('#op-dias input:checked').map(i => i.value);
    P.dias = sel;
    $$('#op-dias input').forEach(i => { i.disabled = diasOk || (!i.checked && sel.length >= n); });
    $('#dias-ok').disabled = diasOk || sel.length !== n;
    $('#dias-ok').hidden = diasOk;
    $('#dias-msg').style.color = diasOk ? '#1f9d55' : '';
    $('#fim-zap').hidden = pago && !diasOk;   // depois do pagamento, o WhatsApp só aparece com os dias confirmados
    const falta = n - sel.length;
    if (diasOk && !$('#dias-msg').textContent) $('#dias-msg').textContent = 'Confirmado! Agora fale com a gente no WhatsApp para concluir.';
    if (!diasOk) $('#dias-msg').textContent = falta > 0 ? `Falta escolher ${falta} ${falta === 1 ? 'dia' : 'dias'}.` : '';
    let msg = `${C.mensagemWhatsapp}. Pedido ${$('#fim-cod').textContent}.`;
    if (sel.length) msg += ` Dias de ${retirada() ? 'retirada' : 'entrega'}: ${sel.join(', ')}.`;
    $('#fim-zap').href = zap(msg);
  }
  async function salvarDias() {
    const cod = $('#fim-cod').textContent, n = plano() ? plano().vezes : 0;
    if (!cod || cod === '-' || P.dias.length !== n) return;
    enviarBoasVindas(cod);
    if (!C.registrarNoFirebase) return;
    try { await gravar('dias', `${cod}-${Date.now()}`, { codigo: cod, dias: P.dias, receber: P.receber }); } catch (e) { console.error(e); }
  }

  // e-mail de boas-vindas (dados, pães, dias, pagamento e termos): o servidor confere o pagamento e manda uma vez só
  async function enviarBoasVindas(cod) {
    if (!C.emailBoasVindas || bvEnviado || !pago || C.pagamento.modo !== 'asaas' || !C.pagamento.endpoint || !bvEmail) return;
    bvEnviado = true; guardar();
    try {
      const r = await fetch(C.pagamento.endpoint.replace(/\/$/, '') + '/boas-vindas', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codigo: cod, email: bvEmail, dias: P.dias, receber: P.receber }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) $('#dias-msg').textContent = 'Confirmado! Mandamos as boas-vindas para o seu e-mail. Agora fale com a gente no WhatsApp.';
      else if (r.status >= 500 || r.status === 409) { bvEnviado = false; guardar(); }
    } catch (e) { bvEnviado = false; guardar(); }
  }

  /* ---------- troca de pão ---------- */
  const dataISO = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  function minTroca() { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + C.troca.antecedenciaDias); return d; }
  let achado = false, buscaUlt = '';
  async function buscarAssinatura() {
    const d = so($('#t-doc').value), email = $('#t-email').value.trim(), msg = $('#t-busca');
    const chave = d + '|' + email.toLowerCase();
    if (chave === buscaUlt) return;
    achado = false; $('#t-resto').hidden = true; $('#t-nome').value = '';
    msg.style.color = 'var(--mute)';
    $('#t-enviar').hidden = true;
    if (!docOk(d)) { buscaUlt = ''; msg.textContent = 'Digite o CPF ou CNPJ usado na compra.'; return; }
    if (!emailOk(email)) { buscaUlt = ''; msg.textContent = 'Agora confirme o e-mail usado na compra.'; return; }
    buscaUlt = chave;
    if (!C.registrarNoFirebase) {   // enquanto o Firebase não está ligado, não há onde procurar: libera para testes
      achado = true; $('#t-resto').hidden = false; $('#t-enviar').hidden = false; $('#t-nome').readOnly = false;
      msg.style.color = 'var(--mute)'; msg.textContent = 'Modo de teste: a busca da assinatura liga junto com o registro no Firebase.'; return;
    }
    msg.style.color = 'var(--mute)'; msg.textContent = 'Procurando sua assinatura…';
    try {
      const { fs, db } = await firebase();
      const r = await fs.getDoc(fs.doc(db, 'emely', 'assinaturas', 'assinantes', await chaveAssinante(d, email)));
      if (chave !== buscaUlt) return;
      if (!r.exists()) { msg.style.color = 'var(--goi)'; msg.textContent = 'Não encontramos assinatura com esse CPF/CNPJ e e-mail. Confira os dados ou chame a gente no WhatsApp.'; return; }
      const a = r.data();
      achado = true; $('#t-nome').value = a.nome || ''; $('#t-resto').hidden = false; $('#t-enviar').hidden = false;
      const meus = (a.paes || []).filter(id => C.paes.some(p => p.id === id));
      if (meus.length) $('#t-sai').innerHTML = meus.map(id => `<option value="${esc(id)}">${esc(pao(id).nome)}</option>`).join('');
      travarNovo();
      msg.style.color = 'var(--ok)';
      msg.textContent = `Assinatura encontrada. Olá, ${(a.nome || '').split(' ')[0]}!` + (meus.length ? ` Seus pães hoje: ${meus.map(id => pao(id).nome).join(' e ')}. Escolha abaixo qual quer trocar.` : '');
    } catch (e) { console.error(e); buscaUlt = ''; msg.style.color = 'var(--goi)'; msg.textContent = 'Não conseguimos procurar agora. Tente de novo em instantes.'; }
  }
  function travarNovo() {   // o pão que sai não aparece como opção de novo pão
    const sai = $('#t-sai').value;
    $$('input[name=t-pao]').forEach(r => { r.disabled = r.value === sai; if (r.disabled) r.checked = false; });
    if (!document.querySelector('input[name=t-pao]:checked')) { const r = document.querySelector('input[name=t-pao]:not(:disabled)'); if (r) r.checked = true; }
  }
  async function pedirTroca(ev) {
    ev.preventDefault();
    const er = t => { $('#t-erro').textContent = t; return false; };
    er('');
    const nome = $('#t-nome').value.trim(), d = so($('#t-doc').value), data = $('#t-data').value;
    const novo = document.querySelector('input[name=t-pao]:checked');
    if (!docOk(d)) return er('Confira o CPF ou CNPJ da assinatura.');
    if (!achado) return er('Primeiro encontre a sua assinatura com o CPF ou CNPJ e o e-mail.');
    if (!data) return er('Escolha a data.');
    if (data < dataISO(minTroca())) return er(`A troca precisa de ${C.troca.antecedenciaDias} dias de antecedência: a partir de ${minTroca().toLocaleDateString('pt-BR')}.`);
    if (!novo) return er('Escolha o novo pão.');
    const agora = new Date(), mes = `${agora.getUTCFullYear()}-${agora.getUTCMonth() + 1}`;
    const id = `${d}-${mes}`, chaveLocal = 'emely-troca-' + id;
    if (localStorage.getItem(chaveLocal)) return er('Você já pediu uma troca este mês. A próxima pode ser no mês que vem.');
    const sai = $('#t-sai').value;
    if (!sai) return er('Escolha qual pão vai sair.');
    if (sai === novo.value) return er('O novo pão é igual ao que sai. Escolha outro.');
    const pa = pao(novo.value), paSai = pao(sai), dataBR = data.split('-').reverse().join('/');
    const btn = $('#t-enviar'); btn.disabled = true;
    try {
      if (C.registrarNoFirebase) await gravar('trocas', id, { nome, doc: d, mes, sai: paSai.id, saiNome: paSai.nome, pao: pa.id, paoNome: pa.nome, aPartirDe: data });
    } catch (e) {
      btn.disabled = false;
      const negado = e && e.code === 'permission-denied';
      $('#t-erro').innerHTML = (negado ? 'Já existe um pedido de troca para essa assinatura neste mês (vale 1 por mês).' : 'Não conseguimos registrar agora.') +
        ` Se precisar, <a class="lk" target="_blank" rel="noopener" href="${zap(`Olá, sou ${nome} e quero falar sobre a troca do meu pão.`)}">fale no WhatsApp</a>.`;
      return;
    }
    try { localStorage.setItem(chaveLocal, '1'); } catch (e) {}
    btn.disabled = false;
    const msg = `Olá, sou ${nome} e pedi a troca do meu pão da assinatura: sai ${paSai.nome}, entra ${pa.nome}, a partir de ${dataBR}.`;
    fimTroca(msg, `Sai ${paSai.nome}, entra ${pa.nome}, a partir de ${dataBR}. Para confirmar, envie a mensagem no WhatsApp.`);
  }
  function fimTroca(msg, texto) {
    $('#t-fim-texto').textContent = texto;
    $('#t-zap').href = zap(msg);
    $('#form-troca').hidden = true; $('#t-fim').hidden = false; scrollTo(0, 0);
  }
  function trocaTeste() {   // modo de teste: pede a troca sem CPF nem conferências e não grava nada
    const nome = $('#t-nome').value.trim() || 'Cliente teste';
    const novo = document.querySelector('input[name=t-pao]:checked') || document.querySelector('input[name=t-pao]');
    const pa = pao(novo.value), paSai = pao($('#t-sai').value) || C.paes.find(p => p.id !== pa.id) || pa;
    const data = $('#t-data').value || dataISO(minTroca()), dataBR = data.split('-').reverse().join('/');
    fimTroca(`Olá, sou ${nome} e pedi a troca do meu pão da assinatura: sai ${paSai.nome}, entra ${pa.nome}, a partir de ${dataBR}.`,
      `Sai ${paSai.nome}, entra ${pa.nome}, a partir de ${dataBR}. Para confirmar, envie a mensagem no WhatsApp. (modo de teste)`);
  }

  /* ---------- eventos ---------- */
  function ligar() {
    addEventListener('hashchange', rota);
    document.addEventListener('input', () => guardar());
    document.addEventListener('change', () => setTimeout(guardar, 0));
    $('#lista-planos').addEventListener('click', e => { const b = e.target.closest('[data-assinar]'); if (b) irCheckout(b.dataset.assinar); });
    mascarar($('#doc'), mascDoc); mascarar($('#docResp'), mascCpf); mascarar($('#celular'), mascCel); mascarar($('#cep'), mascCep);
    mascarar($('#t-doc'), mascDoc);
    mascarar($('#cc-num'), v => so(v).slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 '));
    // cartão: avisa na hora, quando o cliente sai do campo (também no modo de teste)
    const avisoCampo = (el, msg) => {
      let p = el.parentElement.querySelector('.erro-campo');
      if (!p) { p = document.createElement('span'); p.className = 'erro erro-campo'; el.after(p); }
      p.textContent = msg; if (msg) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
    };
    const conferir = {
      '#cc-num': el => luhn(so(el.value)) ? '' : 'Número do cartão inválido. Confira os números.',
      '#cc-nome': el => el.value.trim().split(/\s+/).length >= 2 ? '' : 'Escreva o nome como está no cartão.',
      '#cc-val': el => { const v = so(el.value); return validadeOk(v.slice(0, 2), v.length > 2 ? '20' + v.slice(2, 4) : '') ? '' : 'Validade inválida ou vencida (MM/AA).'; },
      '#cc-cvv': el => /^\d{3,4}$/.test(so(el.value)) ? '' : 'CVV inválido (3 ou 4 números no verso).'
    };
    Object.entries(conferir).forEach(([s, f]) => {
      const el = $(s);
      el.addEventListener('blur', () => { if (el.value.trim()) avisoCampo(el, f(el)); });
      el.addEventListener('input', () => { if (el.parentElement.querySelector('.erro-campo')?.textContent && !f(el)) avisoCampo(el, ''); });
    });
    mascarar($('#cc-val'), v => so(v).slice(0, 4).replace(/(\d{2})(\d)/, '$1/$2'));
    mascarar($('#cc-cvv'), v => so(v).slice(0, 4));
    mascarar($('#cc-cep'), mascCep);
    $('#doc').addEventListener('input', () => { $('#box-resp').hidden = so($('#doc').value).length <= 11; });
    $('#cep').addEventListener('input', () => { if (so($('#cep').value).length === 8) buscarCep(); else { cepFora = false; cepUltimo = ''; } });
    $('#bairro').addEventListener('change', () => { $('#box-outro').hidden = $('#bairro').value !== '__outro'; erro(''); resumo(); });
    $('#bairroOutro').addEventListener('input', resumo);
    $('#op-planos').addEventListener('change', e => { P.plano = e.target.value; planoAberto = false; mostrarPlano(); rotulosPao(); erro(''); resumo(); guardar(); });
    $('#plano-trocar').addEventListener('click', () => { planoAberto = true; mostrarPlano(); const r = document.querySelector('input[name=plano]:checked') || $('#op-planos input'); if (r) r.focus(); });
    $('#op-paes').addEventListener('change', e => { P.pao = e.target.value; erro(''); resumo(); });
    $('#op-paes2').addEventListener('change', e => { P.pao2 = e.target.value; erro(''); resumo(); });
    $('#op-dias').addEventListener('change', () => { marcarDias(); guardar(); });
    $('#dias-ok').addEventListener('click', () => {
      const n = plano() ? plano().vezes : 0;
      if (P.dias.length !== n) return;
      diasOk = true; marcarDias(); guardar(); salvarDias();
      $('#dias-msg').textContent = 'Confirmado! Agora fale com a gente no WhatsApp para concluir.';
    });
    $('#op-receber').addEventListener('change', e => { P.receber = e.target.value; mostrarReceber(); erro(''); resumo(); });
    $('#op-tipos').addEventListener('change', e => { P.tipos = +e.target.value; rotulosPao(); erro(''); resumo(); });
        $$('#form input').forEach(i => i.addEventListener('input', () => i.removeAttribute('aria-invalid')));
    $('#aceite').addEventListener('change', () => { $('#aceite').removeAttribute('aria-invalid'); erro(''); });
    $('#aceite-priv').addEventListener('change', () => { $('#aceite-priv').removeAttribute('aria-invalid'); erro(''); });
    $('#form').addEventListener('submit', e => {
      e.preventDefault();
      if (!validar(etapa)) return;
      if (etapa === 1) salvarContato();
      if (etapa < 3) { mostrarEtapa(etapa + 1); $('#v-checkout').scrollIntoView({ block: 'start' }); const f = $(`[data-etapa="${etapa}"] input:not([disabled])`); if (f && etapa === 2) f.focus(); }
      else finalizar();
    });
    $('#voltar').addEventListener('click', () => { if (etapa > 1) mostrarEtapa(etapa - 1); else location.hash = '#planos'; });
    const dlg = $('#dlg-termos');
    [$('#ver-termos'), $('#ver-termos2')].forEach(b => b.addEventListener('click', () => dlg.showModal()));
    $('#fechar-termos').addEventListener('click', () => dlg.close());
    [$('#ver-priv'), $('#ver-priv2')].forEach(b => b.addEventListener('click', () => $('#dlg-priv').showModal()));
    $('#fechar-priv').addEventListener('click', () => $('#dlg-priv').close());
    $('#t-data').min = dataISO(minTroca());
    $('#form-troca').addEventListener('submit', pedirTroca);
    $('#t-sai').addEventListener('change', travarNovo);
    ['#t-doc', '#t-email'].forEach(s => { $(s).addEventListener('change', buscarAssinatura); $(s).addEventListener('blur', buscarAssinatura); });
    // passo 1: só o CPF/CNPJ; com ele válido aparece o e-mail (sem dizer se há cadastro, para não revelar quem é cliente)
    $('#t-doc').addEventListener('input', () => {
      const ok = docOk($('#t-doc').value), box = $('#box-t-email'), abriu = box.hidden && ok;
      box.hidden = !ok;
      if (!ok) { $('#t-resto').hidden = true; $('#t-enviar').hidden = true; achado = false; buscaUlt = ''; $('#t-busca').style.color = 'var(--mute)'; $('#t-busca').textContent = 'Digite o CPF ou CNPJ usado na compra.'; return; }
      if (abriu) { $('#t-busca').textContent = 'Agora confirme o e-mail usado na compra.'; $('#t-email').focus(); }
      buscarAssinatura();
    });
    $('#t-email').addEventListener('input', () => { if (emailOk($('#t-email').value)) buscarAssinatura(); });
  }

  fetch('config.json?v=' + Date.now()).then(r => r.json()).then(cfg => {
    C = cfg; montar(); ligar(); restaurar(); travarEntrega(); mostrarReceber(); rota();
  }).catch(e => { console.error(e); document.body.insertAdjacentHTML('afterbegin', '<p class="prep">Não conseguimos carregar a página. Atualize em instantes.</p>'); });
})();
