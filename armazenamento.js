/* Emely Pães e Doces: onde os dados ficam salvos.
   Igual ao Plann-C: login com e-mail e senha e dados no Firebase (Firestore),
   para a Emely e o Neto verem os mesmos dados em qualquer aparelho.
   Se o Firebase não carregar (sem internet na primeira vez), usa o modo local do navegador.
   Este arquivo imita a parte do banco do Claude que o app usa, então o resto do app não muda. */
(function () {
  const FB_VER = '10.12.0';
  const firebaseConfig = {
    apiKey: 'AIzaSyCdLPPg0DNm99j5sL02QGONqa_LQZ4Ns7M',
    authDomain: 'financial-planner-e90e2.firebaseapp.com',
    projectId: 'financial-planner-e90e2',
    storageBucket: 'financial-planner-e90e2.firebasestorage.app',
    messagingSenderId: '313457678965',
    appId: '1:313457678965:web:3d2059b93cc7cabf59f63c'
  };
  const RAIZ = ['emely', 'negocio'];           // tudo fica em emely/negocio/<coleção>/<id>
  const COLECOES = ['ingredientes', 'receitas', 'estoque', 'prontos', 'producoes', 'store'];
  const SEM_ACESSO = 'Esta conta ainda não tem acesso aos dados da Emely. Peça ao Neto para liberar o seu e-mail.';

  const $ = s => document.querySelector(s);
  const clone = v => v === undefined ? v : JSON.parse(JSON.stringify(v));
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const aviso = t => { const m = $('#msg'); if (m) { m.textContent = t; m.hidden = !t; } };

  /* ---------- Modo local (reserva) ---------- */
  function criarLocal() {
    const KEY = 'emely-db', listeners = new Set();
    let data;
    const save = (n = true) => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { aviso('O armazenamento do navegador está cheio.'); } if (n) listeners.forEach(l => l()); };
    try { data = JSON.parse(localStorage.getItem(KEY)); } catch (e) { data = null; }
    if (!data || typeof data !== 'object') { data = clone(window.EMELY_DADOS_INICIAIS || {}); save(false); }
    const col = c => (data[c] = data[c] || {});
    const docRef = (c, id) => ({
      id,
      async get() { const v = (data[c] || {})[id]; return { id, exists: v !== undefined, data: () => clone(v) }; },
      async set(v) { col(c)[id] = clone(v); save(); },
      async update(v) { col(c)[id] = Object.assign({}, col(c)[id], clone(v)); save(); },
      async delete() { if (data[c]) delete data[c][id]; save(); }
    });
    function query(c, ord, lim) {
      const snap = () => {
        let docs = Object.entries(data[c] || {}).map(([id, v]) => ({ id, data: () => clone(v) }));
        if (ord) { const [f, d] = ord; docs.sort((a, b) => { const x = a.data()[f], y = b.data()[f]; return (x > y ? 1 : x < y ? -1 : 0) * (d === 'desc' ? -1 : 1); }); }
        if (lim) docs = docs.slice(0, lim);
        return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } };
      };
      return {
        orderBy: (f, d) => query(c, [f, d], lim), limit: n => query(c, ord, n),
        async get() { return snap(); },
        onSnapshot(cb) { const l = () => { try { cb(snap()); } catch (e) { console.error(e); } }; listeners.add(l); setTimeout(l, 0); return () => listeners.delete(l); }
      };
    }
    addEventListener('storage', e => { if (e.key === KEY) { try { data = JSON.parse(e.newValue) || {}; } catch (x) {} listeners.forEach(l => l()); } });
    return {
      modo: 'local',
      collection(c) { return Object.assign(query(c), { doc: id => docRef(c, id || newId()), async add(v) { const id = newId(); col(c)[id] = clone(v); save(); return docRef(c, id); } }); },
      doc(p) { const i = p.indexOf('/'); return docRef(p.slice(0, i), p.slice(i + 1)); },
      async exportar() { return clone(data); },
      async importar(d) { data = clone(d); save(); }
    };
  }

  /* ---------- Firebase ---------- */
  let F, fs, auth, A;
  async function carregarFirebase() {
    const base = `https://www.gstatic.com/firebasejs/${FB_VER}/`;
    const [app, authM, fsM] = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]);
    const a = app.initializeApp(firebaseConfig, 'emely');
    A = authM; F = fsM; auth = authM.getAuth(a);
    let cache;
    try { cache = fsM.persistentLocalCache({ tabManager: fsM.persistentMultipleTabManager() }); } catch (e) { cache = undefined; }
    fs = fsM.initializeFirestore(a, cache ? { localCache: cache, ignoreUndefinedProperties: true } : { ignoreUndefinedProperties: true });
  }
  const colRef = c => F.collection(fs, ...RAIZ, c);
  const wrapSnap = s => ({ docs: s.docs.map(d => ({ id: d.id, data: () => d.data() })), size: s.size, empty: s.empty, metadata: s.metadata });
  const negado = e => e && (e.code === 'permission-denied' || e.code === 'unauthenticated');
  function erroBanco(e) { console.error(e); if (negado(e)) aviso(SEM_ACESSO); throw e; }
  function criarFirebase() {
    const docRef = (c, id) => {
      const r = F.doc(fs, ...RAIZ, c, id);
      return {
        id,
        async get() { const s = await F.getDoc(r).catch(erroBanco); return { id, exists: s.exists(), data: () => s.data() }; },
        set: v => F.setDoc(r, clone(v)).catch(erroBanco),
        update: v => F.updateDoc(r, clone(v)).catch(erroBanco),
        delete: () => F.deleteDoc(r).catch(erroBanco)
      };
    };
    function query(c, ord, lim) {
      const q = () => { const p = []; if (ord) p.push(F.orderBy(ord[0], ord[1] || 'asc')); if (lim) p.push(F.limit(lim)); return F.query(colRef(c), ...p); };
      return {
        orderBy: (f, d) => query(c, [f, d], lim), limit: n => query(c, ord, n),
        async get() { return wrapSnap(await F.getDocs(q()).catch(erroBanco)); },
        onSnapshot(cb, err) {
          return F.onSnapshot(q(), { includeMetadataChanges: true }, s => cb(wrapSnap(s)), e => { if (negado(e)) aviso(SEM_ACESSO); else if (err) err(e); });
        }
      };
    }
    return {
      modo: 'nuvem',
      collection(c) { return Object.assign(query(c), { doc: id => docRef(c, id || newId()), async add(v) { const r = await F.addDoc(colRef(c), clone(v)).catch(erroBanco); return docRef(c, r.id); } }); },
      doc(p) { const i = p.indexOf('/'); return docRef(p.slice(0, i), p.slice(i + 1)); },
      async exportar() {
        const out = {};
        for (const c of COLECOES) { const s = await F.getDocs(colRef(c)); if (!s.empty) { out[c] = {}; s.docs.forEach(d => out[c][d.id] = d.data()); } }
        return out;
      },
      async importar(d) {
        for (const c of COLECOES) {
          const atual = await F.getDocs(colRef(c));
          let b = F.writeBatch(fs), n = 0;
          const flush = async () => { if (n) { await b.commit(); b = F.writeBatch(fs); n = 0; } };
          for (const x of atual.docs) if (!(d[c] && x.id in d[c])) { b.delete(x.ref); if (++n >= 400) await flush(); }
          for (const [id, v] of Object.entries(d[c] || {})) { b.set(F.doc(fs, ...RAIZ, c, id), v); if (++n >= 400) await flush(); }
          await flush();
        }
      }
    };
  }
  async function semearSeVazio(db) {
    try {
      const [i, r] = await Promise.all([F.getDocs(F.query(colRef('ingredientes'), F.limit(1))), F.getDocs(F.query(colRef('receitas'), F.limit(1)))]);
      if (i.empty && r.empty && window.EMELY_DADOS_INICIAIS) await db.importar(window.EMELY_DADOS_INICIAIS);
    } catch (e) { if (negado(e)) aviso(SEM_ACESSO); }
  }

  /* ---------- Tela de login ---------- */
  function telaLogin() {
    return new Promise(resolve => {
      const box = document.createElement('div');
      box.id = 'login';
      box.innerHTML = `<form class="login-card" autocomplete="on">
        <h1>Emely Pães e Doces</h1>
        <p class="sub" id="lg-sub">Entre com seu e-mail e senha.</p>
        <label>E-mail<input type="email" id="lg-email" autocomplete="username" required></label>
        <label>Senha<input type="password" id="lg-pass" autocomplete="current-password" required minlength="6"></label>
        <label id="lg-p2w" hidden>Repita a senha<input type="password" id="lg-pass2" autocomplete="new-password" minlength="6"></label>
        <button class="btn" id="lg-ok" type="submit">Entrar</button>
        <p class="note" id="lg-msg" aria-live="polite"></p>
        <div class="bar"><button type="button" class="btn ghost" id="lg-mode">Criar conta</button><button type="button" class="btn ghost" id="lg-reset">Esqueci a senha</button></div>
      </form>`;
      document.body.append(box);
      let criando = false;
      const msgL = t => $('#lg-msg').textContent = t;
      const erro = e => ({ 'auth/invalid-credential': 'E-mail ou senha incorretos.', 'auth/wrong-password': 'E-mail ou senha incorretos.', 'auth/user-not-found': 'E-mail ou senha incorretos.', 'auth/invalid-email': 'E-mail inválido.', 'auth/email-already-in-use': 'Já existe uma conta com esse e-mail. Use Entrar.', 'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.', 'auth/too-many-requests': 'Muitas tentativas. Espere alguns minutos.', 'auth/network-request-failed': 'Sem internet. Tente de novo.' }[e.code] || 'Não foi possível entrar agora. Tente de novo.');
      $('#lg-mode').onclick = () => { criando = !criando; $('#lg-p2w').hidden = !criando; $('#lg-ok').textContent = criando ? 'Criar conta' : 'Entrar'; $('#lg-mode').textContent = criando ? 'Já tenho conta' : 'Criar conta'; $('#lg-sub').textContent = criando ? 'Crie sua conta. Depois o Neto libera o acesso aos dados.' : 'Entre com seu e-mail e senha.'; msgL(''); };
      $('#lg-reset').onclick = async () => { const em = $('#lg-email').value.trim(); if (!em) { msgL('Digite seu e-mail acima e toque de novo em "Esqueci a senha".'); return; } try { await A.sendPasswordResetEmail(auth, em); msgL('Enviamos um e-mail para trocar a senha. Confira também o spam.'); } catch (e) { msgL(erro(e)); } };
      box.querySelector('form').onsubmit = async ev => {
        ev.preventDefault();
        const em = $('#lg-email').value.trim(), pw = $('#lg-pass').value;
        if (criando && pw !== $('#lg-pass2').value) { msgL('As senhas não são iguais.'); return; }
        msgL(criando ? 'Criando sua conta…' : 'Entrando…');
        try { criando ? await A.createUserWithEmailAndPassword(auth, em, pw) : await A.signInWithEmailAndPassword(auth, em, pw); }
        catch (e) { msgL(erro(e)); }
      };
      const off = A.onAuthStateChanged(auth, u => { if (u) { off(); box.remove(); resolve(u); } });
    });
  }

  /* ---------- Início ---------- */
  let usuario = null;
  const pronto = (async () => {
    try {
      await Promise.race([carregarFirebase(), new Promise((_, r) => setTimeout(() => r(new Error('tempo')), 10000))]);
    } catch (e) {
      console.warn('Firebase indisponível, usando modo local', e);
      aviso('Sem conexão com a nuvem: os dados desta visita ficam só neste aparelho.');
      return criarLocal();
    }
    const u0 = await new Promise(r => { const off = A.onAuthStateChanged(auth, u => { off(); r(u); }); });
    usuario = u0 || await telaLogin();
    const db = criarFirebase();
    await semearSeVazio(db);
    return db;
  })();

  window.claude = window.claude || {};
  window.claude.use = async name => { if (name === 'db') return pronto; throw new Error('indisponível'); };

  /* ---------- Conta e cópia de segurança ---------- */
  window.EMELY_CONTA = {
    pronto,
    email: () => usuario && usuario.email,
    async sair() { if (auth) { await A.signOut(auth); location.reload(); } }
  };
  window.EMELY_BACKUP = {
    async baixar() {
      const db = await pronto;
      const tudo = { app: 'emely-paes-e-doces', versao: 1, em: new Date().toISOString(), db: await db.exportar(), plano: localStorage.getItem('plan-emely') };
      const blob = new Blob([JSON.stringify(tudo, null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'emely-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      localStorage.setItem('emely-ultimo-backup', new Date().toISOString());
    },
    async restaurar(file) {
      const tudo = JSON.parse(await file.text());
      if (!tudo || tudo.app !== 'emely-paes-e-doces' || typeof tudo.db !== 'object') throw new Error('arquivo inválido');
      const db = await pronto;
      await db.importar(tudo.db);
      if (tudo.plano) localStorage.setItem('plan-emely', tudo.plano);
      location.reload();
    }
  };
})();
