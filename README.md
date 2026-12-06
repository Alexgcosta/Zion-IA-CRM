# ZION IA — Plataforma SaaS de Atendimento, Vendas & CRM Multiempresa

**ZION IA** é uma plataforma SaaS profissional, segura e escalável, projetada para empresas dos segmentos de **Estética**, **Imobiliária** e **Comércio Geral**. O sistema oferece gestão completa de funil de vendas (Kanban), tarefas da equipe, sincronização com Google Agenda e automações de flowup/WhatsApp, com isolamento real de dados entre organizações.

---

## 🌟 Principais Recursos

1. **Arquitetura Multi-Tenant com Isolamento Rigoroso**:
   - Cada empresa possui seu próprio banco de dados lógico com isolamento no backend.
   - Uma empresa jamais visualiza, consulta ou altera dados de outra empresa.
   - Segmentos nativos: **Estética** (Clínicas, Consultórios) e **Imobiliária** (Corretores, Construtoras).

2. **Níveis de Acesso (RBAC)**:
   - **Administrador Master (Proprietário do SaaS ZION IA)**: Painel exclusivo para cadastrar, ativar, suspender empresas e monitorar indicadores operacionais e auditoria global.
   - **Proprietário da Empresa (Cliente ZION IA)**: Acesso ao CRM de sua organização, gestão de leads, funil de vendas, tarefas e convite de colaboradores.
   - **Colaborador**: Acesso operacional focado em atendimento e avanço de oportunidades.

3. **Autenticação & Segurança**:
   - Senhas criptografadas com `scrypt` e `salt` criptográfico aleatório.
   - Sessões seguras com tokens assinados via HMAC-SHA256 e prevenção a ataques de temporização (`timingSafeEqual`).
   - Recuperação de senha segura com token temporizado.
   - Proteção estrita contra escalonamento de privilégios.

4. **Zero Dados Fictícios em Produção**:
   - O sistema é entregue limpo, com *empty states* profissionais e elegantes quando ainda não houver registros cadastrados.

5. **Módulos do CRM**:
   - **Funil de Vendas (Kanban)** com 7 etapas personalizadas e drag-and-drop.
   - **Gestão de Tarefas & Atividades** com priorização (Baixa, Média, Alta) e prazos.
   - **Sincronização com Google Agenda** (reuniões marcadas/remarcadas e links do Google Meet).
   - **Ficha 360° do Lead (Drawer)** com histórico de conversas do WhatsApp e resumo da IA.
   - **Réguas de Flowup Inteligente** (Lembrete D-1, H-2, No-Show e Reativação).
   - **Webhooks Multiempresa** integráveis com n8n, Evolution API e WhatsApp Gateway.

---

## 🚀 Como Iniciar Localmente

### 1. Pré-requisitos
- Node.js v22.5+ ou v24+ (utiliza o módulo nativo `node:sqlite`).

### 2. Instalação
```bash
npm install
```

### 3. Configuração de Ambiente
Copie o arquivo de exemplo e ajuste suas configurações:
```bash
cp .env.example .env
```

### 4. Inicializar em Modo Produção (Limpeza & Bootstrap)
```bash
# Limpa dados fictícios e cria o Administrador Master seguro
npm run clean-production
```

### 5. Iniciar o Servidor
```bash
npm start
```
Acesse a aplicação no navegador em: **`http://localhost:3000`**

---

## 🧪 Testes Automatizados

Para executar a bateria de 12 testes obrigatórios (incluindo testes de invasão e vazamento entre tenants):
```bash
npm test
```

---

## 📚 Documentações Complementares

- [Guia de Deploy em Produção](DEPLOY.md)
- [Variáveis de Ambiente](.env.example)
- [Nós e Webhooks para n8n](docs/n8n_nodes_template.json)
