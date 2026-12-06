# Guia de Integração: Cloudfy Space AI Agent & CRM com Google Calendar

Este guia explica como conectar o seu **Agente de IA do Cloudfy Space** (que atende, vende, tira dúvidas, consulta e marca/remarca no Google Agenda) com a API do **Cloudfy AI CRM**.

---

## 1. Fluxo de Trabalho (Workflow Architecture)

```
[ Cliente no WhatsApp ]
        │
        ▼
[ Cloudfy Space Agente de IA ]
        ├────► 1. Consulta Contexto: GET /api/leads/by-phone/:phone
        ├────► 2. Registra Mensagem: POST /api/webhooks/agent-chat
        ├────► 3. Qualifica Lead: POST /api/webhooks/agent-qualification
        ├────► 4. Consulta Slots Livres: Google Calendar API (nativo do seu agente)
        ├────► 5. Confirma Agendamento: POST /api/webhooks/calendar-booked
        └────► 6. Remarca Consulta: POST /api/webhooks/calendar-reschedule
```

---

## 2. Endpoints e Payloads Prontos para Uso

### 🔹 Passo 1: O Agente recebe a mensagem do cliente (Consulta de Contexto)
Antes de responder, seu agente pode consultar se o cliente já existe, se tem consulta agendada e quais foram as últimas mensagens.

- **Método**: `GET`
- **URL**: `http://localhost:3000/api/leads/by-phone/{{ $json.phone }}`
- **Resposta**:
```json
{
  "success": true,
  "exists": true,
  "data": {
    "id": 4,
    "name": "Camila Duarte",
    "phone": "5531988884004",
    "status": "consulta_agendada",
    "deal_value": 3900,
    "appointments": [
      {
        "google_event_id": "gcal_event_camila_101",
        "start_time": "2026-11-28 15:00:00",
        "meet_link": "https://meet.google.com/abc-defg-hij",
        "status": "agendado"
      }
    ]
  }
}
```

---

### 🔹 Passo 2: O Agente marca a consulta no Google Agenda
Quando o cliente escolhe uma data e o nó do Google Calendar cria o evento com a sala do Google Meet, chame este webhook no CRM para mover automaticamente o lead para a etapa **4. Google Agenda**:

- **Método**: `POST`
- **URL**: `http://localhost:3000/api/webhooks/calendar-booked`
- **Headers**: `Content-Type: application/json`
- **Body**:
```json
{
  "phone": "5511999998888",
  "name": "João da Silva",
  "email": "joao.silva@empresa.com",
  "google_event_id": "gcal_event_99887766",
  "summary": "Demonstração Cloudfy Space - João da Silva",
  "start_time": "2026-11-29 14:00:00",
  "end_time": "2026-11-29 14:45:00",
  "meet_link": "https://meet.google.com/xyz-abcd-efg",
  "deal_value": 4500,
  "notes": "Cliente quer integrar WhatsApp e Google Calendar para clínica médica."
}
```

---

### 🔹 Passo 3: O Cliente pede para remarcar no Google Agenda
Quando o cliente envia uma mensagem como *"Não vou conseguir comparecer quinta, pode remarcar para sexta às 10h?"*, o agente consulta os slots no Google Calendar, atualiza o evento e dispara este webhook:

- **Método**: `POST`
- **URL**: `http://localhost:3000/api/webhooks/calendar-reschedule`
- **Headers**: `Content-Type: application/json`
- **Body**:
```json
{
  "phone": "5511999998888",
  "new_start_time": "2026-11-30 10:00:00",
  "new_end_time": "2026-11-30 10:45:00",
  "reason": "Cliente solicitou alteração para sexta-feira de manhã."
}
```
*O CRM incrementa o contador de reagendamentos, atualiza a data/hora e mantém a sala do Google Meet sincronizada.*

---

### 🔹 Passo 4: Registro de Transcrição e Sentimento da Conversa
Para manter a ficha 360° do cliente sempre atualizada no CRM com o resumo das dores e histórico de mensagens:

- **Método**: `POST`
- **URL**: `http://localhost:3000/api/webhooks/agent-chat`
- **Headers**: `Content-Type: application/json`
- **Body**:
```json
{
  "phone": "5511999998888",
  "name": "João da Silva",
  "sender": "cliente",
  "message": "Tenho muito interesse no plano Pro para 5 atendentes.",
  "intent": "interesse_compra",
  "ai_sentiment": "positivo",
  "ai_summary": "Lead tem 5 atendentes e quer automatizar agendamentos. Orçamento compatível com o plano Pro."
}
```

---

### 🔹 Passo 5: Réguas de Flowup Automático (Disparadas para o WhatsApp)
Quando uma régua de flowup vence (ex: Lembrete 24h antes ou Recuperação de No-Show), o CRM pode chamar o endpoint do seu Cloudfy Space ou n8n para enviar a mensagem ativa:

- **Webhook de Retorno**: `POST /api/flowups/simulate-trigger`
- **Payload enviado**:
```json
{
  "event": "flowup_triggered",
  "lead_id": 4,
  "phone": "5531988884004",
  "message": "Olá, Camila! Tudo bem? Passando para confirmar nossa consulta amanhã às 15:00 pelo link https://meet.google.com/abc-defg-hij. Caso precise remarcar, basta me avisar por aqui!",
  "flowup_type": "pre_consulta_24h",
  "timestamp": "2026-11-28T10:00:00.000Z"
}
```

---

## 3. Configurando no Cloudfy Space / n8n / Typebot

1. **Nó HTTP Request (Entrada no Funil)**:
   - Adicione logo após a primeira interação do lead.
   - Aponte para `POST /api/webhooks/agent-chat`.
2. **Nó de Agendamento Google Calendar**:
   - Logo após o nó `Google Calendar: Create Event`, adicione um nó `HTTP Request`.
   - Método: `POST /api/webhooks/calendar-booked`.
   - Passe os parâmetros do evento gerado: `{{ $node["Google Calendar"].json["id"] }}`, `{{ $node["Google Calendar"].json["start"] }}`, `{{ $node["Google Calendar"].json["hangoutLink"] }}`.
3. **Nó de Remarcação Google Calendar**:
   - Logo após o nó `Google Calendar: Update Event`, adicione `HTTP Request` para `POST /api/webhooks/calendar-reschedule`.
