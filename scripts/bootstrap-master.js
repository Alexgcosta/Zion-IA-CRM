const { db, User, AuditLog } = require('../db/database');
const { hashPassword, generateSecureToken } = require('../db/auth-helper');

function bootstrapMaster() {
  console.log('--- Verificando Administrador Master ZION IA ---');

  const existingMaster = db.prepare("SELECT * FROM users WHERE role = 'master_admin' LIMIT 1").get();
  const name = process.env.MASTER_ADMIN_NAME || 'Administrador Master ZION';
  const email = (process.env.MASTER_ADMIN_EMAIL || 'admin@zionia.com.br').trim().toLowerCase();
  const password = process.env.MASTER_ADMIN_PASSWORD || '123456';
  const passwordHash = hashPassword(password);

  if (existingMaster) {
    const stmt = db.prepare("UPDATE users SET password_hash = ?, must_change_password = 1, email = ? WHERE id = ?");
    stmt.run(passwordHash, email, existingMaster.id);
    console.log(`✅ Administrador Master configurado: ${email} (Senha: ${password} - alteração obrigatória após o 1º login)`);
    return User.getById(existingMaster.id);
  }

  const createdUser = User.create({
    organization_id: null, // Master não pertence a um tenant único, ele gerencia a plataforma
    name,
    email,
    password_hash: passwordHash,
    role: 'master_admin',
    status: 'active',
    must_change_password: 1
  });

  AuditLog.record(null, createdUser.id, 'master_bootstrap', `Administrador Master criado via processo de inicialização seguro`);

  console.log('=======================================================');
  console.log('🎉 Administrador Master ZION IA criado com sucesso!');
  console.log(`📧 E-mail: ${email}`);
  console.log(`🔑 Senha:  ${password}`);
  console.log('⚠️  IMPORTANTE: Alteração de senha obrigatória após o primeiro login.');
  console.log('=======================================================');

  return createdUser;
}

if (require.main === module) {
  bootstrapMaster();
}

module.exports = { bootstrapMaster };
