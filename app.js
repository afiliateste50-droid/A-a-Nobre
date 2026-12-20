const LOCAL_KEY = 'acai_nobre_v2_data';
const cfg = window.ACAI_CONFIG || { SUPABASE_URL: '', SUPABASE_ANON_KEY: '', UNIDADES_PADRAO: ['Barcarena', 'Belém', 'Bragança'] };

const hasSupabase = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase);
const sb = hasSupabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;

let mode = hasSupabase ? 'cloud' : 'local';
let currentUser = null;
let currentView = 'dashboard';
let selectedUnit = 'TODAS';
let activeChart = null;

const emptyState = () => ({
  unidades: (cfg.UNIDADES_PADRAO || ['Barcarena']).map((nome) => ({ id: nome, nome })),
  producoes: [],
  pedidos: [],
  clientes: [],
  contas: [],
  estoque: [
    { id: 'est-pop', unidade: 'Barcarena', nome: 'Açaí Popular', categoria: 'Açaí', un: 'L', qtd: 0, min: 20, custoCent: 1200, precoCent: 1200 },
    { id: 'est-med', unidade: 'Barcarena', nome: 'Açaí Médio', categoria: 'Açaí', un: 'L', qtd: 0, min: 20, custoCent: 1500, precoCent: 1500 },
    { id: 'est-gro', unidade: 'Barcarena', nome: 'Açaí Grosso', categoria: 'Açaí', un: 'L', qtd: 0, min: 20, custoCent: 2000, precoCent: 2000 },
    { id: 'est-fb', unidade: 'Barcarena', nome: 'Farinha de Bragança', categoria: 'Farinha', un: 'kg', qtd: 0, min: 10, custoCent: 1200, precoCent: 1600 },
    { id: 'est-fc', unidade: 'Barcarena', nome: 'Farinha Comum', categoria: 'Farinha', un: 'kg', qtd: 0, min: 10, custoCent: 800, precoCent: 1200 },
    { id: 'est-emb', unidade: 'Barcarena', nome: 'Embalagens / Potes', categoria: 'Embalagem', un: 'un', qtd: 0, min: 50, custoCent: 80, precoCent: 0 },
    { id: 'est-sac', unidade: 'Barcarena', nome: 'Sacolas', categoria: 'Embalagem', un: 'un', qtd: 0, min: 100, custoCent: 20, precoCent: 0 }
  ],
  movimentacoes: [],
  agenda: []
});

let db = loadLocal();

function loadLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? { ...emptyState(), ...JSON.parse(raw) } : emptyState();
  } catch {
    return emptyState();
  }
}

function saveLocal() {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(db));
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function fmtBRL(cent) {
  return ((cent || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function toCent(v) {
  return Math.round(Number(v || 0) * 100);
}

function todayStr(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function filterByUnit(arr) {
  if (selectedUnit === 'TODAS') return arr;
  return arr.filter((x) => (x.unidade || 'Barcarena') === selectedUnit);
}

function targetUnit() {
  return selectedUnit === 'TODAS' ? 'Barcarena' : selectedUnit;
}

// ===== CÁLCULOS AUDITADOS =====
function calcProducao(p) {
  const litrosBrutos = Number(p.litrosPopular || 0) + Number(p.litrosMedio || 0) + Number(p.litrosGrosso || 0);
  const perdas = Number(p.perdas || 0);
  const litrosLiquidos = Math.max(0, litrosBrutos - perdas);
  const custoTotalCent = Math.round(Number(p.qtdTelas || 0) * Number(p.custoTelaCent || 0));
  const custoPorLitroCent = litrosLiquidos > 0 ? Math.round(custoTotalCent / litrosLiquidos) : 0;
  const receitaPotencialCent = Math.round(litrosLiquidos * Number(p.precoLitroCent || 0));
  const lucroBrutoPotencialCent = receitaPotencialCent - custoTotalCent;
  const margemPct = receitaPotencialCent > 0 ? ((lucroBrutoPotencialCent / receitaPotencialCent) * 100) : 0;
  const rendimentoPorTela = Number(p.qtdTelas || 0) > 0 ? litrosLiquidos / Number(p.qtdTelas) : 0;
  return { litrosBrutos, litrosLiquidos, custoTotalCent, custoPorLitroCent, receitaPotencialCent, lucroBrutoPotencialCent, margemPct, rendimentoPorTela };
}

function calcFinanceiro() {
  const pedidos = filterByUnit(db.pedidos).filter((p) => p.statusEntrega !== 'Cancelado');
  const contas = filterByUnit(db.contas).filter((c) => c.status !== 'Cancelada');
  const prod = filterByUnit(db.producoes);

  const hoje = todayStr(0);
  const ontem = todayStr(-1);
  const mesAtual = hoje.slice(0, 7);
  const dMesPass = new Date();
  dMesPass.setMonth(dMesPass.getMonth() - 1);
  const mesPassado = dMesPass.toISOString().slice(0, 7);

  const sumPedidos = (fn) => pedidos.filter(fn).reduce((s, p) => s + Number(p.totalCent || 0), 0);
  const sumContasPagas = (fn) => contas.filter((c) => c.status === 'Paga' && fn(c)).reduce((s, c) => s + Number(c.valorCent || 0), 0);

  const fatHoje = sumPedidos((p) => (p.data || '').slice(0, 10) === hoje);
  const fatOntem = sumPedidos((p) => (p.data || '').slice(0, 10) === ontem);
  const fatMes = sumPedidos((p) => (p.data || '').slice(0, 7) === mesAtual);
  const fatMesPass = sumPedidos((p) => (p.data || '').slice(0, 7) === mesPassado);

  const despMes = sumContasPagas((c) => (c.dataPagamento || c.vencimento || '').slice(0, 7) === mesAtual);
  const despMesPass = sumContasPagas((c) => (c.dataPagamento || c.vencimento || '').slice(0, 7) === mesPassado);
  const custoProdMes = prod.filter((p) => (p.data || '').slice(0, 7) === mesAtual).reduce((s, p) => s + calcProducao(p).custoTotalCent, 0);

  const lucroBrutoMes = fatMes - custoProdMes;
  const lucroLiquidoMes = lucroBrutoMes - despMes;
  const contasVencer = contas.filter((c) => c.status === 'Pendente').reduce((s, c) => s + Number(c.valorCent || 0), 0);

  const litrosVendidosMes = pedidos
    .filter((p) => (p.data || '').slice(0, 7) === mesAtual)
    .reduce((s, p) => s + Number(p.qtd || 0), 0);

  const telasMes = prod.filter((p) => (p.data || '').slice(0, 7) === mesAtual).reduce((s, p) => s + Number(p.qtdTelas || 0), 0);

  const pct = (atual, ant) => (ant > 0 ? (((atual - ant) / ant) * 100).toFixed(1) : null);

  return {
    fatHoje, fatOntem, varDia: pct(fatHoje, fatOntem),
    fatMes, fatMesPass, varMes: pct(fatMes, fatMesPass),
    despMes, despMesPass, varDesp: pct(despMes, despMesPass),
    custoProdMes, lucroBrutoMes, lucroLiquidoMes, contasVencer,
    litrosVendidosMes, telasMes,
    pendentesEntrega: pedidos.filter((p) => p.statusEntrega !== 'Entregue').length
  };
}

function gerarInsights() {
  const f = calcFinanceiro();
  const insights = [];
  if (f.varDesp && Number(f.varDesp) > 0) {
    insights.push(`Suas despesas pagas aumentaram ${f.varDesp}% em relação ao mês passado.`);
  }
  const clientes = filterByUnit(db.clientes);
  const inativos = clientes.filter((c) => {
    const ult = getResumoCliente(c.nome).ultima;
    if (!ult) return false;
    const dias = (Date.now() - new Date(ult).getTime()) / 86400000;
    return dias > 30;
  });
  if (inativos.length) {
    insights.push(`Você possui ${inativos.length} cliente(s) sem comprar há mais de 30 dias.`);
  }
  const baixo = filterByUnit(db.estoque).filter((e) => Number(e.qtd) <= Number(e.min));
  if (baixo.length) {
    insights.push(`Atenção: ${baixo.length} item(ns) atingiram o estoque mínimo (${baixo.map((i) => i.nome).slice(0, 3).join(', ')}).`);
  }
  const porProd = {};
  filterByUnit(db.pedidos).filter((p) => p.statusEntrega !== 'Cancelado').forEach((p) => {
    porProd[p.produto] = (porProd[p.produto] || 0) + Number(p.totalCent || 0);
  });
  const top = Object.entries(porProd).sort((a, b) => b[1] - a[1])[0];
  if (top) {
    insights.push(`${top[0]} representa a maior parte do faturamento (${fmtBRL(top[1])}).`);
  }
  if (!insights.length) insights.push('Registre produções, vendas e contas para gerar alertas inteligentes baseados em dados reais.');
  return insights;
}

function getResumoCliente(nome) {
  const compras = filterByUnit(db.pedidos).filter((p) => p.clienteNome.toLowerCase() === nome.toLowerCase() && p.statusEntrega !== 'Cancelado');
  const total = compras.reduce((s, p) => s + Number(p.totalCent || 0), 0);
  const datas = compras.map((p) => p.data).sort();
  return { qtd: compras.length, total, ultima: datas[datas.length - 1] || null };
}

// ===== UI / NAVEGAÇÃO =====
function setView(v) {
  currentView = v;
  const titles = {
    dashboard: 'Dashboard Inteligente',
    producao: 'Controle de Produção / Telas',
    vendas: 'Vendas e Entregas',
    clientes: 'Cadastro Inteligente de Clientes',
    financeiro: 'Controle Financeiro',
    estoque: 'Controle de Estoque',
    agenda: 'Agenda e Lembretes',
    relatorios: 'Relatórios e Inteligência',
    config: 'Configurações e Backup'
  };
  document.getElementById('view-title').textContent = titles[v] || v;
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  renderView();
}

function renderView() {
  const el = document.getElementById('view-container');
  if (activeChart) { activeChart.destroy(); activeChart = null; }

  if (currentView === 'dashboard') {
    const f = calcFinanceiro();
    const baixo = filterByUnit(db.estoque).filter((i) => Number(i.qtd) <= Number(i.min));
    el.innerHTML = `
      <div class="grid-kpis">
        <div class="card"><div class="muted">Faturamento Hoje</div><div class="kpi-val">${fmtBRL(f.fatHoje)}</div><small class="muted">${f.varDia !== null ? `vs ontem: ${f.varDia}%` : 'sem base de ontem'}</small></div>
        <div class="card"><div class="muted">Faturamento Mês</div><div class="kpi-val">${fmtBRL(f.fatMes)}</div><small class="muted">${f.varMes !== null ? `vs mês ant.: ${f.varMes}%` : 'sem base anterior'}</small></div>
        <div class="card"><div class="muted">Lucro Bruto (Mês)</div><div class="kpi-val">${fmtBRL(f.lucroBrutoMes)}</div><small class="muted">Custo prod.: ${fmtBRL(f.custoProdMes)}</small></div>
        <div class="card"><div class="muted">Despesas Pagas (Mês)</div><div class="kpi-val">${fmtBRL(f.despMes)}</div></div>
        <div class="card"><div class="muted">Lucro Líquido (Mês)</div><div class="kpi-val">${fmtBRL(f.lucroLiquidoMes)}</div></div>
        <div class="card"><div class="muted">Litros/Unid. Vendidos</div><div class="kpi-val">${f.litrosVendidosMes}</div></div>
        <div class="card"><div class="muted">Telas Produzidas (Mês)</div><div class="kpi-val">${f.telasMes}</div></div>
        <div class="card"><div class="muted">Pedidos Pendentes</div><div class="kpi-val">${f.pendentesEntrega}</div></div>
        <div class="card"><div class="muted">Contas a Vencer</div><div class="kpi-val">${fmtBRL(f.contasVencer)}</div></div>
        <div class="card"><div class="muted">Estoque Baixo</div><div class="kpi-val">${baixo.length}</div></div>
      </div>
      <div class="grid-2">
        <div class="card"><h3>Desempenho Financeiro (Mês)</h3><div class="chart-box"><canvas id="dash-chart"></canvas></div></div>
        <div class="card"><h3>Alertas Inteligentes</h3>${gerarInsights().map((t) => `<p>• ${t}</p>`).join('')}</div>
      </div>`;
    const ctx = document.getElementById('dash-chart');
    if (ctx && window.Chart) {
      activeChart = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: ['Faturamento', 'Custo Produção', 'Despesas', 'Lucro Líquido'],
          datasets: [{
            label: 'R$',
            data: [f.fatMes / 100, f.custoProdMes / 100, f.despMes / 100, f.lucroLiquidoMes / 100],
            backgroundColor: ['#4b166d', '#9333ea', '#dc2626', '#16a34a']
          }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
      });
    }
    return;
  }

  if (currentView === 'producao') {
    const lista = filterByUnit(db.producoes);
    el.innerHTML = `
      <form id="form-prod" class="card">
        <h3>Registrar Produção de Tela</h3>
        <div class="grid-kpis">
          <label>Data <input type="date" name="data" value="${todayStr()}" required /></label>
          <label>Qtd. Telas <input type="number" name="qtdTelas" min="1" value="1" required /></label>
          <label>Custo/Tela (R$) <input type="number" step="0.01" name="custoTela" required /></label>
          <label>Tipo de Açaí <select name="tipoAcai"><option>Popular</option><option>Médio</option><option>Grosso</option><option>Misto</option></select></label>
          <label>Litros Popular <input type="number" step="0.1" name="litrosPopular" value="0" /></label>
          <label>Litros Médio <input type="number" step="0.1" name="litrosMedio" value="0" /></label>
          <label>Litros Grosso <input type="number" step="0.1" name="litrosGrosso" value="0" /></label>
          <label>Perdas (L) <input type="number" step="0.1" name="perdas" value="0" /></label>
          <label>Preço Médio/L (R$) <input type="number" step="0.01" name="precoLitro" value="15.00" required /></label>
          <label>Qualidade da Tela <select name="qualidade"><option value="boa">Boa</option><option value="regular">Regular</option><option value="ruim">Ruim</option></select></label>
        </div>
        <button class="btn-primary" type="submit">Salvar Produção</button>
      </form>
      <div class="card table-wrap">
        <h3>Histórico (Telas Boas vs. Ruins)</h3>
        <table><thead><tr><th>Data</th><th>Unid.</th><th>Telas</th><th>Líq. (L)</th><th>Rend./Tela</th><th>Custo/L</th><th>Rec. Pot.</th><th>Lucro Pot.</th><th>Margem</th><th>Qualid.</th></tr></thead>
        <tbody>${lista.map((p) => {
          const m = calcProducao(p);
          const b = p.qualidade === 'boa' ? 'badge-green' : p.qualidade === 'ruim' ? 'badge-red' : 'badge-yellow';
          return `<tr><td>${p.data}</td><td>${p.unidade}</td><td>${p.qtdTelas}</td><td>${m.litrosLiquidos.toFixed(1)}</td><td>${m.rendimentoPorTela.toFixed(2)} L</td><td>${fmtBRL(m.custoPorLitroCent)}</td><td>${fmtBRL(m.receitaPotencialCent)}</td><td>${fmtBRL(m.lucroBrutoPotencialCent)}</td><td>${m.margemPct.toFixed(1)}%</td><td><span class="badge ${b}">${p.qualidade}</span></td></tr>`;
        }).join('') || '<tr><td colspan="10" class="muted">Nenhuma produção registrada.</td></tr>'}</tbody></table>
      </div>`;
    document.getElementById('form-prod').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      db.producoes.unshift({
        id: uid(), unidade: targetUnit(), data: fd.get('data'),
        qtdTelas: Number(fd.get('qtdTelas')), custoTelaCent: toCent(fd.get('custoTela')),
        tipoAcai: fd.get('tipoAcai'), litrosPopular: Number(fd.get('litrosPopular')),
        litrosMedio: Number(fd.get('litrosMedio')), litrosGrosso: Number(fd.get('litrosGrosso')),
        perdas: Number(fd.get('perdas')), precoLitroCent: toCent(fd.get('precoLitro')),
        qualidade: fd.get('qualidade')
      });
      saveLocal(); renderView();
    };
    return;
  }

  if (currentView === 'vendas') {
    const estoqueOpts = filterByUnit(db.estoque).map((i) => `<option value="${i.id}">${i.nome} (${i.qtd} ${i.un})</option>`).join('');
    const lista = filterByUnit(db.pedidos);
    el.innerHTML = `
      <form id="form-venda" class="card">
        <h3>Novo Pedido (com baixa automática no estoque)</h3>
        <div class="grid-kpis">
          <label>Cliente <input name="clienteNome" required /></label>
          <label>Telefone <input name="telefone" /></label>
          <label>Endereço <input name="endereco" /></label>
          <label>Produto <select name="estoqueId">${estoqueOpts}</select></label>
          <label>Quantidade <input type="number" step="0.1" name="qtd" min="0.1" value="1" required /></label>
          <label>Preço Unit. (R$) <input type="number" step="0.01" name="preco" value="15.00" required /></label>
          <label>Taxa Entrega (R$) <input type="number" step="0.01" name="taxa" value="0" /></label>
          <label>Pagamento <select name="formaPagamento"><option>PIX</option><option>Dinheiro</option><option>Cartão</option></select></label>
          <label>Status Pgto <select name="statusPagamento"><option>Pendente</option><option>Pago</option></select></label>
        </div>
        <button class="btn-primary" type="submit">Registrar Pedido</button>
      </form>
      <div class="card table-wrap">
        <table><thead><tr><th>Data</th><th>Cliente</th><th>Produto</th><th>Qtd</th><th>Total</th><th>Entrega</th><th>Ação</th></tr></thead>
        <tbody>${lista.map((p) => `
          <tr>
            <td>${p.data}</td><td>${p.clienteNome}</td><td>${p.produto}</td><td>${p.qtd}</td><td>${fmtBRL(p.totalCent)}</td>
            <td><span class="badge badge-purple">${p.statusEntrega}</span></td>
            <td class="row-actions">
              <button class="btn-sm btn-green" onclick="avancarPedido('${p.id}')">Avançar</button>
              <button class="btn-sm btn-danger" onclick="cancelarPedido('${p.id}')">Cancelar</button>
            </td>
          </tr>`).join('') || '<tr><td colspan="7" class="muted">Nenhum pedido registrado.</td></tr>'}</tbody></table>
      </div>`;
    document.getElementById('form-venda').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const item = db.estoque.find((x) => x.id === fd.get('estoqueId'));
      const qtd = Number(fd.get('qtd'));
      const totalCent = Math.round(qtd * toCent(fd.get('preco'))) + toCent(fd.get('taxa'));
      if (item) {
        item.qtd = Math.max(0, Number(item.qtd) - qtd);
        db.movimentacoes.unshift({ id: uid(), unidade: item.unidade, item: item.nome, tipo: 'saida', qtd, motivo: `Venda ${fd.get('clienteNome')}`, data: todayStr() });
      }
      db.pedidos.unshift({
        id: uid(), unidade: targetUnit(), data: todayStr(),
        clienteNome: fd.get('clienteNome'), telefone: fd.get('telefone'), endereco: fd.get('endereco'),
        produto: item ? item.nome : 'Açaí', qtd, totalCent,
        formaPagamento: fd.get('formaPagamento'), statusPagamento: fd.get('statusPagamento'),
        statusEntrega: 'Pedido recebido'
      });
      if (!db.clientes.some((c) => c.nome.toLowerCase() === fd.get('clienteNome').toLowerCase())) {
        db.clientes.push({ id: uid(), unidade: targetUnit(), nome: fd.get('clienteNome'), telefone: fd.get('telefone'), endereco: fd.get('endereco') });
      }
      saveLocal(); renderView();
    };
    return;
  }

  if (currentView === 'clientes') {
    const lista = filterByUnit(db.clientes);
    el.innerHTML = `
      <form id="form-cli" class="card">
        <h3>Cadastrar Cliente</h3>
        <div class="grid-kpis">
          <label>Nome <input name="nome" required /></label>
          <label>Telefone <input name="telefone" /></label>
          <label>Endereço <input name="endereco" /></label>
        </div>
        <button class="btn-primary" type="submit">Salvar Cliente</button>
      </form>
      <div class="card table-wrap">
        <table><thead><tr><th>Nome</th><th>Telefone</th><th>Pedidos</th><th>Total Comprado</th><th>Última Compra</th><th>Status</th></tr></thead>
        <tbody>${lista.map((c) => {
          const r = getResumoCliente(c.nome);
          const dias = r.ultima ? Math.floor((Date.now() - new Date(r.ultima).getTime()) / 86400000) : null;
          const status = dias === null ? '<span class="badge badge-yellow">Sem compra</span>' : dias > 30 ? `<span class="badge badge-red">Inativo (${dias}d)</span>` : '<span class="badge badge-green">Ativo</span>';
          return `<tr><td>${c.nome}</td><td>${c.telefone || '-'}</td><td>${r.qtd}</td><td>${fmtBRL(r.total)}</td><td>${r.ultima || '-'}</td><td>${status}</td></tr>`;
        }).join('') || '<tr><td colspan="6" class="muted">Nenhum cliente cadastrado.</td></tr>'}</tbody></table>
      </div>`;
    document.getElementById('form-cli').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      db.clientes.unshift({ id: uid(), unidade: targetUnit(), nome: fd.get('nome'), telefone: fd.get('telefone'), endereco: fd.get('endereco') });
      saveLocal(); renderView();
    };
    return;
  }

  if (currentView === 'financeiro') {
    const lista = filterByUnit(db.contas);
    el.innerHTML = `
      <form id="form-conta" class="card">
        <h3>Lançar Conta / Despesa</h3>
        <div class="grid-kpis">
          <label>Descrição <input name="descricao" required /></label>
          <label>Valor (R$) <input type="number" step="0.01" name="valor" required /></label>
          <label>Vencimento <input type="date" name="vencimento" value="${todayStr()}" required /></label>
          <label>Categoria <select name="categoria"><option>Matéria-prima</option><option>Energia</option><option>Aluguel</option><option>Entrega</option><option>Embalagem</option><option>Outros</option></select></label>
          <label>Tipo <select name="tipo"><option value="variavel">Variável</option><option value="fixa">Fixa</option></select></label>
        </div>
        <button class="btn-primary" type="submit">Salvar Conta</button>
      </form>
      <div class="card table-wrap">
        <table><thead><tr><th>Descrição</th><th>Venc.</th><th>Tipo</th><th>Valor</th><th>Status</th><th>Ação</th></tr></thead>
        <tbody>${lista.map((c) => `
          <tr>
            <td>${c.descricao}</td><td>${c.vencimento}</td><td>${c.tipo}</td><td>${fmtBRL(c.valorCent)}</td>
            <td><span class="badge ${c.status === 'Paga' ? 'badge-green' : 'badge-yellow'}">${c.status}</span></td>
            <td>${c.status === 'Pendente' ? `<button class="btn-sm btn-green" onclick="pagarConta('${c.id}')">Marcar Paga</button>` : (c.dataPagamento || '')}</td>
          </tr>`).join('') || '<tr><td colspan="6" class="muted">Nenhuma conta cadastrada.</td></tr>'}</tbody></table>
      </div>`;
    document.getElementById('form-conta').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      db.contas.unshift({
        id: uid(), unidade: targetUnit(), descricao: fd.get('descricao'),
        valorCent: toCent(fd.get('valor')), vencimento: fd.get('vencimento'),
        categoria: fd.get('categoria'), tipo: fd.get('tipo'), status: 'Pendente'
      });
      saveLocal(); renderView();
    };
    return;
  }

  if (currentView === 'estoque') {
    const lista = filterByUnit(db.estoque);
    el.innerHTML = `
      <div class="card table-wrap">
        <h3>Itens em Estoque</h3>
        <table><thead><tr><th>Item</th><th>Cat.</th><th>Qtd</th><th>Mín.</th><th>Custo Unit.</th><th>Status</th><th>Movimentar</th></tr></thead>
        <tbody>${lista.map((i) => `
          <tr>
            <td>${i.nome}</td><td>${i.categoria}</td><td>${i.qtd} ${i.un}</td><td>${i.min}</td><td>${fmtBRL(i.custoCent)}</td>
            <td><span class="badge ${i.qtd <= i.min ? 'badge-red' : 'badge-green'}">${i.qtd <= i.min ? 'Baixo' : 'OK'}</span></td>
            <td class="row-actions">
              <button class="btn-sm btn-green" onclick="movEstoque('${i.id}', 10)">+10</button>
              <button class="btn-sm btn-outline" onclick="movEstoque('${i.id}', -1)">-1</button>
            </td>
          </tr>`).join('')}</tbody></table>
      </div>`;
    return;
  }

  if (currentView === 'agenda') {
    const lista = filterByUnit(db.agenda);
    el.innerHTML = `
      <form id="form-ag" class="card">
        <h3>Novo Lembrete / Compromisso</h3>
        <div class="grid-kpis">
          <label>Título <input name="titulo" required /></label>
          <label>Tipo <select name="tipo"><option>Compromisso</option><option>Reposição</option><option>Fornecedor</option><option>Tarefa</option></select></label>
          <label>Data <input type="date" name="data" value="${todayStr()}" required /></label>
        </div>
        <button class="btn-primary" type="submit">Adicionar</button>
      </form>
      <div class="card">${lista.map((a) => `<p>• <strong>[${a.tipo}]</strong> ${a.data} — ${a.titulo}</p>`).join('') || '<p class="muted">Sem compromissos cadastrados.</p>'}</div>`;
    document.getElementById('form-ag').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      db.agenda.unshift({ id: uid(), unidade: targetUnit(), titulo: fd.get('titulo'), tipo: fd.get('tipo'), data: fd.get('data') });
      saveLocal(); renderView();
    };
    return;
  }

  if (currentView === 'relatorios' || currentView === 'config') {
    el.innerHTML = `
      <div class="card">
        <h3>Diagnóstico Inteligente</h3>
        ${gerarInsights().map((t) => `<p>• ${t}</p>`).join('')}
      </div>
      <div class="card">
        <h3>Backup e Restauração (JSON)</h3>
        <div class="row-actions">
          <button id="btn-exp" class="btn-green">Baixar Backup JSON</button>
          <label>Restaurar arquivo <input type="file" id="inp-imp" accept=".json" /></label>
        </div>
      </div>`;
    document.getElementById('btn-exp').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' }));
      a.download = `acai-nobre-backup-${todayStr()}.json`;
      a.click();
    };
    document.getElementById('inp-imp').onchange = async (e) => {
      if (!e.target.files[0]) return;
      db = JSON.parse(await e.target.files[0].text());
      saveLocal(); renderView();
    };
  }
}

window.avancarPedido = (id) => {
  const ordem = ['Pedido recebido', 'Em preparação', 'Saiu para entrega', 'Entregue'];
  const p = db.pedidos.find((x) => x.id === id);
  if (!p) return;
  const idx = ordem.indexOf(p.statusEntrega);
  if (idx >= 0 && idx < ordem.length - 1) p.statusEntrega = ordem[idx + 1];
  if (p.statusEntrega === 'Entregue') p.statusPagamento = 'Pago';
  saveLocal(); renderView();
};
window.cancelarPedido = (id) => {
  const p = db.pedidos.find((x) => x.id === id);
  if (p) { p.statusEntrega = 'Cancelado'; saveLocal(); renderView(); }
};
window.pagarConta = (id) => {
  const c = db.contas.find((x) => x.id === id);
  if (c) { c.status = 'Paga'; c.dataPagamento = todayStr(); saveLocal(); renderView(); }
};
window.movEstoque = (id, delta) => {
  const i = db.estoque.find((x) => x.id === id);
  if (!i) return;
  i.qtd = Math.max(0, Number(i.qtd) + delta);
  db.movimentacoes.unshift({ id: uid(), unidade: i.unidade, item: i.nome, tipo: delta > 0 ? 'entrada' : 'saida', qtd: Math.abs(delta), data: todayStr() });
  saveLocal(); renderView();
};

function enterApp(userLabel, activeMode) {
  mode = activeMode;
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  document.getElementById('user-badge').textContent = userLabel;
  document.getElementById('mode-indicator').textContent = activeMode === 'cloud'
    ? 'Conectado ao Supabase (nuvem)'
    : 'Modo local (configure SUPABASE_URL e SUPABASE_ANON_KEY em config.js)';
  const sel = document.getElementById('unit-select');
  sel.innerHTML = `<option value="TODAS">Todas (Consolidado)</option>` +
    db.unidades.map((u) => `<option value="${u.nome}">${u.nome}</option>`).join('');
  sel.onchange = () => { selectedUnit = sel.value; renderView(); };
  setView('dashboard');
}

document.getElementById('conn-badge').textContent = hasSupabase ? 'Nuvem Supabase configurada' : 'Supabase pendente — modo local disponível';

document.getElementById('login-form').onsubmit = async (e) => {
  e.preventDefault();
  const msg = document.getElementById('login-msg');
  if (!sb) {
    msg.textContent = 'Supabase ainda não configurado em config.js. Use "Usar sem nuvem (local)" para testar agora.';
    return;
  }
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-pass').value;
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) { msg.textContent = error.message; return; }
  currentUser = data.user;
  enterApp(currentUser.email, 'cloud');
};

document.getElementById('btn-reset-pass').onclick = async () => {
  const msg = document.getElementById('login-msg');
  const email = document.getElementById('login-email').value.trim();
  if (!sb) { msg.textContent = 'Configure o Supabase para recuperação de senha por e-mail.'; return; }
  if (!email) { msg.textContent = 'Digite seu e-mail acima.'; return; }
  const { error } = await sb.auth.resetPasswordForEmail(email);
  msg.textContent = error ? error.message : 'E-mail de recuperação enviado!';
};

document.getElementById('btn-local-mode').onclick = () => enterApp('Operação Local', 'local');
document.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => setView(b.dataset.view); });
document.getElementById('btn-logout').onclick = async () => { if (sb) await sb.auth.signOut(); location.reload(); };
document.getElementById('btn-quick-sale').onclick = () => setView('vendas');
