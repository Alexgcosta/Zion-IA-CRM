// =============================================================
// ZION IA — Frontend Application Logic (SaaS Multi-Tenant)
// =============================================================

let state = {
  token: localStorage.getItem('zion_token') || null,
  currentUser: null,
  activeTab: 'kanban',

  // Master Admin State
  masterMetrics: {},
  organizations: [],
  auditLogs: [],

  // Tenant State
  leads: [],
  filteredLeads: [],
  tasks: [],
  filteredTasks: [],
  currentTaskFilter: 'todas',
  appointments: [],
  flowups: [],
  flowupLogs: [],
  teamUsers: [],
  tenantMetrics: {},

  selectedLead: null,
  draggedLeadId: null
};

// Inicialização da Aplicação
document.addEventListener('DOMContentLoaded', () => {
  initApp();
});

async function initApp() {
  if (!state.token) {
    showAuthScreen();
    return;
  }

  try {
    const res = await apiRequest('/api/auth/me');
    if (res.success && res.user) {
      state.currentUser = res.user;
      showAppScreen();
      checkMustChangePassword();
    } else {
      handleLogout();
    }
  } catch (err) {
    handleLogout();
  }
}

// -------------------------------------------------------------
// CLIENTE HTTP COM AUTENTICAÇÃO JWT
// -------------------------------------------------------------
async function apiRequest(endpoint, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  if (state.token) {
    headers['Authorization'] = `Bearer ${state.token}`;
  }

  const res = await fetch(endpoint, {
    ...options,
    headers
  });

  const json = await res.json();

  if (res.status === 401 && !endpoint.includes('/api/auth/login')) {
    handleLogout('Sua sessão expirou. Faça login novamente.');
    throw new Error('Sessão expirada');
  }

  return json;
}

// -------------------------------------------------------------
// AUTENTICAÇÃO E CONTROLE DE TELAS
// -------------------------------------------------------------
function showAuthScreen() {
  document.getElementById('auth-screen').classList.remove('hidden');
  document.getElementById('app-screen').classList.add('hidden');
}

function showAppScreen() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-screen').classList.remove('hidden');

  setupHeaderProfile();
  setupNavigationTabs();

  if (state.currentUser.role === 'master_admin') {
    switchTab('master-admin');
  } else {
    switchTab('kanban');
    document.getElementById('btn-quick-new-lead').classList.remove('hidden');
  }
}

function setupHeaderProfile() {
  const u = state.currentUser;
  document.getElementById('header-user-name').innerText = u.name;
  document.getElementById('header-user-avatar').innerText = getInitials(u.name);

  const roleLabels = {
    'master_admin': 'Administrador Master',
    'company_owner': 'Proprietário',
    'collaborator': 'Colaborador'
  };
  document.getElementById('header-user-role').innerText = roleLabels[u.role] || u.role;

  if (u.role === 'master_admin') {
    document.getElementById('header-context-badge').innerText = 'Painel Master';
    document.getElementById('header-context-badge').className = 'px-2 py-0.5 text-[10px] font-semibold bg-indigo-950 text-indigo-300 border border-indigo-800 rounded-full';
    document.getElementById('header-org-name').innerText = 'Gestão Global do SaaS';
  } else {
    const segLabels = { 'estetica': 'Estética', 'imobiliaria': 'Imobiliária', 'geral': 'Geral' };
    const segText = segLabels[u.organization_segment] || 'Empresa';
    document.getElementById('header-context-badge').innerText = segText;
    document.getElementById('header-context-badge').className = 'px-2 py-0.5 text-[10px] font-semibold bg-cyan-950 text-cyan-300 border border-cyan-800 rounded-full';
    document.getElementById('header-org-name').innerText = u.organization_name || 'Minha Empresa';
  }
}

function setupNavigationTabs() {
  const navContainer = document.getElementById('header-nav-tabs');
  const mobileContainer = document.getElementById('mobile-nav-tabs');
  navContainer.innerHTML = '';
  mobileContainer.innerHTML = '';

  let tabs = [];

  if (state.currentUser.role === 'master_admin') {
    tabs = [
      { id: 'master-admin', label: 'Painel Master', icon: 'fa-shield-halved' }
    ];
  } else {
    tabs = [
      { id: 'kanban', label: 'Funil de Vendas', icon: 'fa-table-columns' },
      { id: 'tasks', label: 'Tarefas', icon: 'fa-list-check' },
      { id: 'calendar', label: 'Google Agenda', icon: 'fa-calendar-check' },
      { id: 'flowup', label: 'Réguas de Flowup', icon: 'fa-arrows-spin' },
      { id: 'webhooks', label: 'Integrações', icon: 'fa-bolt' },
      { id: 'metrics', label: 'Métricas', icon: 'fa-chart-pie' }
    ];

    if (state.currentUser.role === 'company_owner') {
      tabs.splice(4, 0, { id: 'team', label: 'Equipe', icon: 'fa-users' });
    }
  }

  tabs.forEach(t => {
    // Desktop Tab Button
    const btn = document.createElement('button');
    btn.id = `tab-btn-${t.id}`;
    btn.className = `tab-btn ${t.id === state.activeTab ? 'active' : ''}`;
    btn.onclick = () => switchTab(t.id);
    btn.innerHTML = `<i class="fa-solid ${t.icon}"></i> ${t.label}`;
    navContainer.appendChild(btn);

    // Mobile Tab Button
    const mBtn = document.createElement('button');
    mBtn.className = `px-3 py-1.5 rounded-lg whitespace-nowrap bg-slate-800 text-slate-300 font-medium ${t.id === state.activeTab ? 'text-cyan-400 bg-slate-700 font-bold' : ''}`;
    mBtn.onclick = () => switchTab(t.id);
    mBtn.innerText = t.label;
    mobileContainer.appendChild(mBtn);
  });
}

function switchTab(tabId) {
  state.activeTab = tabId;

  document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
  const target = document.getElementById(`view-${tabId}`);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
  const activeBtn = document.getElementById(`tab-btn-${tabId}`);
  if (activeBtn) activeBtn.classList.add('active');

  // Carregar dados de acordo com a aba
  if (tabId === 'master-admin') {
    loadMasterAdminData();
  } else if (tabId === 'kanban') {
    loadTenantLeads();
  } else if (tabId === 'tasks') {
    loadTenantTasks();
  } else if (tabId === 'calendar') {
    loadTenantAppointments();
  } else if (tabId === 'flowup') {
    loadTenantFlowups();
  } else if (tabId === 'team') {
    loadTenantTeam();
  } else if (tabId === 'webhooks') {
    setupWebhooksTab();
  } else if (tabId === 'metrics') {
    loadTenantMetrics();
  }
}

function goToHomeTab() {
  if (state.currentUser && state.currentUser.role === 'master_admin') {
    switchTab('master-admin');
  } else {
    switchTab('kanban');
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value;
  const password = document.getElementById('login-password').value;
  const submitBtn = document.getElementById('login-submit-btn');
  const errorBox = document.getElementById('login-error-msg');
  const errorText = document.getElementById('login-error-text');

  errorBox.classList.add('hidden');
  submitBtn.disabled = true;
  submitBtn.innerHTML = `<i class="fa-solid fa-spinner animate-spin"></i> Autenticando...`;

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });

    const json = await res.json();

    if (!json.success) {
      throw new Error(json.error || 'Credenciais inválidas.');
    }

    state.token = json.token;
    state.currentUser = json.user;
    localStorage.setItem('zion_token', json.token);

    showToast(`Bem-vindo, ${json.user.name}!`, 'success');
    showAppScreen();
    checkMustChangePassword();
  } catch (err) {
    errorText.innerText = err.message;
    errorBox.classList.remove('hidden');
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = `<span>Entrar no ZION IA</span> <i class="fa-solid fa-arrow-right text-xs"></i>`;
  }
}

function handleLogout(message = null) {
  if (state.token) {
    fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${state.token}` }
    }).catch(() => {});
  }

  state.token = null;
  state.currentUser = null;
  localStorage.removeItem('zion_token');
  showAuthScreen();

  if (message) {
    showToast(message, 'info');
  }
}

// -------------------------------------------------------------
// RECUPERAÇÃO DE SENHA
// -------------------------------------------------------------
function toggleForgotPasswordModal(show) {
  const modal = document.getElementById('modal-forgot-password');
  if (show) {
    modal.classList.remove('hidden');
    document.getElementById('form-forgot-request').classList.remove('hidden');
    document.getElementById('form-forgot-reset').classList.add('hidden');
  } else {
    modal.classList.add('hidden');
  }
}

async function handleForgotRequest(e) {
  e.preventDefault();
  const email = document.getElementById('forgot-email').value;

  try {
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const json = await res.json();

    showToast(json.message, 'success');

    if (json.reset_token) {
      document.getElementById('reset-token').value = json.reset_token;
      document.getElementById('form-forgot-request').classList.add('hidden');
      document.getElementById('form-forgot-reset').classList.remove('hidden');
    }
  } catch (err) {
    showToast('Erro ao solicitar recuperação: ' + err.message, 'error');
  }
}

async function handleForgotReset(e) {
  e.preventDefault();
  const token = document.getElementById('reset-token').value;
  const new_password = document.getElementById('reset-new-password').value;

  try {
    const res = await fetch('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, new_password })
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error);

    showToast(json.message, 'success');
    toggleForgotPasswordModal(false);
  } catch (err) {
    showToast('Erro ao redefinir: ' + err.message, 'error');
  }
}

// -------------------------------------------------------------
// CONTROLE DE ALTERAÇÃO OBRIGATÓRIA DE SENHA (PRIMEIRO LOGIN)
// -------------------------------------------------------------
function checkMustChangePassword() {
  if (state.currentUser && state.currentUser.must_change_password) {
    const modal = document.getElementById('modal-force-change-password');
    if (modal) {
      modal.classList.remove('hidden');
      setTimeout(() => {
        const input = document.getElementById('force-new-password');
        if (input) input.focus();
      }, 100);
    }
  }
}

async function handleForceChangePassword(e) {
  e.preventDefault();
  const newPwd = document.getElementById('force-new-password').value;
  const confirmPwd = document.getElementById('force-confirm-password').value;
  const errorBox = document.getElementById('force-pwd-error-msg');
  const errorText = document.getElementById('force-pwd-error-text');
  const submitBtn = document.getElementById('force-pwd-submit-btn');

  errorBox.classList.add('hidden');

  if (newPwd !== confirmPwd) {
    errorText.innerText = 'As senhas informadas não coincidem. Digite novamente.';
    errorBox.classList.remove('hidden');
    return;
  }

  if (newPwd.length < 6) {
    errorText.innerText = 'A nova senha deve possuir no mínimo 6 caracteres.';
    errorBox.classList.remove('hidden');
    return;
  }

  if (newPwd === '123456') {
    errorText.innerText = 'Você não pode manter a senha provisória (123456). Escolha uma senha segura.';
    errorBox.classList.remove('hidden');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.innerHTML = `<i class="fa-solid fa-spinner animate-spin"></i> Salvando nova senha...`;

  try {
    const res = await apiRequest('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ new_password: newPwd })
    });

    if (!res.success) {
      throw new Error(res.error || 'Erro ao atualizar a senha.');
    }

    state.currentUser.must_change_password = false;
    document.getElementById('modal-force-change-password').classList.add('hidden');
    showToast('Senha alterada com sucesso! Bem-vindo ao ZION IA.', 'success');
  } catch (err) {
    errorText.innerText = err.message;
    errorBox.classList.remove('hidden');
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = `<i class="fa-solid fa-key"></i> <span>Salvar Nova Senha e Continuar</span>`;
  }
}

// -------------------------------------------------------------
// MÓDULO ADMINISTRADOR MASTER (SAAS OWNER)
// -------------------------------------------------------------
async function loadMasterAdminData() {
  try {
    const [metricsRes, orgsRes, auditRes] = await Promise.all([
      apiRequest('/api/admin/metrics'),
      apiRequest('/api/admin/organizations'),
      apiRequest('/api/admin/audit-logs')
    ]);

    if (metricsRes.success) {
      state.masterMetrics = metricsRes.data;
      document.getElementById('master-total-orgs').innerText = metricsRes.data.totalOrganizations || 0;
      document.getElementById('master-active-orgs').innerText = metricsRes.data.activeOrganizations || 0;
      document.getElementById('master-total-users').innerText = metricsRes.data.totalUsers || 0;
      document.getElementById('master-total-leads').innerText = metricsRes.data.totalLeads || 0;
    }

    if (orgsRes.success) {
      state.organizations = orgsRes.data;
      renderMasterOrgsTable();
    }

    if (auditRes.success) {
      state.auditLogs = auditRes.data;
      renderMasterAuditTable();
    }
  } catch (err) {
    showToast('Erro ao carregar dados Master: ' + err.message, 'error');
  }
}

function renderMasterOrgsTable() {
  const tbody = document.getElementById('master-orgs-tbody');
  const countEl = document.getElementById('master-orgs-count');
  countEl.innerText = `${state.organizations.length} empresas`;

  if (state.organizations.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="p-6 text-center text-slate-500">
          Nenhuma empresa cliente cadastrada ainda. Clique em "Cadastrar Nova Empresa".
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = state.organizations.map(o => {
    const isSuspended = o.status === 'suspended';
    const statusBadge = isSuspended
      ? '<span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-950 text-amber-300 border border-amber-800">Suspensa</span>'
      : '<span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-950 text-emerald-400 border border-emerald-800">Ativa</span>';

    const segmentBadge = o.segment === 'estetica'
      ? '<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-950/60 text-rose-300 border border-rose-800/40">Estética</span>'
      : o.segment === 'imobiliaria'
      ? '<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-950/60 text-blue-300 border border-blue-800/40">Imobiliária</span>'
      : '<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-800 text-slate-300">Geral</span>';

    return `
      <tr class="hover:bg-slate-800/30 transition-colors">
        <td class="p-3">
          <div class="font-bold text-white">${o.name}</div>
          <div class="text-[10px] text-slate-500 font-mono">ID: ${o.id}</div>
        </td>
        <td class="p-3">${segmentBadge}</td>
        <td class="p-3 text-center font-bold text-slate-200">${o.user_count || 0}</td>
        <td class="p-3 text-center font-bold text-cyan-400">${o.lead_count || 0}</td>
        <td class="p-3 font-mono text-slate-400 text-[11px]">${o.slug}</td>
        <td class="p-3 text-center">${statusBadge}</td>
        <td class="p-3 text-right">
          <button onclick="toggleOrgStatus(${o.id}, '${isSuspended ? 'active' : 'suspended'}')" 
                  class="px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${isSuspended ? 'bg-emerald-600/30 text-emerald-400 hover:bg-emerald-600/50' : 'bg-amber-600/20 text-amber-300 hover:bg-amber-600/40'}">
            ${isSuspended ? 'Ativar' : 'Suspender'}
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

function renderMasterAuditTable() {
  const tbody = document.getElementById('master-audit-tbody');
  if (state.auditLogs.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="p-4 text-center text-slate-500">Nenhum log registrado.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.auditLogs.map(l => `
    <tr class="hover:bg-slate-800/30">
      <td class="p-3 font-mono text-slate-400 text-[11px]">${l.created_at}</td>
      <td class="p-3 font-semibold text-cyan-400">${l.action}</td>
      <td class="p-3 text-slate-300">${l.org_name || 'Sistema Global'}</td>
      <td class="p-3 text-slate-400 truncate max-w-xs" title="${l.details}">${l.details}</td>
    </tr>
  `).join('');
}

async function toggleOrgStatus(orgId, newStatus) {
  try {
    const res = await apiRequest(`/api/admin/organizations/${orgId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: newStatus })
    });
    if (res.success) {
      showToast(res.message, 'success');
      loadMasterAdminData();
    }
  } catch (err) {
    showToast('Erro ao alterar status: ' + err.message, 'error');
  }
}

function openNewCompanyModal() {
  document.getElementById('modal-new-company').classList.remove('hidden');
}

function closeNewCompanyModal() {
  document.getElementById('modal-new-company').classList.add('hidden');
}

async function handleCreateCompany(e) {
  e.preventDefault();
  const name = document.getElementById('nc-name').value;
  const segment = document.getElementById('nc-segment').value;
  const owner_name = document.getElementById('nc-owner-name').value;
  const owner_email = document.getElementById('nc-owner-email').value;
  const owner_password = document.getElementById('nc-owner-password').value;

  try {
    const res = await apiRequest('/api/admin/organizations', {
      method: 'POST',
      body: JSON.stringify({ name, segment, owner_name, owner_email, owner_password })
    });

    if (!res.success) throw new Error(res.error);

    showToast('Empresa criada com sucesso!', 'success');
    closeNewCompanyModal();
    e.target.reset();
    loadMasterAdminData();
  } catch (err) {
    showToast('Erro ao cadastrar empresa: ' + err.message, 'error');
  }
}

// -------------------------------------------------------------
// MÓDULO TENANT: FUNIL DE VENDAS (KANBAN)
// -------------------------------------------------------------
const STAGES = [
  'novo_lead',
  'qualificado',
  'agendamento_solicitado',
  'consulta_agendada',
  'compareceu',
  'fechado',
  'perdido'
];

async function loadTenantLeads() {
  try {
    const res = await apiRequest('/api/leads');
    if (res.success) {
      state.leads = res.data;
      state.filteredLeads = [...state.leads];
      renderKanban();
    }
  } catch (err) {
    showToast('Erro ao carregar leads: ' + err.message, 'error');
  }
}

function renderKanban() {
  STAGES.forEach(stage => {
    const col = document.getElementById(`col-${stage}`);
    const badge = document.getElementById(`count-${stage}`);
    if (col) col.innerHTML = '';
    if (badge) badge.innerText = '0';
  });

  const stageCounts = {};
  let totalPipelineValue = 0;
  STAGES.forEach(s => stageCounts[s] = 0);

  state.filteredLeads.forEach(lead => {
    stageCounts[lead.status] = (stageCounts[lead.status] || 0) + 1;
    if (lead.status !== 'perdido') {
      totalPipelineValue += (lead.deal_value || 0);
    }

    const container = document.getElementById(`col-${lead.status}`);
    if (container) {
      container.appendChild(createKanbanCard(lead));
    }
  });

  // Atualizar contadores
  STAGES.forEach(stage => {
    const badge = document.getElementById(`count-${stage}`);
    const count = stageCounts[stage] || 0;
    if (badge) badge.innerText = count;

    // Se coluna estiver vazia, exibir estado vazio elegante
    const container = document.getElementById(`col-${stage}`);
    if (container && count === 0) {
      container.innerHTML = `
        <div class="empty-state-box py-8 text-center text-slate-600 text-xs">
          <i class="fa-regular fa-folder-open text-slate-700 mb-1"></i>
          <p>Nenhum lead nesta etapa</p>
        </div>
      `;
    }
  });

  document.getElementById('kanban-total-leads').innerText = state.filteredLeads.length;
  document.getElementById('kanban-pipeline-value').innerText = formatCurrency(totalPipelineValue);
}

function createKanbanCard(lead) {
  const card = document.createElement('div');
  card.className = 'kanban-card bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 space-y-2.5 shadow-sm hover:border-cyan-500/50 transition-all select-none';
  card.draggable = true;
  card.dataset.leadId = lead.id;

  let sentimentBadge = '';
  if (lead.ai_sentiment === 'urgente') {
    sentimentBadge = '<span class="text-[9px] px-1.5 py-0.5 rounded bg-rose-950 text-rose-400 border border-rose-800 font-semibold">Urgente</span>';
  } else if (lead.ai_sentiment === 'positivo') {
    sentimentBadge = '<span class="text-[9px] px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-400 border border-cyan-800 font-semibold">Positivo</span>';
  }

  let apptPill = '';
  if (lead.appointment) {
    apptPill = `
      <div class="text-[10px] p-2 rounded-lg bg-emerald-950/30 border border-emerald-800/40 text-emerald-300 flex items-center justify-between">
        <div class="flex items-center gap-1.5 truncate">
          <i class="fa-regular fa-calendar-check text-emerald-400"></i>
          <span class="truncate">${lead.appointment.start_time.slice(0, 16)}</span>
        </div>
        <a href="${lead.appointment.meet_link}" target="_blank" onclick="event.stopPropagation()" class="text-cyan-400 hover:underline flex items-center gap-1 text-[9px]">
          <i class="fa-solid fa-video"></i> Meet
        </a>
      </div>
    `;
  }

  card.innerHTML = `
    <div class="flex items-start justify-between">
      <div class="truncate pr-2">
        <h4 class="font-bold text-xs text-white truncate hover:text-cyan-400 transition-colors">${lead.name}</h4>
        <p class="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
          <i class="fa-brands fa-whatsapp text-emerald-400"></i> ${formatPhone(lead.phone)}
        </p>
      </div>
      <div>${sentimentBadge}</div>
    </div>

    <p class="text-[10px] text-slate-400 line-clamp-2 leading-tight bg-slate-900/60 p-1.5 rounded border border-slate-800/60">
      ${lead.ai_summary || 'Sem resumo registrado.'}
    </p>

    ${apptPill}

    <div class="flex items-center justify-between pt-1 border-t border-slate-800 text-[10px]">
      <span class="font-bold text-emerald-400">${formatCurrency(lead.deal_value)}</span>
      <span class="text-slate-500">${lead.origin || 'ZION IA'}</span>
    </div>
  `;

  card.addEventListener('click', () => openLeadDrawer(lead.id));

  card.addEventListener('dragstart', (e) => {
    state.draggedLeadId = lead.id;
    card.classList.add('dragging');
    e.dataTransfer.setData('text/plain', lead.id);
  });

  card.addEventListener('dragend', () => {
    card.classList.remove('dragging');
    state.draggedLeadId = null;
    document.querySelectorAll('.cards-container').forEach(c => c.classList.remove('drag-over'));
  });

  return card;
}

function allowDrop(e) {
  e.preventDefault();
  e.currentTarget.classList.add('drag-over');
}

async function handleDrop(e, newStatus) {
  e.preventDefault();
  e.currentTarget.classList.remove('drag-over');

  const leadId = e.dataTransfer.getData('text/plain') || state.draggedLeadId;
  if (!leadId) return;

  const lead = state.leads.find(l => l.id == leadId);
  if (!lead || lead.status === newStatus) return;

  const oldStatus = lead.status;
  lead.status = newStatus;
  renderKanban();

  try {
    const res = await apiRequest(`/api/leads/${leadId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: newStatus })
    });
    if (!res.success) throw new Error(res.error);
    showToast(`Lead movido para: ${formatStageName(newStatus)}`, 'success');
  } catch (err) {
    lead.status = oldStatus;
    renderKanban();
    showToast('Erro ao atualizar etapa: ' + err.message, 'error');
  }
}

function filterKanban() {
  const query = (document.getElementById('kanban-search')?.value || '').toLowerCase();
  state.filteredLeads = state.leads.filter(l => 
    l.name.toLowerCase().includes(query) || l.phone.includes(query)
  );
  renderKanban();
}

// -------------------------------------------------------------
// FICHA 360° DO LEAD (DRAWER)
// -------------------------------------------------------------
async function openLeadDrawer(leadId) {
  try {
    const res = await apiRequest(`/api/leads/${leadId}`);
    if (!res.success) throw new Error(res.error);

    const lead = res.data;
    state.selectedLead = lead;

    document.getElementById('drawer-lead-name').innerText = lead.name;
    document.getElementById('drawer-phone').innerText = formatPhone(lead.phone);
    document.getElementById('drawer-origin').innerText = lead.origin;
    document.getElementById('drawer-avatar').innerText = getInitials(lead.name);
    document.getElementById('drawer-deal-value').value = lead.deal_value || 0;
    document.getElementById('drawer-status-select').value = lead.status;

    document.getElementById('drawer-whatsapp-btn').href = `https://wa.me/${lead.phone}`;

    const apptBox = document.getElementById('drawer-calendar-box');
    const appt = lead.appointments && lead.appointments.length > 0 ? lead.appointments[0] : null;

    if (appt) {
      apptBox.classList.remove('hidden');
      document.getElementById('drawer-appt-status-badge').innerText = capitalize(appt.status);
      document.getElementById('drawer-appt-details').innerHTML = `
        <div class="flex justify-between"><span class="text-slate-400">Assunto:</span><span class="text-white">${appt.summary}</span></div>
        <div class="flex justify-between"><span class="text-slate-400">Data/Horário:</span><span class="text-emerald-300 font-mono">${appt.start_time}</span></div>
        <div class="flex justify-between"><span class="text-slate-400">Remarcações:</span><span class="text-amber-300">${appt.reschedule_count}</span></div>
      `;
      document.getElementById('drawer-meet-link').href = appt.meet_link;
    } else {
      apptBox.classList.add('hidden');
    }

    document.getElementById('drawer-ai-summary').innerText = `"${lead.ai_summary || 'Sem resumo registrado.'}"`;

    // Mensagens
    const chatContainer = document.getElementById('drawer-chat-bubbles');
    if (!lead.messages || lead.messages.length === 0) {
      chatContainer.innerHTML = `<div class="empty-state-box py-4 text-xs">Nenhuma mensagem registrada nesta conversa.</div>`;
    } else {
      chatContainer.innerHTML = lead.messages.map(m => `
        <div class="flex flex-col ${m.sender === 'cliente' ? 'items-start' : 'items-end'}">
          <div class="flex items-center gap-1 text-[9px] text-slate-500 mb-0.5">
            <span class="${m.sender === 'cliente' ? 'text-cyan-400' : 'text-emerald-400'} font-semibold">
              ${m.sender === 'cliente' ? 'Cliente' : 'ZION IA'}
            </span>
            <span>${(m.timestamp || '').slice(11, 16)}</span>
          </div>
          <div class="max-w-[85%] text-xs p-2.5 rounded-xl text-slate-200 ${m.sender === 'cliente' ? 'bubble-cliente' : 'bubble-agente_ia'} shadow">
            ${m.content}
          </div>
        </div>
      `).join('');
      chatContainer.scrollTop = chatContainer.scrollHeight;
    }

    document.getElementById('lead-drawer').classList.remove('hidden');
  } catch (err) {
    showToast('Erro ao carregar detalhes: ' + err.message, 'error');
  }
}

function closeLeadDrawer() {
  document.getElementById('lead-drawer').classList.add('hidden');
  state.selectedLead = null;
}

async function changeDrawerLeadStatus() {
  if (!state.selectedLead) return;
  const newStatus = document.getElementById('drawer-status-select').value;
  try {
    const res = await apiRequest(`/api/leads/${state.selectedLead.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: newStatus })
    });
    if (res.success) {
      showToast('Etapa atualizada!', 'success');
      loadTenantLeads();
    }
  } catch (err) {
    showToast('Erro: ' + err.message, 'error');
  }
}

async function updateDrawerLeadValue() {
  if (!state.selectedLead) return;
  const deal_value = Number(document.getElementById('drawer-deal-value').value);
  try {
    await apiRequest(`/api/leads/${state.selectedLead.id}`, {
      method: 'PUT',
      body: JSON.stringify({ deal_value })
    });
    showToast('Valor atualizado!', 'success');
    loadTenantLeads();
  } catch (err) {
    showToast('Erro: ' + err.message, 'error');
  }
}

async function deleteCurrentLead() {
  if (!state.selectedLead) return;
  if (!confirm(`Tem certeza que deseja excluir o lead ${state.selectedLead.name}?`)) return;

  try {
    const res = await apiRequest(`/api/leads/${state.selectedLead.id}`, {
      method: 'DELETE'
    });
    if (res.success) {
      showToast('Lead excluído!', 'success');
      closeLeadDrawer();
      loadTenantLeads();
    }
  } catch (err) {
    showToast('Erro ao excluir: ' + err.message, 'error');
  }
}

function openNewLeadModal() {
  document.getElementById('modal-new-lead').classList.remove('hidden');
}

function closeNewLeadModal() {
  document.getElementById('modal-new-lead').classList.add('hidden');
}

async function handleCreateLead(e) {
  e.preventDefault();
  const name = document.getElementById('nl-name').value;
  const phone = document.getElementById('nl-phone').value;
  const status = document.getElementById('nl-status').value;
  const deal_value = Number(document.getElementById('nl-value').value) || 0;

  try {
    const res = await apiRequest('/api/leads', {
      method: 'POST',
      body: JSON.stringify({ name, phone, status, deal_value })
    });
    if (!res.success) throw new Error(res.error);

    showToast('Lead cadastrado com sucesso!', 'success');
    closeNewLeadModal();
    e.target.reset();
    loadTenantLeads();
  } catch (err) {
    showToast('Erro ao criar lead: ' + err.message, 'error');
  }
}

// -------------------------------------------------------------
// MÓDULO TENANT: TAREFAS E ATIVIDADES
// -------------------------------------------------------------
async function loadTenantTasks() {
  try {
    const res = await apiRequest('/api/tasks');
    if (res.success) {
      state.tasks = res.data;
      filterTasks(state.currentTaskFilter);
    }
  } catch (err) {
    showToast('Erro ao carregar tarefas: ' + err.message, 'error');
  }
}

function filterTasks(status) {
  state.currentTaskFilter = status;
  document.querySelectorAll('.task-tab-btn').forEach(btn => btn.classList.remove('active', 'bg-slate-800', 'text-cyan-400'));

  if (status === 'todas') {
    state.filteredTasks = [...state.tasks];
  } else {
    state.filteredTasks = state.tasks.filter(t => t.status === status);
  }

  renderTasksList();
}

function renderTasksList() {
  const container = document.getElementById('tasks-list-container');
  const countEl = document.getElementById('tasks-count-label');
  countEl.innerText = `${state.filteredTasks.length} tarefas`;

  if (state.filteredTasks.length === 0) {
    container.innerHTML = `
      <div class="empty-state-box py-10">
        <i class="fa-solid fa-list-check"></i>
        <h4 class="text-sm font-semibold text-slate-300 mb-1">Nenhuma tarefa encontrada</h4>
        <p class="text-xs text-slate-500">Crie novas tarefas para organizar o atendimento comercial e acompanhamento dos leads.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = state.filteredTasks.map(t => {
    const isDone = t.status === 'concluida';
    return `
      <div class="p-4 rounded-xl border ${isDone ? 'bg-slate-950/40 border-slate-900 opacity-60' : 'bg-slate-950 border-slate-800'} flex items-center justify-between gap-4 transition-all">
        <div class="flex items-center gap-3">
          <input type="checkbox" ${isDone ? 'checked' : ''} onchange="toggleTaskStatus(${t.id}, this.checked)" class="w-4 h-4 rounded text-cyan-500 focus:ring-0 cursor-pointer">
          <div>
            <h4 class="font-semibold text-xs text-white ${isDone ? 'line-through text-slate-500' : ''}">${t.title}</h4>
            <div class="flex items-center gap-2 mt-1 text-[10px] text-slate-400">
              ${t.due_date ? `<span class="flex items-center gap-1"><i class="fa-regular fa-clock"></i> ${t.due_date}</span>` : ''}
              ${t.lead_name ? `<span class="bg-slate-800 px-1.5 py-0.5 rounded text-slate-300">Lead: ${t.lead_name}</span>` : ''}
              <span class="px-1.5 py-0.5 rounded ${t.priority === 'alta' ? 'bg-rose-950 text-rose-300' : 'bg-slate-800 text-slate-300'} font-semibold uppercase">${t.priority}</span>
            </div>
          </div>
        </div>

        <button onclick="deleteTask(${t.id})" class="text-slate-500 hover:text-rose-400 p-2 text-xs">
          <i class="fa-regular fa-trash-can"></i>
        </button>
      </div>
    `;
  }).join('');
}

async function toggleTaskStatus(taskId, isChecked) {
  const newStatus = isChecked ? 'concluida' : 'pendente';
  try {
    const res = await apiRequest(`/api/tasks/${taskId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: newStatus })
    });
    if (res.success) {
      loadTenantTasks();
    }
  } catch (err) {
    showToast('Erro: ' + err.message, 'error');
  }
}

async function deleteTask(taskId) {
  try {
    const res = await apiRequest(`/api/tasks/${taskId}`, { method: 'DELETE' });
    if (res.success) {
      showToast('Tarefa excluída!', 'success');
      loadTenantTasks();
    }
  } catch (err) {
    showToast('Erro: ' + err.message, 'error');
  }
}

function openNewTaskModal() {
  document.getElementById('modal-new-task').classList.remove('hidden');
}

function closeNewTaskModal() {
  document.getElementById('modal-new-task').classList.add('hidden');
}

async function handleCreateTask(e) {
  e.preventDefault();
  const title = document.getElementById('nt-title').value;
  const description = document.getElementById('nt-desc').value;
  const priority = document.getElementById('nt-priority').value;
  const due_date = document.getElementById('nt-due').value;

  try {
    const res = await apiRequest('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({ title, description, priority, due_date })
    });
    if (!res.success) throw new Error(res.error);

    showToast('Tarefa criada com sucesso!', 'success');
    closeNewTaskModal();
    e.target.reset();
    loadTenantTasks();
  } catch (err) {
    showToast('Erro ao criar tarefa: ' + err.message, 'error');
  }
}

// -------------------------------------------------------------
// MÓDULO TENANT: GOOGLE AGENDA
// -------------------------------------------------------------
async function loadTenantAppointments() {
  try {
    const res = await apiRequest('/api/appointments');
    if (res.success) {
      state.appointments = res.data;
      renderAppointments();
    }
  } catch (err) {
    showToast('Erro ao carregar agenda: ' + err.message, 'error');
  }
}

function renderAppointments() {
  const tbody = document.getElementById('appointments-tbody');
  if (state.appointments.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="p-10 text-center text-slate-500">
          <i class="fa-regular fa-calendar-xmark text-2xl mb-2 text-slate-700 block"></i>
          Nenhuma consulta agendada no Google Agenda ainda para sua empresa.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = state.appointments.map(a => `
    <tr class="hover:bg-slate-800/30">
      <td class="p-3">
        <div class="font-bold text-white">${a.lead_name}</div>
        <div class="text-[10px] text-slate-400 font-mono">${formatPhone(a.lead_phone)}</div>
      </td>
      <td class="p-3 text-slate-200">${a.summary}</td>
      <td class="p-3 font-mono text-emerald-300 font-bold">${a.start_time}</td>
      <td class="p-3">
        <a href="${a.meet_link}" target="_blank" class="px-2.5 py-1 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 rounded-lg text-[10px] font-semibold flex items-center gap-1.5 w-fit">
          <i class="fa-solid fa-video"></i> Google Meet
        </a>
      </td>
      <td class="p-3 text-center">
        <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-950 text-emerald-300 border border-emerald-800">${a.status}</span>
      </td>
      <td class="p-3 text-center font-bold text-slate-400">${a.reschedule_count}</td>
      <td class="p-3 text-right">
        <button onclick="openLeadDrawer(${a.lead_id})" class="p-1 text-slate-400 hover:text-white">
          <i class="fa-solid fa-arrow-right"></i>
        </button>
      </td>
    </tr>
  `).join('');
}

// -------------------------------------------------------------
// MÓDULO TENANT: FLOWUPS
// -------------------------------------------------------------
async function loadTenantFlowups() {
  try {
    const [rulesRes, logsRes] = await Promise.all([
      apiRequest('/api/flowups'),
      apiRequest('/api/flowups/logs')
    ]);

    if (rulesRes.success) {
      state.flowups = rulesRes.data;
      renderFlowups();
    }
    if (logsRes.success) {
      state.flowupLogs = logsRes.data;
      renderFlowupLogs();
    }
  } catch (err) {
    showToast('Erro ao carregar flowups: ' + err.message, 'error');
  }
}

function renderFlowups() {
  const container = document.getElementById('flowups-cards-grid');
  container.innerHTML = state.flowups.map(f => `
    <div class="bg-slate-900/80 border ${f.is_active ? 'border-purple-500/40' : 'border-slate-800'} rounded-xl p-4 shadow space-y-3">
      <div class="flex items-center justify-between">
        <span class="text-[10px] font-bold uppercase text-purple-400">${f.trigger_type}</span>
        <input type="checkbox" ${f.is_active ? 'checked' : ''} onchange="toggleFlowupRule(${f.id}, this.checked)" class="w-4 h-4 rounded text-purple-600 cursor-pointer">
      </div>
      <h3 class="font-bold text-xs text-white">${f.name}</h3>
      <p class="text-[11px] text-slate-400">${f.delay_description}</p>
      <div class="bg-slate-950 p-2.5 rounded-lg border border-slate-800/80 text-[10px] text-slate-300 italic">
        "${f.message_template}"
      </div>
    </div>
  `).join('');
}

async function toggleFlowupRule(ruleId, isActive) {
  try {
    await apiRequest(`/api/flowups/${ruleId}/toggle`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active: isActive })
    });
    showToast('Régua atualizada!', 'success');
  } catch (err) {
    showToast('Erro: ' + err.message, 'error');
  }
}

function renderFlowupLogs() {
  const tbody = document.getElementById('flowup-logs-tbody');
  if (state.flowupLogs.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="p-6 text-center text-slate-500">Nenhum disparo de flowup registrado ainda.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.flowupLogs.map(l => `
    <tr class="hover:bg-slate-800/30">
      <td class="p-3 font-semibold text-white">${l.lead_name || 'Lead'}</td>
      <td class="p-3 font-mono text-slate-400">${formatPhone(l.phone)}</td>
      <td class="p-3 text-purple-300">${l.flowup_name || 'Régua'}</td>
      <td class="p-3 text-slate-400 truncate max-w-xs" title="${l.message_sent}">${l.message_sent}</td>
      <td class="p-3 text-slate-400">${l.sent_at}</td>
      <td class="p-3 text-center"><span class="px-2 py-0.5 rounded text-[9px] font-semibold bg-emerald-950 text-emerald-400">${l.status}</span></td>
    </tr>
  `).join('');
}

// -------------------------------------------------------------
// MÓDULO TENANT: EQUIPE DA EMPRESA
// -------------------------------------------------------------
async function loadTenantTeam() {
  try {
    const res = await apiRequest('/api/organization/users');
    if (res.success) {
      state.teamUsers = res.data;
      renderTeamTable();
    }
  } catch (err) {
    showToast('Erro ao carregar equipe: ' + err.message, 'error');
  }
}

function renderTeamTable() {
  const tbody = document.getElementById('team-users-tbody');
  tbody.innerHTML = state.teamUsers.map(u => `
    <tr class="hover:bg-slate-800/30">
      <td class="p-3 font-bold text-white">${u.name}</td>
      <td class="p-3 text-slate-300 font-mono">${u.email}</td>
      <td class="p-3">
        <span class="px-2 py-0.5 rounded text-[10px] font-semibold ${u.role === 'company_owner' ? 'bg-indigo-950 text-indigo-300 border border-indigo-800' : 'bg-slate-800 text-slate-300'}">
          ${u.role === 'company_owner' ? 'Proprietário' : 'Colaborador'}
        </span>
      </td>
      <td class="p-3 text-center">
        <span class="px-2 py-0.5 rounded text-[10px] font-bold ${u.status === 'active' ? 'bg-emerald-950 text-emerald-400' : 'bg-rose-950 text-rose-400'}">
          ${u.status === 'active' ? 'Ativo' : 'Inativo'}
        </span>
      </td>
      <td class="p-3 text-right">
        ${u.role !== 'company_owner' ? `
          <button onclick="toggleUserStatus(${u.id}, '${u.status === 'active' ? 'inactive' : 'active'}')" class="text-xs text-slate-400 hover:text-cyan-400 font-semibold">
            ${u.status === 'active' ? 'Desativar' : 'Ativar'}
          </button>
        ` : ''}
      </td>
    </tr>
  `).join('');
}

function openNewCollaboratorModal() {
  document.getElementById('modal-new-collaborator').classList.remove('hidden');
}

function closeNewCollaboratorModal() {
  document.getElementById('modal-new-collaborator').classList.add('hidden');
}

async function handleCreateCollaborator(e) {
  e.preventDefault();
  const name = document.getElementById('ncol-name').value;
  const email = document.getElementById('ncol-email').value;
  const password = document.getElementById('ncol-password').value;
  const role = document.getElementById('ncol-role').value;

  try {
    const res = await apiRequest('/api/organization/users', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, role })
    });
    if (!res.success) throw new Error(res.error);

    showToast('Colaborador adicionado!', 'success');
    closeNewCollaboratorModal();
    e.target.reset();
    loadTenantTeam();
  } catch (err) {
    showToast('Erro: ' + err.message, 'error');
  }
}

async function toggleUserStatus(userId, newStatus) {
  try {
    const res = await apiRequest(`/api/organization/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: newStatus })
    });
    if (res.success) {
      showToast('Status atualizado!', 'success');
      loadTenantTeam();
    }
  } catch (err) {
    showToast('Erro: ' + err.message, 'error');
  }
}

// -------------------------------------------------------------
// MÓDULO TENANT: WEBHOOKS EXCLUSIVOS
// -------------------------------------------------------------
function setupWebhooksTab() {
  const slug = (state.currentUser && state.currentUser.organization_slug) || 'sua-empresa';
  const base = window.location.origin;

  document.getElementById('wh-endpoint-chat').innerText = `${base}/api/webhooks/${slug}/agent-chat`;
  document.getElementById('wh-endpoint-booked').innerText = `${base}/api/webhooks/${slug}/calendar-booked`;
  document.getElementById('wh-endpoint-reschedule').innerText = `${base}/api/webhooks/${slug}/calendar-reschedule`;
  document.getElementById('wh-endpoint-context').innerText = `${base}/api/webhooks/${slug}/lead-context/:phone`;
}

// -------------------------------------------------------------
// MÓDULO TENANT: MÉTRICAS REAIS
// -------------------------------------------------------------
async function loadTenantMetrics() {
  try {
    const res = await apiRequest('/api/metrics');
    if (res.success) {
      state.tenantMetrics = res.data;
      renderTenantMetrics();
    }
  } catch (err) {
    showToast('Erro ao carregar métricas: ' + err.message, 'error');
  }
}

function renderTenantMetrics() {
  const m = state.tenantMetrics;
  document.getElementById('metric-total-leads').innerText = m.totalLeads || 0;
  document.getElementById('metric-total-appts').innerText = m.totalAppointments || 0;
  document.getElementById('metric-pending-tasks').innerText = m.pendingTasks || 0;
  document.getElementById('metric-revenue').innerText = formatCurrency(m.totalRevenue || 0);

  const container = document.getElementById('metrics-funnel-breakdown');
  if (!m.totalLeads || m.totalLeads === 0) {
    container.innerHTML = `
      <div class="empty-state-box py-8">
        <i class="fa-solid fa-chart-line"></i>
        <h4 class="text-sm font-semibold text-slate-300 mb-1">Seus indicadores aparecerão aqui quando houver movimentação</h4>
        <p class="text-xs text-slate-500">Cadastre seus primeiros leads ou conecte o webhook do WhatsApp para acompanhar a conversão.</p>
      </div>
    `;
    return;
  }

  const statusMap = {};
  (m.leadsByStatus || []).forEach(item => {
    statusMap[item.status] = item.count;
  });

  const maxCount = Math.max(...Object.values(statusMap), 1);

  container.innerHTML = STAGES.map(stage => {
    const count = statusMap[stage] || 0;
    const pct = Math.round((count / maxCount) * 100);
    return `
      <div class="space-y-1">
        <div class="flex items-center justify-between text-xs">
          <span class="text-slate-300 font-semibold">${formatStageName(stage)}</span>
          <span class="text-slate-400 font-mono">${count} leads</span>
        </div>
        <div class="w-full bg-slate-950 rounded-full h-2.5 overflow-hidden border border-slate-800">
          <div class="bg-gradient-to-r from-cyan-500 to-indigo-500 h-2.5 rounded-full transition-all duration-500" style="width: ${pct}%"></div>
        </div>
      </div>
    `;
  }).join('');
}

// -------------------------------------------------------------
// UTILITÁRIOS E FORMATAÇÃO
// -------------------------------------------------------------
function formatCurrency(val) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);
}

function formatPhone(phone) {
  if (!phone) return '';
  const clean = String(phone).replace(/\D/g, '');
  if (clean.length === 13) {
    return `+${clean.slice(0, 2)} (${clean.slice(2, 4)}) ${clean.slice(4, 9)}-${clean.slice(9)}`;
  }
  if (clean.length === 11) {
    return `(${clean.slice(0, 2)}) ${clean.slice(2, 7)}-${clean.slice(7)}`;
  }
  return phone;
}

function formatStageName(stage) {
  const map = {
    'novo_lead': '1. Novo Lead',
    'qualificado': '2. Qualificado',
    'agendamento_solicitado': '3. Horários Enviados',
    'consulta_agendada': '4. Google Agenda',
    'compareceu': '5. Compareceu / Proposta',
    'fechado': '6. Venda Fechada',
    'perdido': '7. Perdido'
  };
  return map[stage] || stage;
}

function capitalize(str) {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function getInitials(name) {
  if (!name) return 'Z';
  const parts = name.trim().split(' ');
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  const bg = type === 'success' ? 'bg-emerald-600 border-emerald-400' : 
             type === 'error' ? 'bg-rose-600 border-rose-400' : 
             type === 'warning' ? 'bg-amber-600 border-amber-400' : 'bg-slate-800 border-slate-700';

  toast.className = `toast px-4 py-3 rounded-xl border text-white text-xs font-semibold shadow-2xl flex items-center gap-2 ${bg}`;
  toast.innerHTML = `
    <i class="fa-solid ${type === 'success' ? 'fa-check-circle' : type === 'error' ? 'fa-circle-exclamation' : 'fa-bell'}"></i>
    <span>${message}</span>
  `;

  container.appendChild(toast);
  setTimeout(() => toast.remove(), 4000);
}
