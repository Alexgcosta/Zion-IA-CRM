const { db, AuditLog } = require('../db/database');
const { bootstrapMaster } = require('./bootstrap-master');

function cleanProduction() {
  console.log('--- Limpeza de Dados de Demonstração (Ambiente de Produção ZION IA) ---');

  // Remove todos os dados fictícios respeitando a integridade do banco
  db.exec(`
    DELETE FROM audit_logs;
    DELETE FROM flowup_logs;
    DELETE FROM messages;
    DELETE FROM appointments;
    DELETE FROM tasks;
    DELETE FROM leads;
    DELETE FROM flowups;
    DELETE FROM password_resets;
    DELETE FROM users WHERE role != 'master_admin';
    DELETE FROM organizations;
    DELETE FROM sqlite_sequence;
  `);

  console.log('✅ Dados fictícios removidos com sucesso. Banco de dados em estado de produção puro.');

  // Assegura que o Administrador Master existe
  const master = bootstrapMaster();

  AuditLog.record(null, master.id, 'clean_production', 'Banco de dados inicializado em estado de produção limpo');

  console.log('🚀 ZION IA pronto para receber empresas reais e operar em produção!');
}

if (require.main === module) {
  cleanProduction();
}

module.exports = { cleanProduction };
