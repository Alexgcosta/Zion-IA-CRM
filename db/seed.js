const { db, Lead, Appointment, Message, Flowup } = require('./database');

function seedDatabase() {
  console.log('Populando banco de dados com dados realistas...');

  // Limpar tabelas existentes e resetar sequências
  try {
    db.exec(`
      DELETE FROM flowup_logs;
      DELETE FROM messages;
      DELETE FROM appointments;
      DELETE FROM flowups;
      DELETE FROM leads;
      DELETE FROM sqlite_sequence WHERE name IN ('flowup_logs', 'messages', 'appointments', 'flowups', 'leads');
    `);
  } catch (err) {
    // sqlite_sequence pode não existir na primeira execução
  }

  // 1. Cadastrar Réguas de Flowup Padrão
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
      message_template: 'Oi {nome}! Faz alguns dias que conversamos sobre sua automação com o Cloudfy Space. Liberamos uma nova funcionalidade de integração direta com CRM que pode te interessar. Posso te mandar os detalhes?',
      is_active: 1
    }
  ];

  const insertFlowup = db.prepare(`
    INSERT INTO flowups (name, trigger_type, delay_description, message_template, is_active, execution_count)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const createdFlowupIds = [];
  defaultFlowups.forEach((f, idx) => {
    const res = insertFlowup.run(f.name, f.trigger_type, f.delay_description, f.message_template, f.is_active, idx * 3 + 2);
    createdFlowupIds.push(res.lastInsertRowid);
  });

  // 2. Criar Leads nas Diferentes Etapas do Funil
  const leadsData = [
    {
      name: 'Roberto Carlos Silva',
      phone: '5511988881001',
      email: 'roberto.silva@empresa.com.br',
      status: 'novo_lead',
      deal_value: 3200,
      origin: 'WhatsApp / Inbound IA',
      tags: ['Inbound', 'Plano Pro', 'IA Vendas'],
      ai_summary: 'Lead acabou de mandar mensagem querendo entender como funciona o agente de IA para atendimento no WhatsApp da clínica dele.',
      ai_sentiment: 'positivo',
      messages: [
        { sender: 'cliente', content: 'Olá, vi o anúncio sobre o agente de IA que atende e agenda no Google Agenda. Como funciona?', intent: 'inbound_inquiry' },
        { sender: 'agente_ia', content: 'Olá, Roberto! Que ótimo ter você por aqui. Nosso agente atende seus clientes 24/7 pelo WhatsApp, tira dúvidas, consulta sua disponibilidade em tempo real e já agenda ou remarca no seu Google Agenda com link do Meet. Você gostaria de ver isso funcionando na prática para o seu negócio?', intent: 'apresentacao_solucao' },
        { sender: 'cliente', content: 'Sim, com certeza! Vocês atendem consultórios médicos?', intent: 'pergunta_segmento' },
        { sender: 'agente_ia', content: 'Com certeza! É um dos segmentos que mais tem retorno, reduzindo no-shows em até 70%. Qual o volume médio de agendamentos que você recebe por semana?', intent: 'qualificacao_volume' }
      ]
    },
    {
      name: 'Mariana de Souza',
      phone: '5511977772002',
      email: 'mariana.souza@techsolutions.com',
      status: 'qualificado',
      deal_value: 5800,
      origin: 'Instagram / Direct',
      tags: ['Qualificado', 'Decisor', 'Urgente', 'Enterprise'],
      ai_summary: 'Mariana é diretora de operações. Confirmou que tem 300+ atendimentos diários e equipe sobrecarregada. Orçamento aprovado para implementação este mês.',
      ai_sentiment: 'urgente',
      messages: [
        { sender: 'cliente', content: 'Boa tarde, preciso urgentemente de uma solução de IA para desafogar meu time comercial.', intent: 'dor_urgencia' },
        { sender: 'agente_ia', content: 'Boa tarde, Mariana! Seja bem-vinda. Posso te ajudar com isso agora mesmo. Qual é o tamanho da sua equipe e quantos leads chegam por dia?', intent: 'coleta_metricas' },
        { sender: 'cliente', content: 'Somos em 6 atendentes e recebemos mais de 300 leads por dia. Muitos ficam horas sem resposta.', intent: 'resposta_metricas' },
        { sender: 'agente_ia', content: 'Entendido perfeitamente, Mariana. Nossa IA responde em menos de 5 segundos, faz a triagem inicial, agenda demonstrações diretamente na agenda dos seus closers e alimenta o CRM automaticamente. Temos orçamento estimado a partir de R$ 3.500 a R$ 6.000 dependendo do volume. Faz sentido para o momento de vocês?', intent: 'qualificacao_orcamento' },
        { sender: 'cliente', content: 'Faz total sentido! Tenho orçamento aprovado. Quero ver uma demonstração.', intent: 'confirmacao_fit' }
      ]
    },
    {
      name: 'Lucas Fernandes',
      phone: '5521999993003',
      email: 'lucas.fernandes@advocacia.com',
      status: 'agendamento_solicitado',
      deal_value: 4200,
      origin: 'Site / Webchat',
      tags: ['Advocacia', 'Agendamento em Andamento'],
      ai_summary: 'Lucas quer automatizar triagem jurídica e agendamento de consultas iniciais. O agente de IA consultou a agenda e enviou 3 horários disponíveis.',
      ai_sentiment: 'positivo',
      messages: [
        { sender: 'cliente', content: 'Gostaria de agendar uma reunião para entender a integração com o Google Calendar.', intent: 'solicitacao_reuniao' },
        { sender: 'agente_ia', content: 'Excelente, Lucas! Vou consultar os horários livres na nossa agenda agora mesmo...', intent: 'consulta_google_agenda' },
        { sender: 'agente_ia', content: 'Encontrei os seguintes horários disponíveis nesta semana:\n1️⃣ Amanhã às 14:00\n2️⃣ Amanhã às 16:30\n3️⃣ Quinta-feira às 10:00\n\nQual dessas opções fica melhor para você?', intent: 'envio_opcoes_horario' }
      ]
    },
    {
      name: 'Camila Duarte',
      phone: '5531988884004',
      email: 'camila.duarte@estetica.com.br',
      status: 'consulta_agendada',
      deal_value: 3900,
      origin: 'WhatsApp / Indicação',
      tags: ['Consulta Confirmada', 'Google Meet', 'Estética'],
      ai_summary: 'Consulta confirmada para amanhã às 15:00. Link do Google Meet gerado e enviado. Lead muito engajada.',
      ai_sentiment: 'positivo',
      appointment: {
        google_event_id: 'gcal_event_camila_101',
        summary: 'Demonstração Cloudfy Space - Camila Duarte',
        start_time: '2026-11-28 15:00:00',
        end_time: '2026-11-28 15:45:00',
        meet_link: 'https://meet.google.com/abc-defg-hij',
        status: 'agendado',
        reschedule_count: 0,
        notes: 'Cliente quer automatizar confirmações e reduzir faltas na clínica de estética.'
      },
      messages: [
        { sender: 'cliente', content: 'Quero amanhã às 15h, por favor!', intent: 'escolha_horario' },
        { sender: 'agente_ia', content: 'Perfeito, Camila! Acabei de registrar sua reunião no Google Agenda:\n📅 Data: Amanhã às 15:00\n📍 Sala Virtual: https://meet.google.com/abc-defg-hij\n\nVocê receberá um lembrete prévio por aqui com 24h e 2h de antecedência. Nos vemos amanhã!', intent: 'agendamento_confirmado' },
        { sender: 'cliente', content: 'Excelente! Muito obrigada pela rapidez!', intent: 'agradecimento' }
      ]
    },
    {
      name: 'Felipe Albuquerque',
      phone: '5541977775005',
      email: 'felipe.albuquerque@logistica.com',
      status: 'consulta_agendada',
      deal_value: 6500,
      origin: 'WhatsApp / Agente Cloudfy',
      tags: ['Consulta Remarcada', 'Google Agenda Sync', 'B2B'],
      ai_summary: 'Felipe solicitou remarcação da consulta original. O agente consultou os horários livres, cancelou o antigo no Google Calendar e registrou o novo horário com sucesso.',
      ai_sentiment: 'positivo',
      appointment: {
        google_event_id: 'gcal_event_felipe_102',
        summary: 'Apresentação Cloudfy CRM - Felipe Albuquerque',
        start_time: '2026-11-29 10:00:00',
        end_time: '2026-11-29 10:45:00',
        meet_link: 'https://meet.google.com/xyz-uvwx-rst',
        status: 'remarcado',
        reschedule_count: 1,
        notes: 'Remarcado de quinta para sexta-feira às 10h a pedido do cliente via WhatsApp.'
      },
      messages: [
        { sender: 'cliente', content: 'Oi! Tive um imprevisto na quinta. Consigo remarcar nossa reunião para sexta de manhã?', intent: 'pedido_remarcacao' },
        { sender: 'agente_ia', content: 'Sem problemas, Felipe! Imprevistos acontecem. Consultei o Google Agenda e tenho sexta-feira às 10:00 ou às 11:30. Qual prefere?', intent: 'opcoes_remarcacao' },
        { sender: 'cliente', content: 'Sexta às 10:00 fica perfeito pra mim.', intent: 'confirmacao_novo_horario' },
        { sender: 'agente_ia', content: 'Prontinho! Atualizei seu evento no Google Agenda para sexta-feira às 10:00. O link do Google Meet permanece o mesmo: https://meet.google.com/xyz-uvwx-rst. Até lá!', intent: 'remarcacao_concluida' }
      ]
    },
    {
      name: 'Dr. Paulo Mendes',
      phone: '5561999996006',
      email: 'dr.paulo@mendesodontologia.com.br',
      status: 'compareceu',
      deal_value: 4800,
      origin: 'Google Ads / WhatsApp',
      tags: ['Compareceu', 'Proposta Enviada', 'Em Negociação'],
      ai_summary: 'Reunião realizada com sucesso. Adorou a facilidade de reagendamento e sincronização com Google Calendar. Proposta comercial de R$ 4.800 enviada.',
      ai_sentiment: 'positivo',
      appointment: {
        google_event_id: 'gcal_event_paulo_103',
        summary: 'Demo Comercial Cloudfy - Dr. Paulo Mendes',
        start_time: '2026-11-26 14:00:00',
        end_time: '2026-11-26 14:40:00',
        meet_link: 'https://meet.google.com/med-pmlk-qwe',
        status: 'compareceu',
        reschedule_count: 0,
        notes: 'Compareceu pontualmente. Muito interessado na automação de No-Shows.'
      },
      messages: [
        { sender: 'agente_ia', content: 'Olá Dr. Paulo! Esperamos que a apresentação tenha sido esclarecedora. Segue o link com a proposta detalhada conforme conversamos.', intent: 'envio_proposta' },
        { sender: 'cliente', content: 'Muito obrigado! Estou analisando com minha sócia e até amanhã dou o retorno.', intent: 'analise_proposta' }
      ]
    },
    {
      name: 'Beatriz Lima',
      phone: '5581988887007',
      email: 'beatriz.lima@educacao.com.br',
      status: 'fechado',
      deal_value: 12500,
      origin: 'WhatsApp / Workflow Cloudfy',
      tags: ['Contrato Assinado', 'Venda Ganha', 'Enterprise Anual'],
      ai_summary: 'Venda fechada! Plano anual Enterprise com agente de atendimento + integração CRM + Google Calendar em 4 unidades escolares.',
      ai_sentiment: 'positivo',
      messages: [
        { sender: 'cliente', content: 'Contrato assinado e comprovante enviado! Estamos muito empolgados.', intent: 'fechamento_venda' },
        { sender: 'agente_ia', content: 'Parabéns pela decisão, Beatriz! Bem-vinda ao Cloudfy Space. Nossa equipe de Onboarding já está com tudo pronto para o kickoff.', intent: 'boas_vindas_onboarding' }
      ]
    },
    {
      name: 'Renata Guimarães',
      phone: '5571977778008',
      email: 'renata@lojinha.com',
      status: 'perdido',
      deal_value: 1500,
      origin: 'Instagram',
      tags: ['Perdido', 'Sem Orçamento', 'Nutrir'],
      ai_summary: 'Lead sem orçamento no momento para investimento em automação. Inserida na régua de nutrição de conteúdo.',
      ai_sentiment: 'hesitante',
      messages: [
        { sender: 'cliente', content: 'Amei a ferramenta, mas no momento estou sem verba para investir.', intent: 'objecao_preco' },
        { sender: 'agente_ia', content: 'Totalmente compreensível, Renata! Vou manter você na nossa lista de conteúdos gratuitos e quando fizer sentido para sua fase estaremos à disposição.', intent: 'fechamento_gentil' }
      ]
    }
  ];

  const createdLeads = [];
  leadsData.forEach((leadInfo) => {
    const createdLead = Lead.create({
      name: leadInfo.name,
      phone: leadInfo.phone,
      email: leadInfo.email,
      status: leadInfo.status,
      deal_value: leadInfo.deal_value,
      origin: leadInfo.origin,
      tags: leadInfo.tags,
      ai_summary: leadInfo.ai_summary,
      ai_sentiment: leadInfo.ai_sentiment
    });
    createdLeads.push(createdLead);

    // Inserir mensagens da conversa com o Agente de IA
    if (leadInfo.messages && leadInfo.messages.length > 0) {
      leadInfo.messages.forEach(msg => {
        Message.add(createdLead.id, msg.sender, msg.content, msg.intent);
      });
    }

    // Inserir agendamento no Google Calendar se houver
    if (leadInfo.appointment) {
      Appointment.create({
        lead_id: createdLead.id,
        google_event_id: leadInfo.appointment.google_event_id,
        summary: leadInfo.appointment.summary,
        start_time: leadInfo.appointment.start_time,
        end_time: leadInfo.appointment.end_time,
        meet_link: leadInfo.appointment.meet_link,
        status: leadInfo.appointment.status,
        notes: leadInfo.appointment.notes
      });
    }
  });

  // 3. Registrar logs de Flowup enviados usando IDs reais
  const flowup1 = createdFlowupIds[0];
  const flowup2 = createdFlowupIds[1];
  const flowup4 = createdFlowupIds[3];

  const camilaLead = createdLeads.find(l => l.name.includes('Camila'));
  const pauloLead = createdLeads.find(l => l.name.includes('Paulo'));

  if (camilaLead) {
    Flowup.logSent(flowup1, camilaLead.id, camilaLead.phone, 'Olá, Camila! Tudo bem? Passando para confirmar nossa consulta amanhã às 15:00 pelo link https://meet.google.com/abc-defg-hij.', 'enviado');
  }
  if (pauloLead) {
    Flowup.logSent(flowup2, pauloLead.id, pauloLead.phone, 'Oi Dr. Paulo! Em 2 horas temos nossa reunião. Segue a sala do Google Meet: https://meet.google.com/med-pmlk-qwe.', 'enviado');
    Flowup.logSent(flowup4, pauloLead.id, pauloLead.phone, 'Olá Dr. Paulo, como combinado em nossa conversa, estou à disposição para sanar qualquer dúvida sobre a proposta apresentada.', 'enviado');
  }

  console.log(`Banco de dados semeado com sucesso! ${createdLeads.length} leads criados.`);
}

if (require.main === module) {
  seedDatabase();
}

module.exports = { seedDatabase };
