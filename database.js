const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const { generateSecureToken } = require('./auth-helper');

const dbPath = path.join(__dirname, 'crm.sqlite');
const db = new DatabaseSync(dbPath);

// Enable WAL mode and foreign keys for high performance and reliability
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

// Initialize Multi-Tenant Schema
function initSchema() {
  // Migração suave: se tabelas antigas existirem sem organization_id, descarta-as para criar schema limpo
  try {
    const leadsCols = db.prepare("PRAGMA table_info(leads)").all().map(c => c.name);
    if (leadsCols.length > 0 && !leadsCols.includes('organization_id')) {
      db.exec(`
        DROP TABLE IF EXISTS flowup_logs;
        DROP TABLE IF EXISTS flowups;
        DROP TABLE IF EXISTS messages;
        DROP TABLE IF EXISTS appointments;
        DROP TABLE IF EXISTS tasks;
        DROP TABLE IF EXISTS leads;
      `);
    }
  } catch (err) {}

  db.exec(`
    -- Tabela de Organizações / Empresas (Multi-Tenant)
    CREATE TABLE IF NOT EXISTS organizations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      segment TEXT NOT NULL DEFAULT 'geral', -- 'estetica', 'imobiliaria', 'geral'
      status TEXT NOT NULL DEFAULT 'active', -- 'active', 'suspended', 'inactive'
      webhook_key TEXT UNIQUE NOT NULL,
      settings TEXT DEFAULT '{}',
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    -- Tabela de Usuários (RBAC: master_admin, company_owner, collaborator)
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER REFERENCES organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'collaborator', -- 'master_admin', 'company_owner', 'collaborator'
      status TEXT NOT NULL DEFAULT 'active', -- 'active', 'inactive'
      must_change_password INTEGER DEFAULT 0, -- 1 indica que deve alterar a senha no primeiro login
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    -- Tabela de Recuperação de Senha
    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token TEXT UNIQUE NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    -- Tabela de Leads isolada por Organização
    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      assigned_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT,
      status TEXT NOT NULL DEFAULT 'novo_lead',
      deal_value REAL DEFAULT 0.0,
      origin TEXT DEFAULT 'WhatsApp / Agente ZION IA',
      tags TEXT DEFAULT '[]',
      ai_summary TEXT,
      ai_sentiment TEXT DEFAULT 'positivo',
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime')),
      UNIQUE(organization_id, phone)
    );

    -- Tabela de Consultas e Agendamentos Google Calendar
    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      google_event_id TEXT,
      summary TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      meet_link TEXT,
      status TEXT DEFAULT 'agendado', -- 'agendado', 'remarcado', 'compareceu', 'no_show', 'cancelado'
      reschedule_count INTEGER DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    -- Tabela de Mensagens e Transcrições
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      sender TEXT NOT NULL, -- 'cliente', 'agente_ia', 'humano', 'sistema'
      content TEXT NOT NULL,
      intent TEXT,
      timestamp TEXT DEFAULT (datetime('now', 'localtime'))
    );

    -- Tabela de Tarefas e Atividades do Lead / Empresa
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
      assigned_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT,
      due_date TEXT,
      priority TEXT DEFAULT 'media', -- 'baixa', 'media', 'alta'
      status TEXT DEFAULT 'pendente', -- 'pendente', 'concluida'
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    -- Tabela de Réguas de Flowup por Organização
    CREATE TABLE IF NOT EXISTS flowups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      delay_description TEXT NOT NULL,
      message_template TEXT NOT NULL,
      is_active INTEGER DEFAULT 1,
      execution_count INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    -- Tabela de Logs de Flowups Enviados
    CREATE TABLE IF NOT EXISTS flowup_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      flowup_id INTEGER REFERENCES flowups(id) ON DELETE SET NULL,
      lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
      phone TEXT NOT NULL,
      message_sent TEXT NOT NULL,
      status TEXT DEFAULT 'enviado',
      sent_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    -- Tabela de Logs de Auditoria para o Administrador Master
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      details TEXT,
      ip TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    -- Índices de Performance Multi-Tenant
    CREATE INDEX IF NOT EXISTS idx_leads_org ON leads(organization_id);
    CREATE INDEX IF NOT EXISTS idx_leads_org_status ON leads(organization_id, status);
    CREATE INDEX IF NOT EXISTS idx_appointments_org ON appointments(organization_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_org ON tasks(organization_id);
    CREATE INDEX IF NOT EXISTS idx_flowups_org ON flowups(organization_id);
    CREATE INDEX IF NOT EXISTS idx_users_org ON users(organization_id);
  `);

  try {
    db.exec(`ALTER TABLE users ADD COLUMN must_change_password INTEGER DEFAULT 0;`);
  } catch (err) {}
}

initSchema();

// -------------------------------------------------------------
// MODEL: ORGANIZATIONS (EMPRESAS / TENANTS)
// -------------------------------------------------------------
const Organization = {
  getAll: () => {
    const stmt = db.prepare(`
      SELECT o.*, 
        (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id) as user_count,
        (SELECT COUNT(*) FROM leads l WHERE l.organization_id = o.id) as lead_count,
        (SELECT COUNT(*) FROM appointments a WHERE a.organization_id = o.id) as appt_count
      FROM organizations o
      ORDER BY o.created_at DESC
    `);
    return stmt.all().map(formatOrg);
  },

  getById: (id) => {
    const stmt = db.prepare('SELECT * FROM organizations WHERE id = ?');
    const org = stmt.get(Number(id));
    return org ? formatOrg(org) : null;
  },

  getBySlug: (slug) => {
    const stmt = db.prepare('SELECT * FROM organizations WHERE slug = ?');
    const org = stmt.get(slug);
    return org ? formatOrg(org) : null;
  },

  getByWebhookKey: (key) => {
    const stmt = db.prepare('SELECT * FROM organizations WHERE webhook_key = ?');
    const org = stmt.get(key);
    return org ? formatOrg(org) : null;
  },

  create: (data) => {
    const rawName = data.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const slug = (data.slug || rawName.replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')).trim();
    const webhookKey = data.webhook_key || `zion_${generateSecureToken(16)}`;
    const settingsStr = typeof data.settings === 'string' ? data.settings : JSON.stringify(data.settings || {});

    const stmt = db.prepare(`
      INSERT INTO organizations (name, slug, segment, status, webhook_key, settings)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const res = stmt.run(
      data.name,
      slug,
      data.segment || 'geral',
      data.status || 'active',
      webhookKey,
      settingsStr
    );

    const newOrg = Organization.getById(res.lastInsertRowid);

    // Criar réguas de flowup padrão para a nova empresa
    Flowup.createDefaultRules(newOrg.id);

    return newOrg;
  },

  updateStatus: (id, status) => {
    const stmt = db.prepare(`
      UPDATE organizations 
      SET status = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `);
    stmt.run(status, Number(id));
    return Organization.getById(id);
  },

  updateSettings: (id, settings) => {
    const stmt = db.prepare(`
      UPDATE organizations 
      SET settings = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `);
    const settingsStr = typeof settings === 'string' ? settings : JSON.stringify(settings);
    stmt.run(settingsStr, Number(id));
    return Organization.getById(id);
  }
};

// -------------------------------------------------------------
// MODEL: USERS (USUÁRIOS & RBAC)
// -------------------------------------------------------------
const User = {
  getById: (id) => {
    const stmt = db.prepare(`
      SELECT u.id, u.organization_id, u.name, u.email, u.password_hash, u.role, u.status, u.must_change_password, u.created_at,
             o.name as organization_name, o.slug as organization_slug, o.segment as organization_segment, o.status as organization_status
      FROM users u
      LEFT JOIN organizations o ON u.organization_id = o.id
      WHERE u.id = ?
    `);
    return stmt.get(Number(id));
  },

  findById: (id) => {
    const stmt = db.prepare(`
      SELECT u.*, 
             o.name as organization_name, o.slug as organization_slug, o.segment as organization_segment, o.status as organization_status
      FROM users u
      LEFT JOIN organizations o ON u.organization_id = o.id
      WHERE u.id = ?
    `);
    return stmt.get(Number(id));
  },

  getByEmail: (email) => {
    const stmt = db.prepare(`
      SELECT u.*, 
             o.name as organization_name, o.slug as organization_slug, o.segment as organization_segment, o.status as organization_status
      FROM users u
      LEFT JOIN organizations o ON u.organization_id = o.id
      WHERE LOWER(u.email) = LOWER(?)
    `);
    return stmt.get(email.trim());
  },

  getByOrgId: (orgId) => {
    const stmt = db.prepare(`
      SELECT id, organization_id, name, email, role, status, must_change_password, created_at
      FROM users
      WHERE organization_id = ?
      ORDER BY role ASC, name ASC
    `);
    return stmt.all(Number(orgId));
  },

  getAllGlobal: () => {
    const stmt = db.prepare(`
      SELECT u.id, u.organization_id, u.name, u.email, u.role, u.status, u.must_change_password, u.created_at,
             o.name as organization_name
      FROM users u
      LEFT JOIN organizations o ON u.organization_id = o.id
      ORDER BY u.created_at DESC
    `);
    return stmt.all();
  },

  create: (data) => {
    const stmt = db.prepare(`
      INSERT INTO users (organization_id, name, email, password_hash, role, status, must_change_password)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const res = stmt.run(
      data.organization_id ? Number(data.organization_id) : null,
      data.name,
      data.email.trim().toLowerCase(),
      data.password_hash,
      data.role || 'collaborator',
      data.status || 'active',
      data.must_change_password ? 1 : 0
    );

    return User.getById(res.lastInsertRowid);
  },

  updatePassword: (id, passwordHash, mustChange = 0) => {
    const stmt = db.prepare(`
      UPDATE users 
      SET password_hash = ?, must_change_password = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `);
    stmt.run(passwordHash, mustChange ? 1 : 0, Number(id));
    return User.getById(id);
  },

  setMustChangePassword: (id, mustChange = 1) => {
    const stmt = db.prepare(`
      UPDATE users 
      SET must_change_password = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `);
    stmt.run(mustChange ? 1 : 0, Number(id));
    return User.getById(id);
  },

  updateStatus: (id, status) => {
    const stmt = db.prepare(`
      UPDATE users 
      SET status = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `);
    stmt.run(status, Number(id));
    return User.getById(id);
  }
};

// -------------------------------------------------------------
// MODEL: PASSWORD RESETS
// -------------------------------------------------------------
const PasswordReset = {
  create: (userId, token, expiresInMinutes = 60) => {
    const expiresAt = new Date(Date.now() + expiresInMinutes * 60000).toISOString();
    const stmt = db.prepare(`
      INSERT INTO password_resets (user_id, token, expires_at)
      VALUES (?, ?, ?)
    `);
    const res = stmt.run(Number(userId), token, expiresAt);
    return res.lastInsertRowid;
  },

  findValidToken: (token) => {
    const stmt = db.prepare(`
      SELECT * FROM password_resets
      WHERE token = ? AND used = 0 AND expires_at > datetime('now', 'localtime')
    `);
    return stmt.get(token);
  },

  markAsUsed: (id) => {
    const stmt = db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?');
    stmt.run(Number(id));
  }
};

// -------------------------------------------------------------
// MODEL: LEADS (ISOLADOS POR ORGANIZAÇÃO)
// -------------------------------------------------------------
const Lead = {
  getAll: (orgId, statusFilter) => {
    let query = 'SELECT * FROM leads WHERE organization_id = ? ORDER BY updated_at DESC';
    if (statusFilter && statusFilter !== 'todos') {
      const stmt = db.prepare('SELECT * FROM leads WHERE organization_id = ? AND status = ? ORDER BY updated_at DESC');
      return stmt.all(Number(orgId), statusFilter).map(formatLead);
    }
    const stmt = db.prepare(query);
    return stmt.all(Number(orgId)).map(formatLead);
  },

  getById: (orgId, id) => {
    const stmt = db.prepare('SELECT * FROM leads WHERE organization_id = ? AND id = ?');
    const lead = stmt.get(Number(orgId), Number(id));
    return lead ? formatLead(lead) : null;
  },

  getByPhone: (orgId, phone) => {
    const clean = cleanPhone(phone);
    const stmt = db.prepare('SELECT * FROM leads WHERE organization_id = ? AND (phone = ? OR phone LIKE ?)');
    const lead = stmt.get(Number(orgId), clean, `%${clean.slice(-8)}%`);
    return lead ? formatLead(lead) : null;
  },

  create: (orgId, data) => {
    const clean = cleanPhone(data.phone);
    const tagsStr = typeof data.tags === 'string' ? data.tags : JSON.stringify(data.tags || []);

    const stmt = db.prepare(`
      INSERT INTO leads (organization_id, assigned_user_id, name, phone, email, status, deal_value, origin, tags, ai_summary, ai_sentiment)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const res = stmt.run(
      Number(orgId),
      data.assigned_user_id ? Number(data.assigned_user_id) : null,
      data.name || 'Novo Lead',
      clean,
      data.email || null,
      data.status || 'novo_lead',
      Number(data.deal_value) || 0,
      data.origin || 'WhatsApp / Agente ZION IA',
      tagsStr,
      data.ai_summary || 'Lead iniciado via ZION IA.',
      data.ai_sentiment || 'positivo'
    );

    return Lead.getById(orgId, res.lastInsertRowid);
  },

  update: (orgId, id, data) => {
    const current = Lead.getById(orgId, id);
    if (!current) return null;

    const tagsStr = data.tags !== undefined ? (typeof data.tags === 'string' ? data.tags : JSON.stringify(data.tags)) : JSON.stringify(current.tags);

    const stmt = db.prepare(`
      UPDATE leads
      SET name = COALESCE(?, name),
          phone = COALESCE(?, phone),
          email = COALESCE(?, email),
          status = COALESCE(?, status),
          deal_value = COALESCE(?, deal_value),
          origin = COALESCE(?, origin),
          tags = COALESCE(?, tags),
          ai_summary = COALESCE(?, ai_summary),
          ai_sentiment = COALESCE(?, ai_sentiment),
          assigned_user_id = COALESCE(?, assigned_user_id),
          updated_at = datetime('now', 'localtime')
      WHERE organization_id = ? AND id = ?
    `);

    stmt.run(
      data.name !== undefined ? data.name : null,
      data.phone !== undefined ? cleanPhone(data.phone) : null,
      data.email !== undefined ? data.email : null,
      data.status !== undefined ? data.status : null,
      data.deal_value !== undefined ? Number(data.deal_value) : null,
      data.origin !== undefined ? data.origin : null,
      tagsStr,
      data.ai_summary !== undefined ? data.ai_summary : null,
      data.ai_sentiment !== undefined ? data.ai_sentiment : null,
      data.assigned_user_id !== undefined ? Number(data.assigned_user_id) : null,
      Number(orgId),
      Number(id)
    );

    return Lead.getById(orgId, id);
  },

  updateStatus: (orgId, id, newStatus) => {
    const stmt = db.prepare(`
      UPDATE leads
      SET status = ?, updated_at = datetime('now', 'localtime')
      WHERE organization_id = ? AND id = ?
    `);
    stmt.run(newStatus, Number(orgId), Number(id));
    return Lead.getById(orgId, id);
  },

  delete: (orgId, id) => {
    const stmt = db.prepare('DELETE FROM leads WHERE organization_id = ? AND id = ?');
    const res = stmt.run(Number(orgId), Number(id));
    return res.changes > 0;
  }
};

// -------------------------------------------------------------
// MODEL: APPOINTMENTS (CONSULTAS GOOGLE CALENDAR)
// -------------------------------------------------------------
const Appointment = {
  getByLeadId: (orgId, leadId) => {
    const stmt = db.prepare('SELECT * FROM appointments WHERE organization_id = ? AND lead_id = ? ORDER BY start_time DESC');
    return stmt.all(Number(orgId), Number(leadId));
  },

  getById: (orgId, id) => {
    const stmt = db.prepare('SELECT * FROM appointments WHERE organization_id = ? AND id = ?');
    return stmt.get(Number(orgId), Number(id));
  },

  getAll: (orgId) => {
    const stmt = db.prepare(`
      SELECT a.*, l.name as lead_name, l.phone as lead_phone, l.status as lead_status
      FROM appointments a
      JOIN leads l ON a.lead_id = l.id
      WHERE a.organization_id = ?
      ORDER BY a.start_time ASC
    `);
    return stmt.all(Number(orgId));
  },

  create: (orgId, data) => {
    const stmt = db.prepare(`
      INSERT INTO appointments (organization_id, lead_id, google_event_id, summary, start_time, end_time, meet_link, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const res = stmt.run(
      Number(orgId),
      Number(data.lead_id),
      data.google_event_id || `gcal_${Date.now()}`,
      data.summary || 'Consulta ZION IA',
      data.start_time,
      data.end_time || data.start_time,
      data.meet_link || `https://meet.google.com/zion-${Math.random().toString(36).substring(2, 6)}`,
      data.status || 'agendado',
      data.notes || 'Agendado automaticamente pelo Agente ZION IA'
    );

    return Appointment.getById(orgId, res.lastInsertRowid);
  },

  reschedule: (orgId, eventIdOrLeadId, newStartTime, newEndTime, notes) => {
    let appt;
    if (typeof eventIdOrLeadId === 'string' && eventIdOrLeadId.startsWith('gcal_')) {
      const updateStmt = db.prepare(`
        UPDATE appointments
        SET start_time = ?,
            end_time = ?,
            status = 'remarcado',
            reschedule_count = reschedule_count + 1,
            notes = COALESCE(?, notes),
            updated_at = datetime('now', 'localtime')
        WHERE organization_id = ? AND google_event_id = ?
      `);
      updateStmt.run(newStartTime, newEndTime || newStartTime, notes || null, Number(orgId), eventIdOrLeadId);
      const selStmt = db.prepare('SELECT * FROM appointments WHERE organization_id = ? AND google_event_id = ?');
      appt = selStmt.get(Number(orgId), eventIdOrLeadId);
    } else {
      const updateStmt = db.prepare(`
        UPDATE appointments
        SET start_time = ?,
            end_time = ?,
            status = 'remarcado',
            reschedule_count = reschedule_count + 1,
            notes = COALESCE(?, notes),
            updated_at = datetime('now', 'localtime')
        WHERE organization_id = ? AND lead_id = ?
      `);
      updateStmt.run(newStartTime, newEndTime || newStartTime, notes || null, Number(orgId), Number(eventIdOrLeadId));
      const selStmt = db.prepare('SELECT * FROM appointments WHERE organization_id = ? AND lead_id = ? ORDER BY updated_at DESC LIMIT 1');
      appt = selStmt.get(Number(orgId), Number(eventIdOrLeadId));
    }
    return appt;
  }
};

// -------------------------------------------------------------
// MODEL: MESSAGES (TRANSCRIÇÕES DO CHAT)
// -------------------------------------------------------------
const Message = {
  getByLeadId: (orgId, leadId) => {
    const stmt = db.prepare('SELECT * FROM messages WHERE organization_id = ? AND lead_id = ? ORDER BY timestamp ASC');
    return stmt.all(Number(orgId), Number(leadId));
  },

  add: (orgId, leadId, sender, content, intent = null) => {
    const stmt = db.prepare(`
      INSERT INTO messages (organization_id, lead_id, sender, content, intent, timestamp)
      VALUES (?, ?, ?, ?, ?, datetime('now', 'localtime'))
    `);
    const res = stmt.run(Number(orgId), Number(leadId), sender, content, intent);
    const selStmt = db.prepare('SELECT * FROM messages WHERE id = ?');
    return selStmt.get(res.lastInsertRowid);
  }
};

// -------------------------------------------------------------
// MODEL: TASKS (TAREFAS E ATIVIDADES)
// -------------------------------------------------------------
const Task = {
  getAll: (orgId, filterStatus) => {
    let query = `
      SELECT t.*, l.name as lead_name, l.phone as lead_phone, u.name as assigned_user_name
      FROM tasks t
      LEFT JOIN leads l ON t.lead_id = l.id
      LEFT JOIN users u ON t.assigned_user_id = u.id
      WHERE t.organization_id = ?
    `;
    if (filterStatus && filterStatus !== 'todas') {
      query += ' AND t.status = ? ORDER BY t.due_date ASC, t.id DESC';
      return db.prepare(query).all(Number(orgId), filterStatus);
    }
    query += ' ORDER BY t.due_date ASC, t.id DESC';
    return db.prepare(query).all(Number(orgId));
  },

  getById: (orgId, id) => {
    const stmt = db.prepare('SELECT * FROM tasks WHERE organization_id = ? AND id = ?');
    return stmt.get(Number(orgId), Number(id));
  },

  create: (orgId, data) => {
    const stmt = db.prepare(`
      INSERT INTO tasks (organization_id, lead_id, assigned_user_id, title, description, due_date, priority, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const res = stmt.run(
      Number(orgId),
      data.lead_id ? Number(data.lead_id) : null,
      data.assigned_user_id ? Number(data.assigned_user_id) : null,
      data.title,
      data.description || null,
      data.due_date || null,
      data.priority || 'media',
      data.status || 'pendente'
    );
    return Task.getById(orgId, res.lastInsertRowid);
  },

  updateStatus: (orgId, id, status) => {
    const stmt = db.prepare(`
      UPDATE tasks 
      SET status = ?, updated_at = datetime('now', 'localtime')
      WHERE organization_id = ? AND id = ?
    `);
    stmt.run(status, Number(orgId), Number(id));
    return Task.getById(orgId, id);
  },

  delete: (orgId, id) => {
    const stmt = db.prepare('DELETE FROM tasks WHERE organization_id = ? AND id = ?');
    const res = stmt.run(Number(orgId), Number(id));
    return res.changes > 0;
  }
};

// -------------------------------------------------------------
// MODEL: FLOWUPS (RÉGUAS DE RELACIONAMENTO AUTOMÁTICO)
// -------------------------------------------------------------
const Flowup = {
  getAll: (orgId) => {
    const stmt = db.prepare('SELECT * FROM flowups WHERE organization_id = ? ORDER BY id ASC');
    return stmt.all(Number(orgId));
  },

  getById: (orgId, id) => {
    const stmt = db.prepare('SELECT * FROM flowups WHERE organization_id = ? AND id = ?');
    return stmt.get(Number(orgId), Number(id));
  },

  toggle: (orgId, id, isActive) => {
    const stmt = db.prepare('UPDATE flowups SET is_active = ? WHERE organization_id = ? AND id = ?');
    stmt.run(isActive ? 1 : 0, Number(orgId), Number(id));
    return Flowup.getById(orgId, id);
  },

  increment: (orgId, id) => {
    const stmt = db.prepare('UPDATE flowups SET execution_count = execution_count + 1 WHERE organization_id = ? AND id = ?');
    stmt.run(Number(orgId), Number(id));
  },

  logSent: (orgId, flowupId, leadId, phone, messageSent, status = 'enviado') => {
    const stmt = db.prepare(`
      INSERT INTO flowup_logs (organization_id, flowup_id, lead_id, phone, message_sent, status, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
    `);
    const res = stmt.run(
      Number(orgId),
      flowupId ? Number(flowupId) : null,
      Number(leadId),
      phone,
      messageSent,
      status
    );
    if (flowupId) Flowup.increment(orgId, flowupId);
    const selStmt = db.prepare('SELECT * FROM flowup_logs WHERE id = ?');
    return selStmt.get(res.lastInsertRowid);
  },

  getLogs: (orgId, limit = 50) => {
    const stmt = db.prepare(`
      SELECT fl.*, f.name as flowup_name, l.name as lead_name
      FROM flowup_logs fl
      LEFT JOIN flowups f ON fl.flowup_id = f.id
      LEFT JOIN leads l ON fl.lead_id = l.id
      WHERE fl.organization_id = ?
      ORDER BY fl.sent_at DESC
      LIMIT ?
    `);
    return stmt.all(Number(orgId), Number(limit));
  },

  createDefaultRules: (orgId) => {
    const defaultFlowups = [
      {
        name: 'Lembrete Pré-Consulta D-1 (24 horas antes)',
        trigger_type: 'pre_consulta_24h',
        delay_description: '24 horas antes do horário marcado no Google Agenda',
        message_template: 'Olá, {nome}! Tudo bem? Passando para confirmar nossa consulta amanhã às {horario} pelo link {link_meet}. Caso precise remarcar, basta me avisar por aqui!',
        is_active: 1
      },
      {
        name: 'Confirmação Rápida H-2 (2 horas antes)',
        trigger_type: 'pre_consulta_2h',
        delay_description: '2 horas antes do início da consulta',
        message_template: 'Oi {nome}! Em 2 horas temos nossa reunião. Segue a sala do Google Meet: {link_meet}. Nos vemos em breve!',
        is_active: 1
      },
      {
        name: 'Recuperação de No-Show (Não compareceu)',
        trigger_type: 'no_show_recuperacao',
        delay_description: '15 minutos após o horário agendado sem comparecimento',
        message_template: 'Oi {nome}, notei que você não conseguiu entrar na nossa reunião hoje. Sei que imprevistos acontecem! Gostaria de remarcar para um horário mais conveniente nesta semana?',
        is_active: 1
      },
      {
        name: 'Follow-up Pós-Consulta D+1 (Proposta em Análise)',
        trigger_type: 'pos_consulta_d1',
        delay_description: '1 dia após a realização da consulta',
        message_template: 'Olá {nome}, como combinado em nossa conversa, estou à disposição para sanar qualquer dúvida sobre a proposta apresentada. Ficou alguma questão pendente?',
        is_active: 1
      },
      {
        name: 'Reativação de Leads Frios (D+15)',
        trigger_type: 'reativacao_frio',
        delay_description: '15 dias sem interação em etapa qualificado/proposta',
        message_template: 'Oi {nome}! Faz alguns dias que conversamos sobre sua automação com o ZION IA. Liberamos uma nova funcionalidade que pode te interessar. Posso te mandar os detalhes?',
        is_active: 1
      }
    ];

    const insertStmt = db.prepare(`
      INSERT INTO flowups (organization_id, name, trigger_type, delay_description, message_template, is_active, execution_count)
      VALUES (?, ?, ?, ?, ?, ?, 0)
    `);

    defaultFlowups.forEach(f => {
      insertStmt.run(Number(orgId), f.name, f.trigger_type, f.delay_description, f.message_template, f.is_active);
    });
  }
};

// -------------------------------------------------------------
// MODEL: AUDIT LOGS
// -------------------------------------------------------------
const AuditLog = {
  record: (orgId, userId, action, details, ip = null) => {
    try {
      const stmt = db.prepare(`
        INSERT INTO audit_logs (organization_id, user_id, action, details, ip)
        VALUES (?, ?, ?, ?, ?)
      `);
      stmt.run(
        orgId ? Number(orgId) : null,
        userId ? Number(userId) : null,
        action,
        typeof details === 'object' ? JSON.stringify(details) : details,
        ip
      );
    } catch (err) {
      // Falha silenciosa para não quebrar fluxo primário
    }
  },

  getAll: (limit = 100) => {
    const stmt = db.prepare(`
      SELECT al.*, o.name as org_name, u.name as user_name, u.email as user_email
      FROM audit_logs al
      LEFT JOIN organizations o ON al.organization_id = o.id
      LEFT JOIN users u ON al.user_id = u.id
      ORDER BY al.created_at DESC
      LIMIT ?
    `);
    return stmt.all(Number(limit));
  }
};

// -------------------------------------------------------------
// METRICS (ESCOPADAS POR ORGANIZAÇÃO OU GLOBAIS PARA MASTER)
// -------------------------------------------------------------
const Metrics = {
  getOrgOverview: (orgId) => {
    const totalLeads = db.prepare('SELECT COUNT(*) as count FROM leads WHERE organization_id = ?').get(Number(orgId)).count;
    const leadsByStatus = db.prepare('SELECT status, COUNT(*) as count, SUM(deal_value) as total_value FROM leads WHERE organization_id = ? GROUP BY status').all(Number(orgId));
    const totalAppointments = db.prepare('SELECT COUNT(*) as count FROM appointments WHERE organization_id = ?').get(Number(orgId)).count;
    const rescheduled = db.prepare("SELECT COUNT(*) as count FROM appointments WHERE organization_id = ? AND (status = 'remarcado' OR reschedule_count > 0)").get(Number(orgId)).count;
    const wonDeals = db.prepare("SELECT COUNT(*) as count, SUM(deal_value) as revenue FROM leads WHERE organization_id = ? AND status = 'fechado'").get(Number(orgId));
    const flowupsSent = db.prepare('SELECT COUNT(*) as count FROM flowup_logs WHERE organization_id = ?').get(Number(orgId)).count;
    const pendingTasks = db.prepare("SELECT COUNT(*) as count FROM tasks WHERE organization_id = ? AND status = 'pendente'").get(Number(orgId)).count;

    return {
      totalLeads,
      leadsByStatus,
      totalAppointments,
      rescheduledAppointments: rescheduled,
      wonDealsCount: wonDeals.count,
      totalRevenue: wonDeals.revenue || 0,
      flowupsSent,
      pendingTasks
    };
  },

  getMasterGlobalOverview: () => {
    const totalOrgs = db.prepare('SELECT COUNT(*) as count FROM organizations').get().count;
    const activeOrgs = db.prepare("SELECT COUNT(*) as count FROM organizations WHERE status = 'active'").get().count;
    const totalUsers = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
    const totalLeads = db.prepare('SELECT COUNT(*) as count FROM leads').get().count;
    const totalAppointments = db.prepare('SELECT COUNT(*) as count FROM appointments').get().count;

    const orgsBySegment = db.prepare('SELECT segment, COUNT(*) as count FROM organizations GROUP BY segment').all();

    return {
      totalOrganizations: totalOrgs,
      activeOrganizations: activeOrgs,
      totalUsers,
      totalLeads,
      totalAppointments,
      orgsBySegment
    };
  }
};

// -------------------------------------------------------------
// HELPERS
// -------------------------------------------------------------
function cleanPhone(phone) {
  if (!phone) return '';
  return String(phone).replace(/\D/g, '');
}

function formatOrg(org) {
  return {
    ...org,
    settings: typeof org.settings === 'string' ? JSON.parse(org.settings || '{}') : (org.settings || {})
  };
}

function formatLead(lead) {
  return {
    ...lead,
    tags: typeof lead.tags === 'string' ? JSON.parse(lead.tags || '[]') : (lead.tags || []),
    deal_value: Number(lead.deal_value) || 0
  };
}

module.exports = {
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
};
