const STORAGE_KEY = 'acai_nobre_db_v1';

const DEFAULT_DB = {
  auth: { user: 'admin', pass: '1234' },
  config: {
    nome: 'Açaí Nobre',
    slogan: 'Raiz como tem que ser',
    precos: {
      popular: 1200,
      medio: 1500,
      grosso: 2000,
      farinhaBraganca: 1200,
      farinhaComum: 800
    }
  },
  producoes: [],
  pedidos: [],
  clientes: [],
  contas: [],
  estoque: [
    { id: 'p1', nome: 'Açaí Popular', cat: 'Açaí', qtd: 0, un: 'L', min: 20, custo: 1200 },
    { id: 'p2', nome: 'Açaí Médio', cat: 'Açaí', qtd: 0, un: 'L', min: 20, custo: 1500 },
    { id: 'p3', nome: 'Açaí Grosso', cat: 'Açaí', qtd: 0, un: 'L', min: 20, custo: 2000 },
    { id: 'p4', nome: 'Farinha de Bragança', cat: 'Farinha', qtd: 0, un: 'kg', min: 10, custo: 1200 },
    { id: 'p5', nome: 'Farinha comum', cat: 'Farinha', qtd: 0, un: 'kg', min: 10, custo: 800 }
  ],
  agenda: [],
  auditoria: []
};

let db = loadDb();
let currentView = 'dashboard';

function loadDb() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_DB);
    return { ...structuredClone(DEFAULT_DB), ...JSON.parse(raw) };
  } catch {
    return structuredClone(DEFAULT_DB);
  }
}

function saveDb(acao = 'Atualização') {
  db.auditoria.unshift({ data: new Date().toISOString(), acao });
  db.auditoria = db.auditoria.slice(0, 200);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

function fmtBRL(centavos) {
  return ((centavos || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function calcProducao(p) {
  const custoTelas = p.telas * p.valorTelaCent;
  const litros = Number(p.litros || 0);
  const vendidos = Number(p.vendidos || 0);
  const receitaPotencial = Math.round(litros * p.precoLitroCent);
  const receitaVendida = Math.round(vendidos * p.precoLitroCent);
  const custoTotal = custoTelas + Number(p.despesaExtraCent || 0);
  const lucroBruto = receitaVendida - custoTelas;
  const lucroLiquido = receitaVendida - custoTotal;
  const lucroPorTela = p.telas ? Math.round(lucroLiquido / p.telas) : 0;
  const rendimentoPorTela = p.telas ? (litros / p.telas).toFixed(2) : '0.00';
  const margemPct = receitaVendida ? ((lucroLiquido / receitaVendida) * 100).toFixed(1) : '0.0';
  return {
    custoTelas,
    receitaPotencial,
    receitaVendida,
    lucroBruto,
    lucroLiquido,
    lucroPorTela,
    rendimentoPorTela,
    margemPct
  };
}

function setView(view) {
  currentView = view;
  document.getElementById('view-title').textContent = view.toUpperCase();
  document.querySelectorAll('[data-view]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
  renderView();
}

function renderView() {
  const el = document.getElementById('view-container');
  const totalVendas = db.pedidos.filter((o) => o.status === 'Entregue').reduce((s, o) => s + o.totalCent, 0);
  const pendentes = db.contas.filter((c) => !c.paga).reduce((s, c) => s + c.valorCent, 0);
  const baixoEstoque = db.estoque.filter((i) => i.qtd <= i.min);

  if (currentView === 'dashboard') {
    el.innerHTML = `
      <div class="grid-kpis">
        <div class="card"><div class="muted">Vendas Entregues</div><div class="kpi-val">${fmtBRL(totalVendas)}</div></div>
        <div class="card"><div class="muted">Contas a Pagar</div><div class="kpi-val">${fmtBRL(pendentes)}</div></div>
        <div class="card"><div class="muted">Clientes</div><div class="kpi-val">${db.clientes.length}</div></div>
        <div class="card"><div class="muted">Estoque Baixo</div><div class="kpi-val">${baixoEstoque.length}</div></div>
      </div>
      <div class="card">
        <h3>Alertas de Reposição</h3>
        ${baixoEstoque.length ? baixoEstoque.map((i) => `<p>• ${i.nome}:${i.qtd} ${i.un} (mín. ${i.min})</p>`).join('') : '<p class="muted">Sem itens críticos.</p>'}
      </div>`;
    return;
  }

  if (currentView === 'producao') {
    const rows = db.producoes.map((p) => {
      const m = calcProducao(p);
      return `<tr><td>${p.data}</td><td>${p.telas}</td><td>${p.litros}L</td><td>${m.rendimentoPorTela} L/tela</td><td>${fmtBRL(m.lucroLiquido)}</td><td>${m.margemPct}%</td></tr>`;
    }).join('');
    el.innerHTML = `
      <form id="form-prod" class="card">
        <h3>Nova Produção de Tela</h3>
        <div class="grid-kpis">
          <label>Data <input type="date" name="data" required /></label>
          <label>Qtd. Telas <input type="number" name="telas" min="1" required /></label>
          <label>Valor/Tela (R$) <input type="number" step="0.01" name="valorTela" required /></label>
          <label>Litros Produzidos <input type="number" step="0.1" name="litros" required /></label>
          <label>Litros Vendidos <input type="number" step="0.1" name="vendidos" required /></label>
          <label>Preço/Litro (R$) <input type="number" step="0.01" name="precoLitro" value="15.00" required /></label>
          <label>Despesa Extra (R$) <input type="number" step="0.01" name="extra" value="0" /></label>
        </div>
        <button class="btn-primary" type="submit">Salvar Produção</button>
      </form>
      <div class="card table-wrap"><table><thead><tr><th>Data</th><th>Telas</th><th>Litros</th><th>Rend.</th><th>Lucro</th><th>Margem</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    document.getElementById('form-prod').onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      db.producoes.unshift({
        data: f.get('data'),
        telas: Number(f.get('telas')),
        valorTelaCent: Math.round(Number(f.get('valorTela')) * 100),
        litros: Number(f.get('litros')),
        vendidos: Number(f.get('vendidos')),
        precoLitroCent: Math.round(Number(f.get('precoLitro')) * 100),
        despesaExtraCent: Math.round(Number(f.get('extra')) * 100)
      });
      saveDb('Nova produção');
      renderView();
    };
    return;
  }

  if (currentView === 'relatorios') {
    el.innerHTML = `
      <div class="card">
        <h3>Backup e Exportação</h3>
        <button id="btn-export" class="btn-green">Baixar Backup JSON</button>
        <label style="margin-top:12px;">Restaurar Backup JSON <input type="file" id="file-import" accept=".json" /></label>
      </div>`;
    document.getElementById('btn-export').onclick = () => {
      const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `acai-nobre-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    };
    document.getElementById('file-import').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      db = JSON.parse(await file.text());
      saveDb('Restauração de backup');
      renderView();
    };
    return;
  }

  el.innerHTML = `<div class="card"><p class="muted">Módulo <strong>${currentView}</strong> pronto para expansão com os mesmos dados persistentes em <code>localStorage</code>.</p></div>`;
}

document.getElementById('login-form').onsubmit = (e) => {
  e.preventDefault();
  const u = document.getElementById('login-user').value.trim();
  const p = document.getElementById('login-pass').value;
  if (u === db.auth.user && p === db.auth.pass) {
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    setView('dashboard');
  } else {
    document.getElementById('login-error').textContent = 'Credenciais inválidas.';
  }
};

document.querySelectorAll('[data-view]').forEach((btn) => {
  btn.onclick = () => setView(btn.dataset.view);
});
document.getElementById('btn-logout').onclick = () => location.reload();
document.getElementById('btn-quick-sale').onclick = () => setView('vendas');
