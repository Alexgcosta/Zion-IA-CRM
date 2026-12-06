const http = require('http');
const app = require('./server');
const { db } = require('./db/database');
const { cleanProduction } = require('./scripts/clean-production');

// Porta dedicada para testes
const TEST_PORT = 3099;
let server;

function request(path, options = {}) {
  const url = new URL(path, `http://localhost:${TEST_PORT}`);
  return new Promise((resolve, reject) => {
    const req = http.request(url, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    }, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, raw: body });
        }
      });
    });

    req.on('error', reject);

    if (options.body) {
      req.write(typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
    }
    req.end();
  });
}

async function runTestBattery() {
  console.log('===============================================================');
  console.log('🛡️  BATERIA DE TESTES OBRIGATÓRIOS — ZION IA SAAS EM PRODUÇÃO');
  console.log('===============================================================\n');

  // Inicializa banco limpo para teste
  cleanProduction();

  // Iniciar servidor de teste
  server = app.listen(TEST_PORT);
  await new Promise(r => setTimeout(r, 500));

  let passed = 0;
  let failed = 0;

  function assert(condition, testName, details = '') {
    if (condition) {
      console.log(`✅ [PASS] ${testName}`);
      passed++;
    } else {
      console.error(`❌ [FAIL] ${testName} - ${details}`);
      failed++;
    }
  }

  try {
    // ---------------------------------------------------------
    // 1. LOGIN DO ADMINISTRADOR MASTER COM SENHA INICIAL (123456)
    //    E ALTERAÇÃO OBRIGATÓRIA NO PRIMEIRO ACESSO
    // ---------------------------------------------------------
    const masterInitialPassword = process.env.MASTER_ADMIN_PASSWORD || '123456';
    const masterLogin = await request('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'admin@zionia.com.br',
        password: masterInitialPassword
      }
    });

    let masterToken = masterLogin.data.token;
    assert(
      masterLogin.status === 200 &&
      masterLogin.data.success === true &&
      masterLogin.data.user.role === 'master_admin' &&
      masterLogin.data.user.organization_id === null &&
      masterLogin.data.user.must_change_password === true &&
      Boolean(masterToken),
      '1.1. Login do Administrador Master ZION IA com senha inicial (123456) e flag de primeiro login ativa',
      JSON.stringify(masterLogin.data)
    );

    // 1.2. Alteração de senha obrigatória do Master
    const newMasterPassword = 'ZionMaster#NovaSenhaSegura2026!';
    const changePwdRes = await request('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${masterToken}` },
      body: {
        new_password: newMasterPassword
      }
    });

    assert(
      changePwdRes.status === 200 &&
      changePwdRes.data.success === true,
      '1.2. Alteração de Senha Obrigatória no primeiro login (/api/auth/change-password)',
      JSON.stringify(changePwdRes.data)
    );

    // 1.3. Re-login com a nova senha para certificar que must_change_password agora é false
    const masterRelogin = await request('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'admin@zionia.com.br',
        password: newMasterPassword
      }
    });

    masterToken = masterRelogin.data.token;
    assert(
      masterRelogin.status === 200 &&
      masterRelogin.data.success === true &&
      masterRelogin.data.user.must_change_password === false,
      '1.3. Login do Master com nova senha e flag must_change_password desativada',
      JSON.stringify(masterRelogin.data)
    );

    // ---------------------------------------------------------
    // 2. CRIAÇÃO DE EMPRESA (SEGMENTO: ESTÉTICA) PELO MASTER
    // ---------------------------------------------------------
    const createOrgA = await request('/api/admin/organizations', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${masterToken}` },
      body: {
        name: 'Clínica Estética Bella',
        segment: 'estetica',
        owner_name: 'Dra. Paula Estética',
        owner_email: 'paula@esteticabella.com.br',
        owner_password: 'SenhaFortePaula123!'
      }
    });

    const orgA = createOrgA.data.data ? createOrgA.data.data.organization : null;
    assert(
      createOrgA.status === 201 &&
      orgA &&
      orgA.segment === 'estetica' &&
      orgA.slug === 'clinica-estetica-bella',
      '2. Criação de Empresa de Estética pelo Master Admin',
      JSON.stringify(createOrgA.data)
    );

    // ---------------------------------------------------------
    // 3. LOGIN DO PROPRIETÁRIO DA EMPRESA
    // ---------------------------------------------------------
    const ownerALogin = await request('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'paula@esteticabella.com.br',
        password: 'SenhaFortePaula123!'
      }
    });

    const ownerAToken = ownerALogin.data.token;
    assert(
      ownerALogin.status === 200 &&
      ownerALogin.data.user.role === 'company_owner' &&
      ownerALogin.data.user.organization_id === orgA.id &&
      ownerALogin.data.user.organization_name === 'Clínica Estética Bella',
      '3. Login do Proprietário da Empresa (Cliente ZION IA)',
      JSON.stringify(ownerALogin.data)
    );

    // ---------------------------------------------------------
    // 4. CRIAÇÃO E LOGIN DE COLABORADOR
    // ---------------------------------------------------------
    const createCollab = await request('/api/organization/users', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${ownerAToken}` },
      body: {
        name: 'Juliana Atendente',
        email: 'juliana@esteticabella.com.br',
        password: 'SenhaCollabJu123!',
        role: 'collaborator'
      }
    });

    assert(
      createCollab.status === 201 &&
      createCollab.data.data.role === 'collaborator',
      '4.1. Cadastro de Colaborador pelo Proprietário'
    );

    const collabLogin = await request('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'juliana@esteticabella.com.br',
        password: 'SenhaCollabJu123!'
      }
    });

    const collabToken = collabLogin.data.token;
    assert(
      collabLogin.status === 200 &&
      collabLogin.data.user.role === 'collaborator' &&
      collabLogin.data.user.organization_id === orgA.id,
      '4.2. Login de Colaborador com Escopo da Empresa'
    );

    // ---------------------------------------------------------
    // 5. PROTEÇÃO DE ROTAS PRIVADAS & VALIDAÇÃO DE TOKEN
    // ---------------------------------------------------------
    const noTokenReq = await request('/api/leads');
    assert(noTokenReq.status === 401, '5.1. Bloqueio de acesso sem token (401)');

    const badTokenReq = await request('/api/leads', {
      headers: { 'Authorization': 'Bearer token_invalido_adulterado' }
    });
    assert(badTokenReq.status === 401, '5.2. Bloqueio de acesso com token forjado (401)');

    const collabForbiddenReq = await request('/api/admin/organizations', {
      headers: { 'Authorization': `Bearer ${collabToken}` }
    });
    assert(collabForbiddenReq.status === 403, '5.3. Bloqueio de rota Master para Colaborador (403)');

    // ---------------------------------------------------------
    // 6. RECUPERAÇÃO DE SENHA COM TOKEN
    // ---------------------------------------------------------
    const forgotReq = await request('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'juliana@esteticabella.com.br' }
    });

    const resetToken = forgotReq.data.reset_token;
    assert(
      forgotReq.status === 200 && Boolean(resetToken),
      '6.1. Geração de Token de Recuperação de Senha'
    );

    const resetReq = await request('/api/auth/reset-password', {
      method: 'POST',
      body: {
        token: resetToken,
        new_password: 'NovaSenhaJuliana456!'
      }
    });

    assert(resetReq.status === 200 && resetReq.data.success === true, '6.2. Redefinição de Senha via Token');

    const oldPassLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'juliana@esteticabella.com.br', password: 'SenhaCollabJu123!' }
    });
    assert(oldPassLogin.status === 401, '6.3. Senha antiga não é mais aceita após reset');

    const newPassLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'juliana@esteticabella.com.br', password: 'NovaSenhaJuliana456!' }
    });
    assert(newPassLogin.status === 200, '6.4. Login bem-sucedido com nova senha redefinida');

    // ---------------------------------------------------------
    // 7. CRIAÇÃO DE SEGUNDA EMPRESA (IMOBILIÁRIA) & ISOLAMENTO MULTI-TENANT RIGOROSO
    // ---------------------------------------------------------
    const createOrgB = await request('/api/admin/organizations', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${masterToken}` },
      body: {
        name: 'Imobiliária Prime Vendas',
        segment: 'imobiliaria',
        owner_name: 'Carlos Corretor',
        owner_email: 'carlos@imobiliariaprime.com.br',
        owner_password: 'SenhaForteCarlos123!'
      }
    });

    const orgB = createOrgB.data.data.organization;
    assert(createOrgB.status === 201 && orgB.segment === 'imobiliaria', '7.1. Criação de Empresa Imobiliária (Org B)');

    const ownerBLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'carlos@imobiliariaprime.com.br', password: 'SenhaForteCarlos123!' }
    });
    const ownerBToken = ownerBLogin.data.token;

    // Empresa A cadastra lead "Paciente Mariana"
    const leadOrgA = await request('/api/leads', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${ownerAToken}` },
      body: {
        name: 'Paciente Mariana Estética',
        phone: '5511999991111',
        deal_value: 3800
      }
    });
    assert(leadOrgA.status === 201, '7.2. Empresa A cadastrou seu lead');

    // Empresa B lista seus leads -> NÃO DEVE ENXERGAR O LEAD DA EMPRESA A!
    const listOrgB = await request('/api/leads', {
      headers: { 'Authorization': `Bearer ${ownerBToken}` }
    });
    assert(
      listOrgB.status === 200 && listOrgB.data.data.length === 0,
      '7.3. ISOLAMENTO: Empresa B tem 0 leads e NÃO visualiza os leads da Empresa A'
    );

    // Empresa B tenta ler diretamente o Lead da Empresa A por ID
    const crossAccessRead = await request(`/api/leads/${leadOrgA.data.data.id}`, {
      headers: { 'Authorization': `Bearer ${ownerBToken}` }
    });
    assert(
      crossAccessRead.status === 404,
      '7.4. ISOLAMENTO: Tentativa de leitura de ID da Empresa A pela Empresa B retorna 404'
    );

    // Empresa B tenta alterar o lead da Empresa A
    const crossAccessUpdate = await request(`/api/leads/${leadOrgA.data.data.id}`, {
      method: 'PUT',
      headers: { 'Authorization': `Bearer ${ownerBToken}` },
      body: { name: 'Hackeado por outra empresa' }
    });
    assert(
      crossAccessUpdate.status === 404,
      '7.5. ISOLAMENTO: Tentativa de alteração de registro da Empresa A pela Empresa B retorna 404'
    );

    // Empresa B tenta excluir o lead da Empresa A
    const crossAccessDelete = await request(`/api/leads/${leadOrgA.data.data.id}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${ownerBToken}` }
    });
    assert(
      crossAccessDelete.status === 404,
      '7.6. ISOLAMENTO: Tentativa de exclusão de registro da Empresa A pela Empresa B retorna 404'
    );

    // ---------------------------------------------------------
    // 8. TENTATIVA DE ACESSO NÃO AUTORIZADO & ESCALONAMENTO DE PRIVILÉGIOS
    // ---------------------------------------------------------
    const ownerPrivilegeEscalation = await request('/api/admin/metrics', {
      headers: { 'Authorization': `Bearer ${ownerAToken}` }
    });
    assert(
      ownerPrivilegeEscalation.status === 403,
      '8. Bloqueio de escalonamento de privilégio de Proprietário para Master (403)'
    );

    // ---------------------------------------------------------
    // 9. CADASTRO, EDIÇÃO E EXCLUSÃO DE TAREFAS (ATIVIDADES)
    // ---------------------------------------------------------
    const createTask = await request('/api/tasks', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${ownerAToken}` },
      body: {
        title: 'Ligar para confirmar procedimento de Botox',
        description: 'Paciente demonstrou interesse no preenchimento',
        lead_id: leadOrgA.data.data.id,
        priority: 'alta',
        due_date: '2026-12-05'
      }
    });

    assert(createTask.status === 201 && createTask.data.data.priority === 'alta', '9.1. Cadastro de Tarefa pela Empresa A');

    const updateTask = await request(`/api/tasks/${createTask.data.data.id}/status`, {
      method: 'PATCH',
      headers: { 'Authorization': `Bearer ${ownerAToken}` },
      body: { status: 'concluida' }
    });
    assert(updateTask.status === 200 && updateTask.data.data.status === 'concluida', '9.2. Atualização de Status da Tarefa');

    // ---------------------------------------------------------
    // 10. FUNCIONAMENTO DO FUNIL DE VENDAS (KANBAN)
    // ---------------------------------------------------------
    const moveKanban = await request(`/api/leads/${leadOrgA.data.data.id}/status`, {
      method: 'PATCH',
      headers: { 'Authorization': `Bearer ${ownerAToken}` },
      body: { status: 'consulta_agendada' }
    });
    assert(
      moveKanban.status === 200 &&
      moveKanban.data.data.status === 'consulta_agendada',
      '10. Movimentação do Lead entre Etapas do Funil (Kanban)'
    );

    // ---------------------------------------------------------
    // 11. AUSÊNCIA DE DADOS FICTÍCIOS
    // ---------------------------------------------------------
    const checkFictitiousLeads = db.prepare("SELECT count(*) as c FROM leads WHERE name LIKE '%Roberto Carlos%' OR name LIKE '%Mariana de Souza%'").get();
    assert(
      checkFictitiousLeads.c === 0,
      '11.1. AUSÊNCIA DE DADOS FICTÍCIOS: Nenhum lead falso no banco de dados'
    );

    const metricsOrgB = await request('/api/metrics', {
      headers: { 'Authorization': `Bearer ${ownerBToken}` }
    });
    assert(
      metricsOrgB.status === 200 &&
      metricsOrgB.data.data.totalLeads === 0 &&
      metricsOrgB.data.data.totalRevenue === 0,
      '11.2. Empresa recém-criada possui indicadores reais limpos (zero inventado)'
    );

    // ---------------------------------------------------------
    // 12. BUILD E HEALTH CHECK DE PRODUÇÃO
    // ---------------------------------------------------------
    const health = await request('/api/health');
    assert(
      health.status === 200 &&
      health.data.app === 'ZION IA SaaS' &&
      health.data.multiTenant === true,
      '12. Verificação de Saúde e Configuração de Produção (/api/health)'
    );

  } catch (error) {
    console.error('Erro fatal durante os testes:', error);
    failed++;
  } finally {
    if (server) server.close();
  }

  console.log('\n===============================================================');
  console.log(`📊 RESULTADO FINAL DA BATERIA DE TESTES ZION IA:`);
  console.log(`   ✅ Testes Aprovados: ${passed}`);
  console.log(`   ❌ Testes Falhados:  ${failed}`);
  console.log('===============================================================');

  if (failed === 0) {
    console.log('🎉 TODOS OS 12 TESTES OBRIGATÓRIOS FORAM EXECUTADOS E APROVADOS COM SUCESSO!\n');
    process.exit(0);
  } else {
    process.exit(1);
  }
}

if (require.main === module) {
  runTestBattery();
}

module.exports = { runTestBattery };
