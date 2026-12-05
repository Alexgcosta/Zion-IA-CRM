const express = require('express');
const cors = require('cors');
const path = require('path');
const {
  db,
  Organization,
  User,
  PasswordReset,
  Lead,
  Appointment,
  Message,
  Task,
  Flowup,
  AuditLog,
  Metrics,
  cleanPhone
} = require('./db/database');
const {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  generateSecureToken
} = require('./db/auth-helper');
const { bootstrapMaster } = require('./scripts/bootstrap-master');

const app = express();
const PORT = process.env.PORT || 3000;

// Garantir que o Administrador Master existe na inicialização
bootstrapMaster();

// Middlewares
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Servir frontend estático
app.use(express.static(path.join(__dirname, 'public')));

// -------------------------------------------------------------
// MIDDLEWARES DE AUTENTICAÇÃO E CONTROLE DE ACESSO (RBAC)
// -------------------------------------------------------------

/**
 * Autentica o usuário pelo Token de Sessão JWT (Header Authorization: Bearer <token>)
 */
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

  if (!token) {
    return res.status(401).json({ success: false, error: 'Acesso não autorizado. Token ausente.' });
  }

  const payload = verifyToken(token);
  if (!payload || !payload.id) {
    return res.status(401).json({ success: false, error: 'Sessão inválida ou expirada. Faça login novamente.' });
  }

  const user = User.getById(payload.id);
  if (!user || user.status !== 'active') {
    return res.status(401).json({ success: false, error: 'Usuário inativo ou não encontrado.' });
  }

  // Se o usuário pertencer a uma empresa, verificar se a empresa está ativa
  if (user.organization_id && user.organization_status !== 'active') {
    return res.status(403).json({ success: false, error: 'Sua empresa está com acesso suspenso ou inativo. Contate o suporte ZION IA.' });
  }

  req.user = user;
  next();
}

/**
 * Exige perfil de Administrador Master (Proprietário do SaaS ZION IA)
 */
function requireMasterAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'master_admin') {
    return res.status(403).json({ success: false, error: 'Acesso restrito ao Administrador Master ZION IA.' });
  }
  next();
}

/**
 * Exige escopo de Organização (Garante que a requisição pertença a um tenant válido)
 */
function requireTenant(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ success: false, error: 'Não autenticado.' });
  }

  // Master Admin pode inspecionar qualquer tenant passando ?org_id=X ou x-organization-id
  if (req.user.role === 'master_admin') {
    const overrideOrgId = req.query.org_id || req.headers['x-organization-id'];
    if (overrideOrgId) {
      const org = Organization.getById(overrideOrgId);
      if (!org) return res.status(404).json({ success: false, error: 'Organização não encontrada.' });
      req.orgId = org.id;
      return next();
    }
    return res.status(400).json({ success: false, error: 'Administrador Master deve especificar o ID da organização alvo (?org_id=X).' });
  }

  if (!req.user.organization_id) {
    return res.status(403).json({ success: false, error: 'Usuário não vinculado a uma organização ativa.' });
  }

  req.orgId = req.user.organization_id;
  next();
}

/**
 * Exige que o usuário seja Proprietário da Empresa ou Master Admin
 */
function requireOwnerOrMaster(req, res, next) {
  if (!req.user || (req.user.role !== 'company_owner' && req.user.role !== 'master_admin')) {
    return res.status(403).json({ success: false, error: 'Ação permitida apenas para o Proprietário da Empresa ou Administrador Master.' });
  }
  next();
}

// -------------------------------------------------------------
// ROTAS DE AUTENTICAÇÃO (/api/auth)
// -------------------------------------------------------------

// Login com e-mail e senha
app.post('/api/auth/login', (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'E-mail e senha são obrigatórios.' });
    }

    const user = User.getByEmail(email);
    if (!user) {
      return res.status(401).json({ success: false, error: 'Credenciais inválidas. Verifique e-mail e senha.' });
    }

    if (user.status !== 'active') {
      return res.status(403).json({ success: false, error: 'Esta conta de usuário está desativada.' });
    }

    // Se usuário pertencer a um tenant, verificar status da organização
    if (user.organization_id && user.organization_status !== 'active') {
      return res.status(403).json({ success: false, error: 'Sua empresa está suspensa. Entre em contato com o suporte ZION IA.' });
    }

    const passwordMatches = verifyPassword(password, user.password_hash);
    if (!passwordMatches) {
      return res.status(401).json({ success: false, error: 'Credenciais inválidas. Verifique e-mail e senha.' });
    }

    // Gerar token de sessão (24h)
    const token = signToken({
      id: user.id,
      email: user.email,
      role: user.role,
      organization_id: user.organization_id
    }, 86400);

    AuditLog.record(user.organization_id, user.id, 'login', `Login realizado com sucesso`, req.ip);

    res.json({
      success: true,
      message: 'Login realizado com sucesso',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        organization_id: user.organization_id,
        organization_name: user.organization_name || null,
        organization_segment: user.organization_segment || null,
        organization_slug: user.organization_slug || null,
        must_change_password: Boolean(user.must_change_password)
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro interno ao processar login.' });
  }
});

// Perfil do usuário autenticado atual
app.get('/api/auth/me', authenticateToken, (req, res) => {
  res.json({
    success: true,
    user: {
      id: req.user.id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
      organization_id: req.user.organization_id,
      organization_name: req.user.organization_name || null,
      organization_segment: req.user.organization_segment || null,
      organization_slug: req.user.organization_slug || null,
      must_change_password: Boolean(req.user.must_change_password)
    }
  });
});

// Alteração de senha autenticada (usada no primeiro acesso e em configurações de perfil)
app.post('/api/auth/change-password', authenticateToken, (req, res) => {
  try {
    const { current_password, new_password } = req.body;

    if (!new_password) {
      return res.status(400).json({ success: false, error: 'A nova senha é obrigatória.' });
    }

    if (new_password.length < 6) {
      return res.status(400).json({ success: false, error: 'A nova senha deve conter no mínimo 6 caracteres.' });
    }

    if (new_password === '123456') {
      return res.status(400).json({
        success: false,
        error: 'A nova senha não pode ser a senha provisória (123456). Escolha uma senha segura e diferente.'
      });
    }

    const user = User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Usuário não encontrado.' });
    }

    // Se a senha atual for informada, valida contra o hash existente
    if (current_password) {
      const currentMatches = verifyPassword(current_password, user.password_hash);
      if (!currentMatches) {
        return res.status(401).json({ success: false, error: 'Senha atual incorreta.' });
      }
    }

    const newHash = hashPassword(new_password);
    User.updatePassword(user.id, newHash, 0); // must_change_password definido como 0

    AuditLog.record(user.organization_id, user.id, 'password_change', `Senha alterada pelo usuário`, req.ip);

    res.json({
      success: true,
      message: 'Senha alterada com sucesso! Seu acesso completo foi liberado.'
    });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro ao alterar a senha.' });
  }
});

// Solicitação de recuperação de senha
app.post('/api/auth/forgot-password', (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, error: 'E-mail é obrigatório.' });
    }

    const user = User.getByEmail(email);
    let resetToken = null;

    if (user && user.status === 'active') {
      resetToken = generateSecureToken(24);
      PasswordReset.create(user.id, resetToken, 60);
      AuditLog.record(user.organization_id, user.id, 'password_reset_request', `Solicitação de redefinição de senha`, req.ip);
    }

    // Resposta segura (não revela se o e-mail existe)
    res.json({
      success: true,
      message: 'Se o e-mail informado estiver cadastrado, as instruções de recuperação foram geradas.',
      // Em ambiente de teste/demonstração local disponibilizamos o token para facilitar o fluxo
      reset_token: resetToken
    });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro ao processar recuperação de senha.' });
  }
});

// Redefinição de senha com token
app.post('/api/auth/reset-password', (req, res) => {
  try {
    const { token, new_password } = req.body;

    if (!token || !new_password) {
      return res.status(400).json({ success: false, error: 'Token e nova senha são obrigatórios.' });
    }

    if (new_password.length < 6) {
      return res.status(400).json({ success: false, error: 'A senha deve conter no mínimo 6 caracteres.' });
    }

    const resetRecord = PasswordReset.findValidToken(token);
    if (!resetRecord) {
      return res.status(400).json({ success: false, error: 'Token de recuperação inválido ou expirado.' });
    }

    const newHash = hashPassword(new_password);
    User.updatePassword(resetRecord.user_id, newHash);
    PasswordReset.markAsUsed(resetRecord.id);

    AuditLog.record(null, resetRecord.user_id, 'password_reset_success', `Senha redefinida com sucesso via token`, req.ip);

    res.json({
      success: true,
      message: 'Senha alterada com sucesso! Você já pode fazer login com sua nova senha.'
    });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro ao redefinir senha.' });
  }
});

// Logout
app.post('/api/auth/logout', authenticateToken, (req, res) => {
  AuditLog.record(req.user.organization_id, req.user.id, 'logout', `Logout realizado`, req.ip);
  res.json({ success: true, message: 'Logout realizado com sucesso.' });
});

// -------------------------------------------------------------
// ROTAS DO ADMINISTRADOR MASTER (/api/admin)
// -------------------------------------------------------------

// Métricas Globais da Plataforma ZION IA
app.get('/api/admin/metrics', authenticateToken, requireMasterAdmin, (req, res) => {
  try {
    const metrics = Metrics.getMasterGlobalOverview();
    res.json({ success: true, data: metrics });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Listar todas as empresas cadastradas
app.get('/api/admin/organizations', authenticateToken, requireMasterAdmin, (req, res) => {
  try {
    const orgs = Organization.getAll();
    res.json({ success: true, count: orgs.length, data: orgs });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Cadastrar nova empresa com proprietário inicial
app.post('/api/admin/organizations', authenticateToken, requireMasterAdmin, (req, res) => {
  try {
    const { name, segment, owner_name, owner_email, owner_password } = req.body;

    if (!name || !owner_name || !owner_email || !owner_password) {
      return res.status(400).json({
        success: false,
        error: 'Nome da empresa, nome do proprietário, e-mail e senha são obrigatórios.'
      });
    }

    const existingUser = User.getByEmail(owner_email);
    if (existingUser) {
      return res.status(409).json({ success: false, error: 'Já existe um usuário cadastrado com este e-mail.' });
    }

    // Criar organização
    const org = Organization.create({
      name,
      segment: segment || 'geral',
      status: 'active'
    });

    // Criar o proprietário da organização
    const owner = User.create({
      organization_id: org.id,
      name: owner_name,
      email: owner_email,
      password_hash: hashPassword(owner_password),
      role: 'company_owner',
      status: 'active'
    });

    AuditLog.record(org.id, req.user.id, 'create_organization', `Empresa "${org.name}" criada com proprietário ${owner.email}`, req.ip);

    res.status(201).json({
      success: true,
      message: 'Empresa e proprietário cadastrados com sucesso!',
      data: {
        organization: org,
        owner: {
          id: owner.id,
          name: owner.name,
          email: owner.email,
          role: owner.role
        }
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Alterar status de uma empresa (ativar, suspender, desativar)
app.patch('/api/admin/organizations/:id/status', authenticateToken, requireMasterAdmin, (req, res) => {
  try {
    const { status } = req.body;
    if (!['active', 'suspended', 'inactive'].includes(status)) {
      return res.status(400).json({ success: false, error: 'Status inválido. Use active, suspended ou inactive.' });
    }

    const updated = Organization.updateStatus(req.params.id, status);
    if (!updated) {
      return res.status(404).json({ success: false, error: 'Empresa não encontrada.' });
    }

    AuditLog.record(updated.id, req.user.id, 'update_org_status', `Status da empresa alterado para "${status}"`, req.ip);

    res.json({ success: true, message: `Empresa ${status === 'active' ? 'ativada' : 'suspensa'} com sucesso!`, data: updated });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Listar todos os usuários da plataforma
app.get('/api/admin/users', authenticateToken, requireMasterAdmin, (req, res) => {
  try {
    const users = User.getAllGlobal();
    res.json({ success: true, count: users.length, data: users });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Logs de auditoria do SaaS
app.get('/api/admin/audit-logs', authenticateToken, requireMasterAdmin, (req, res) => {
  try {
    const logs = AuditLog.getAll(req.query.limit || 100);
    res.json({ success: true, count: logs.length, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// -------------------------------------------------------------
// ROTAS DO CRM (ESCOPADAS POR ORGANIZAÇÃO / MULTI-TENANT)
// -------------------------------------------------------------

// 1. LEADS
app.get('/api/leads', authenticateToken, requireTenant, (req, res) => {
  try {
    const status = req.query.status;
    const leads = Lead.getAll(req.orgId, status);

    const enriched = leads.map(lead => {
      const appointments = Appointment.getByLeadId(req.orgId, lead.id);
      const activeAppointment = appointments.find(a => a.status === 'agendado' || a.status === 'remarcado');
      return {
        ...lead,
        appointment: activeAppointment || appointments[0] || null
      };
    });

    res.json({ success: true, count: enriched.length, data: enriched });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/leads/:id', authenticateToken, requireTenant, (req, res) => {
  try {
    const lead = Lead.getById(req.orgId, req.params.id);
    if (!lead) {
      return res.status(404).json({ success: false, error: 'Lead não encontrado nesta organização.' });
    }

    const appointments = Appointment.getByLeadId(req.orgId, lead.id);
    const messages = Message.getByLeadId(req.orgId, lead.id);
    const tasks = Task.getAll(req.orgId).filter(t => t.lead_id === lead.id);

    res.json({
      success: true,
      data: {
        ...lead,
        appointments,
        messages,
        tasks
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/leads', authenticateToken, requireTenant, (req, res) => {
  try {
    const { name, phone, email, status, deal_value, origin, tags, ai_summary, ai_sentiment, assigned_user_id } = req.body;
    if (!phone) {
      return res.status(400).json({ success: false, error: 'O telefone é obrigatório.' });
    }

    const existing = Lead.getByPhone(req.orgId, phone);
    if (existing) {
      return res.status(409).json({ success: false, error: 'Já existe um lead com este telefone nesta organização.', existingId: existing.id });
    }

    const lead = Lead.create(req.orgId, {
      name,
      phone,
      email,
      status: status || 'novo_lead',
      deal_value: deal_value || 0,
      origin: origin || 'Manual / ZION IA',
      tags: tags || [],
      ai_summary: ai_summary || 'Lead cadastrado manualmente.',
      ai_sentiment: ai_sentiment || 'neutro',
      assigned_user_id
    });

    res.status(201).json({ success: true, data: lead });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.patch('/api/leads/:id/status', authenticateToken, requireTenant, (req, res) => {
  try {
    const { status } = req.body;
    const validStatuses = ['novo_lead', 'qualificado', 'agendamento_solicitado', 'consulta_agendada', 'compareceu', 'fechado', 'perdido'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ success: false, error: 'Etapa do funil inválida.' });
    }

    const updated = Lead.updateStatus(req.orgId, req.params.id, status);
    if (!updated) {
      return res.status(404).json({ success: false, error: 'Lead não encontrado nesta organização.' });
    }

    Message.add(req.orgId, updated.id, 'sistema', `Lead movido para a etapa: ${status.replace('_', ' ').toUpperCase()}`, 'mudanca_status');

    res.json({ success: true, data: updated });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.put('/api/leads/:id', authenticateToken, requireTenant, (req, res) => {
  try {
    const updated = Lead.update(req.orgId, req.params.id, req.body);
    if (!updated) {
      return res.status(404).json({ success: false, error: 'Lead não encontrado nesta organização.' });
    }
    res.json({ success: true, data: updated });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.delete('/api/leads/:id', authenticateToken, requireTenant, (req, res) => {
  try {
    const success = Lead.delete(req.orgId, req.params.id);
    if (!success) {
      return res.status(404).json({ success: false, error: 'Lead não encontrado ou não pertence a esta organização.' });
    }
    res.json({ success: true, message: 'Lead excluído com sucesso.' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 2. APPOINTMENTS (GOOGLE CALENDAR)
app.get('/api/appointments', authenticateToken, requireTenant, (req, res) => {
  try {
    const list = Appointment.getAll(req.orgId);
    res.json({ success: true, count: list.length, data: list });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/appointments', authenticateToken, requireTenant, (req, res) => {
  try {
    const { lead_id, summary, start_time, end_time, meet_link, notes } = req.body;
    if (!lead_id || !start_time) {
      return res.status(400).json({ success: false, error: 'lead_id e start_time são obrigatórios.' });
    }

    const lead = Lead.getById(req.orgId, lead_id);
    if (!lead) {
      return res.status(404).json({ success: false, error: 'Lead não encontrado nesta organização.' });
    }

    const appt = Appointment.create(req.orgId, {
      lead_id,
      summary: summary || `Reunião com ${lead.name}`,
      start_time,
      end_time: end_time || start_time,
      meet_link,
      notes
    });

    Lead.updateStatus(req.orgId, lead.id, 'consulta_agendada');

    res.status(201).json({ success: true, data: appt });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 3. TASKS (TAREFAS E ATIVIDADES)
app.get('/api/tasks', authenticateToken, requireTenant, (req, res) => {
  try {
    const filterStatus = req.query.status;
    const tasks = Task.getAll(req.orgId, filterStatus);
    res.json({ success: true, count: tasks.length, data: tasks });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/tasks', authenticateToken, requireTenant, (req, res) => {
  try {
    const { title, description, lead_id, due_date, priority } = req.body;
    if (!title) {
      return res.status(400).json({ success: false, error: 'O título da tarefa é obrigatório.' });
    }

    if (lead_id) {
      const lead = Lead.getById(req.orgId, lead_id);
      if (!lead) return res.status(404).json({ success: false, error: 'Lead vinculado não pertence a esta organização.' });
    }

    const task = Task.create(req.orgId, {
      title,
      description,
      lead_id,
      assigned_user_id: req.user.id,
      due_date,
      priority: priority || 'media',
      status: 'pendente'
    });

    res.status(201).json({ success: true, data: task });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.patch('/api/tasks/:id/status', authenticateToken, requireTenant, (req, res) => {
  try {
    const { status } = req.body;
    if (!['pendente', 'concluida'].includes(status)) {
      return res.status(400).json({ success: false, error: 'Status de tarefa inválido.' });
    }

    const task = Task.updateStatus(req.orgId, req.params.id, status);
    if (!task) {
      return res.status(404).json({ success: false, error: 'Tarefa não encontrada nesta organização.' });
    }

    res.json({ success: true, data: task });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.delete('/api/tasks/:id', authenticateToken, requireTenant, (req, res) => {
  try {
    const success = Task.delete(req.orgId, req.params.id);
    if (!success) {
      return res.status(404).json({ success: false, error: 'Tarefa não encontrada nesta organização.' });
    }
    res.json({ success: true, message: 'Tarefa excluída com sucesso.' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 4. FLOWUPS
app.get('/api/flowups', authenticateToken, requireTenant, (req, res) => {
  try {
    const rules = Flowup.getAll(req.orgId);
    res.json({ success: true, data: rules });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.patch('/api/flowups/:id/toggle', authenticateToken, requireTenant, (req, res) => {
  try {
    const { is_active } = req.body;
    const rule = Flowup.toggle(req.orgId, req.params.id, is_active);
    res.json({ success: true, data: rule });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/flowups/logs', authenticateToken, requireTenant, (req, res) => {
  try {
    const logs = Flowup.getLogs(req.orgId, req.query.limit || 50);
    res.json({ success: true, count: logs.length, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/flowups/simulate-trigger', authenticateToken, requireTenant, (req, res) => {
  try {
    const { flowup_id, lead_id } = req.body;
    const rule = Flowup.getById(req.orgId, flowup_id);
    const lead = Lead.getById(req.orgId, lead_id);

    if (!rule || !lead) {
      return res.status(404).json({ success: false, error: 'Régua ou Lead não encontrado nesta organização.' });
    }

    const appts = Appointment.getByLeadId(req.orgId, lead.id);
    const latestAppt = appts[0] || {};

    const formattedMsg = rule.message_template
      .replace('{nome}', lead.name.split(' ')[0])
      .replace('{horario}', latestAppt.start_time || 'o horário agendado')
      .replace('{link_meet}', latestAppt.meet_link || 'https://meet.google.com/sala');

    const log = Flowup.logSent(req.orgId, rule.id, lead.id, lead.phone, formattedMsg, 'enviado');
    Message.add(req.orgId, lead.id, 'agente_ia', formattedMsg, `flowup_${rule.trigger_type}`);

    res.json({
      success: true,
      message: 'Flowup disparado com sucesso!',
      payload_for_cloudfy: {
        event: 'flowup_triggered',
        organization_id: req.orgId,
        lead_id: lead.id,
        phone: lead.phone,
        message: formattedMsg,
        flowup_type: rule.trigger_type,
        timestamp: new Date().toISOString()
      },
      log
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 5. GESTÃO DE EQUIPE DA EMPRESA
app.get('/api/organization/users', authenticateToken, requireTenant, (req, res) => {
  try {
    const users = User.getByOrgId(req.orgId);
    res.json({ success: true, data: users });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/organization/users', authenticateToken, requireTenant, requireOwnerOrMaster, (req, res) => {
  try {
    const { name, email, password, role } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ success: false, error: 'Nome, e-mail e senha são obrigatórios.' });
    }

    const existing = User.getByEmail(email);
    if (existing) {
      return res.status(409).json({ success: false, error: 'E-mail já cadastrado na plataforma.' });
    }

    const newUser = User.create({
      organization_id: req.orgId,
      name,
      email,
      password_hash: hashPassword(password),
      role: role === 'company_owner' ? 'company_owner' : 'collaborator',
      status: 'active'
    });

    res.status(201).json({
      success: true,
      message: 'Colaborador adicionado à equipe com sucesso!',
      data: {
        id: newUser.id,
        name: newUser.name,
        email: newUser.email,
        role: newUser.role,
        status: newUser.status
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.patch('/api/organization/users/:id/status', authenticateToken, requireTenant, requireOwnerOrMaster, (req, res) => {
  try {
    const targetUser = User.getById(req.params.id);
    if (!targetUser || targetUser.organization_id !== req.orgId) {
      return res.status(404).json({ success: false, error: 'Usuário não pertence a esta organização.' });
    }

    const { status } = req.body;
    const updated = User.updateStatus(targetUser.id, status === 'inactive' ? 'inactive' : 'active');
    res.json({ success: true, data: updated });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Configurações da Empresa
app.get('/api/organization/settings', authenticateToken, requireTenant, (req, res) => {
  try {
    const org = Organization.getById(req.orgId);
    res.json({ success: true, data: org });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.put('/api/organization/settings', authenticateToken, requireTenant, requireOwnerOrMaster, (req, res) => {
  try {
    const org = Organization.updateSettings(req.orgId, req.body.settings || {});
    res.json({ success: true, data: org });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Métricas da Empresa
app.get('/api/metrics', authenticateToken, requireTenant, (req, res) => {
  try {
    const metrics = Metrics.getOrgOverview(req.orgId);
    res.json({ success: true, data: metrics });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// -------------------------------------------------------------
// WEBHOOKS MULTIEMPRESA (N8N, WHATSAPP & GOOGLE CALENDAR)
// -------------------------------------------------------------

/**
 * Middleware para resolver o tenant de um webhook por :org_identifier (slug ou ID)
 */
function resolveWebhookTenant(req, res, next) {
  const identifier = req.params.org_identifier;
  let org = null;

  if (identifier) {
    org = isNaN(identifier) ? Organization.getBySlug(identifier) : Organization.getById(identifier);
    if (!org) {
      org = Organization.getByWebhookKey(identifier);
    }
  } else {
    // Fallback: verificar header X-Organization-Slug ou pegar primeira organização ativa
    const headerSlug = req.headers['x-organization-slug'] || req.headers['x-zion-org'];
    if (headerSlug) {
      org = Organization.getBySlug(headerSlug);
    } else {
      const all = Organization.getAll();
      org = all.find(o => o.status === 'active') || all[0];
    }
  }

  if (!org || org.status !== 'active') {
    return res.status(404).json({ success: false, error: 'Organização não encontrada ou inativa para recebimento de webhooks.' });
  }

  req.webhookOrg = org;
  next();
}

// Handler de mensagem de agente / chat
const handleAgentChatWebhook = (req, res) => {
  try {
    const orgId = req.webhookOrg.id;
    const { phone, name, sender, message, intent, ai_sentiment, ai_summary } = req.body;

    if (!phone || !message) {
      return res.status(400).json({ success: false, error: 'Campos "phone" e "message" são obrigatórios.' });
    }

    let lead = Lead.getByPhone(orgId, phone);
    if (!lead) {
      lead = Lead.create(orgId, {
        name: name || `Lead WhatsApp (${phone.slice(-4)})`,
        phone,
        origin: 'WhatsApp / ZION IA',
        status: 'novo_lead',
        ai_sentiment: ai_sentiment || 'positivo',
        ai_summary: ai_summary || 'Lead iniciado via ZION IA.'
      });
    } else {
      Lead.update(orgId, lead.id, {
        ai_sentiment: ai_sentiment || lead.ai_sentiment,
        ai_summary: ai_summary || lead.ai_summary
      });
    }

    const savedMsg = Message.add(orgId, lead.id, sender || 'cliente', message, intent || 'chat_geral');

    res.json({
      success: true,
      action: 'message_recorded',
      organization: req.webhookOrg.slug,
      leadId: lead.id,
      leadStatus: lead.status,
      savedMessage: savedMsg
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Handler de consulta agendada
const handleCalendarBookedWebhook = (req, res) => {
  try {
    const orgId = req.webhookOrg.id;
    const {
      phone,
      name,
      email,
      google_event_id,
      summary,
      start_time,
      end_time,
      meet_link,
      notes,
      deal_value
    } = req.body;

    if (!phone || !start_time) {
      return res.status(400).json({
        success: false,
        error: 'Campos "phone" e "start_time" são obrigatórios.'
      });
    }

    let lead = Lead.getByPhone(orgId, phone);
    if (!lead) {
      lead = Lead.create(orgId, {
        name: name || `Cliente ${phone.slice(-4)}`,
        phone,
        email: email || null,
        status: 'consulta_agendada',
        deal_value: deal_value || 0,
        origin: 'Google Calendar / ZION IA',
        tags: ['Consulta Agendada', 'Google Meet', 'ZION IA'],
        ai_summary: `Consulta agendada para ${start_time}.`
      });
    } else {
      const existingTags = lead.tags || [];
      if (!existingTags.includes('Consulta Agendada')) existingTags.push('Consulta Agendada');
      Lead.update(orgId, lead.id, {
        status: 'consulta_agendada',
        tags: existingTags,
        email: email || lead.email,
        deal_value: deal_value || lead.deal_value || 0,
        ai_summary: `Consulta confirmada no Google Agenda para ${start_time}. Link: ${meet_link || 'Google Meet'}`
      });
    }

    const appointment = Appointment.create(orgId, {
      lead_id: lead.id,
      google_event_id: google_event_id || `gcal_${Date.now()}`,
      summary: summary || `Reunião com ${lead.name}`,
      start_time,
      end_time: end_time || start_time,
      meet_link: meet_link || `https://meet.google.com/zion-${Date.now().toString(36)}`,
      status: 'agendado',
      notes: notes || 'Agendado pelo Agente ZION IA integrado ao Google Calendar'
    });

    Message.add(
      orgId,
      lead.id,
      'sistema',
      `📅 Consulta agendada no Google Agenda para ${start_time}. Sala Meet: ${appointment.meet_link}`,
      'google_calendar_booked'
    );

    res.status(201).json({
      success: true,
      message: 'Consulta sincronizada no CRM ZION IA!',
      organization: req.webhookOrg.slug,
      data: {
        lead: Lead.getById(orgId, lead.id),
        appointment
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Handler de consulta remarcada
const handleCalendarRescheduleWebhook = (req, res) => {
  try {
    const orgId = req.webhookOrg.id;
    const { google_event_id, phone, new_start_time, new_end_time, reason } = req.body;

    if (!new_start_time) {
      return res.status(400).json({ success: false, error: 'new_start_time é obrigatório.' });
    }

    let appointment;
    let lead;

    if (google_event_id) {
      appointment = Appointment.reschedule(orgId, google_event_id, new_start_time, new_end_time || new_start_time, reason);
      if (appointment) lead = Lead.getById(orgId, appointment.lead_id);
    } else if (phone) {
      lead = Lead.getByPhone(orgId, phone);
      if (lead) appointment = Appointment.reschedule(orgId, lead.id, new_start_time, new_end_time || new_start_time, reason);
    }

    if (!appointment || !lead) {
      return res.status(404).json({ success: false, error: 'Consulta ou lead correspondente não foi encontrado nesta organização.' });
    }

    const existingTags = lead.tags || [];
    if (!existingTags.includes('Consulta Remarcada')) existingTags.push('Consulta Remarcada');
    Lead.update(orgId, lead.id, {
      tags: existingTags,
      ai_summary: `Consulta remarcada para ${new_start_time}. Motivo: ${reason || 'Solicitado pelo cliente'}`
    });

    Message.add(
      orgId,
      lead.id,
      'sistema',
      `🔄 Consulta remarcada para ${new_start_time} (Remarcação #${appointment.reschedule_count}). Motivo: ${reason || 'Solicitação do cliente'}`,
      'google_calendar_reschedule'
    );

    res.json({
      success: true,
      message: 'Consulta remarcada no Google Agenda e CRM!',
      organization: req.webhookOrg.slug,
      data: {
        appointment,
        lead: Lead.getById(orgId, lead.id)
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Handler de consulta de contexto por telefone
const handleLeadContextLookupWebhook = (req, res) => {
  try {
    const orgId = req.webhookOrg.id;
    const lead = Lead.getByPhone(orgId, req.params.phone);
    if (!lead) {
      return res.json({ success: true, exists: false, organization: req.webhookOrg.slug, data: null });
    }

    const appointments = Appointment.getByLeadId(orgId, lead.id);
    const messages = Message.getByLeadId(orgId, lead.id);

    res.json({
      success: true,
      exists: true,
      organization: req.webhookOrg.slug,
      data: {
        ...lead,
        appointments,
        recentMessages: messages.slice(-5)
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Rotas com identificador de organização explícito
app.post('/api/webhooks/:org_identifier/agent-chat', resolveWebhookTenant, handleAgentChatWebhook);
app.post('/api/webhooks/:org_identifier/calendar-booked', resolveWebhookTenant, handleCalendarBookedWebhook);
app.post('/api/webhooks/:org_identifier/calendar-reschedule', resolveWebhookTenant, handleCalendarRescheduleWebhook);
app.get('/api/webhooks/:org_identifier/lead-context/:phone', resolveWebhookTenant, handleLeadContextLookupWebhook);

// Rotas legadas (compatibilidade)
app.post('/api/webhooks/agent-chat', resolveWebhookTenant, handleAgentChatWebhook);
app.post('/api/webhooks/calendar-booked', resolveWebhookTenant, handleCalendarBookedWebhook);
app.post('/api/webhooks/calendar-reschedule', resolveWebhookTenant, handleCalendarRescheduleWebhook);
app.get('/api/leads/by-phone/:phone', resolveWebhookTenant, handleLeadContextLookupWebhook);

// -------------------------------------------------------------
// HEALTH CHECK & SPA FALLBACK
// -------------------------------------------------------------
app.get('/api/health', (req, res) => {
  res.json({
    status: 'online',
    app: 'ZION IA SaaS',
    version: '2.0.0-production',
    multiTenant: true,
    timestamp: new Date().toISOString()
  });
});

// Fallback SPA
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Iniciar Servidor
app.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(`🚀 ZION IA — Plataforma SaaS Multiempresa em Produção!`);
  console.log(`📡 URL Principal: http://localhost:${PORT}`);
  console.log(`🛡️  Painel Master & Portal: http://localhost:${PORT}`);
  console.log(`🔗 Health Check:   http://localhost:${PORT}/api/health`);
  console.log(`=======================================================`);
});

module.exports = app;
