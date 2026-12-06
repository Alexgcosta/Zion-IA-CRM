# Guia de Deploy em Produção — ZION IA SaaS

Este guia contém as instruções completas para publicação da plataforma **ZION IA** no GitHub e em ambientes de hospedagem gratuita ou servidores em nuvem (Render, Railway, Fly.io ou VPS).

---

## 1. Checklist Pré-Deploy

- [x] Ausência total de credenciais reais ou chaves de API nos arquivos do código-fonte.
- [x] Arquivo `.gitignore` configurado para não subir `.env`, logs ou arquivos `.sqlite`.
- [x] Arquivo `.env.example` preenchido com nomes das variáveis de ambiente e valores ilustrativos.
- [x] Isolamento multi-tenant real validado no backend por testes automatizados.
- [x] Senhas protegidas com hashing criptográfico `scrypt` e `salt` aleatório.
- [x] Zero dados fictícios ou valores estáticos nas métricas de produção.
- [x] Bateria de 12 testes automatizados executada com 100% de aprovação (`npm test`).

---

## 2. Variáveis de Ambiente Obrigatórias em Produção

Configure as seguintes variáveis no painel da sua hospedagem:

| Variável | Descrição | Exemplo |
| :--- | :--- | :--- |
| `PORT` | Porta HTTP onde a aplicação escutará | `3000` (ou atribuída pela nuvem) |
| `NODE_ENV` | Modo de execução | `production` |
| `JWT_SECRET` | Chave secreta longa de no mínimo 32 caracteres para assinatura dos tokens de sessão | `zion_master_prod_sec_99a8b7c6d5e4f3a2b1` |
| `MASTER_ADMIN_NAME` | Nome do Proprietário Master da ZION IA | `Administrador Master ZION` |
| `MASTER_ADMIN_EMAIL` | E-mail corporativo do Dono do SaaS | `master@zionia.com.br` |
| `MASTER_ADMIN_PASSWORD` | Senha forte do Dono do SaaS para o primeiro login | `SuaSenhaForteMaster2026!` |
| `BASE_URL` | URL pública da aplicação em produção | `https://zion-ia.onrender.com` |

---

## 3. Publicando no GitHub

1. No terminal da sua máquina, verifique o status do repositório:
   ```bash
   git status
   ```

2. Adicione todos os arquivos rastreados (o `.gitignore` já protege `.env` e arquivos temporários):
   ```bash
   git add .
   ```

3. Realize o commit inicial:
   ```bash
   git commit -m "feat: ZION IA SaaS Multi-Tenant v2.0 - Pronto para Producao"
   ```

4. Crie um repositório no seu GitHub (pode ser Privado ou Público) e vincule a branch principal:
   ```bash
   git remote add origin https://github.com/SEU_USUARIO/zion-ia-saas.git
   git branch -M main
   git push -u origin main
   ```

---

## 4. Deploy Passo a Passo em Hospedagem Gratuita (Render / Railway)

### Opção A: Render (Plano Free)

1. Acesse **[render.com](https://render.com)** e crie uma conta gratuita.
2. Clique em **New +** e selecione **Web Service**.
3. Conecte sua conta do GitHub e selecione o repositório `zion-ia-saas`.
4. Configure os parâmetros do Web Service:
   - **Name:** `zion-ia-saas`
   - **Environment:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
5. Na seção **Advanced -> Environment Variables**, adicione as variáveis:
   - `NODE_ENV` = `production`
   - `JWT_SECRET` = `defina_uma_chave_longa_e_aleatoria_com_mais_de_32_digitos`
   - `MASTER_ADMIN_EMAIL` = `seu_email_master@empresa.com`
   - `MASTER_ADMIN_PASSWORD` = `SuaSenhaForte123!`
6. Clique em **Deploy Web Service**.
7. O Render inicializará a aplicação e disponibilizará uma URL pública gratuita (ex: `https://zion-ia-saas.onrender.com`).
8. Acesse a URL, faça login com o seu e-mail e senha Master definidos, e cadastre suas primeiras empresas clientes!

*(Nota sobre persistência: No plano gratuito do Render, o disco local é efêmero ao reiniciar o serviço. Para persistir o SQLite permanentemente entre deploys, anexe um disco persistente gratuito chamado Disk no Render montado em `/db` ou utilize uma VPS).*

---

### Opção B: Railway ou VPS (Ubuntu / Debian)

Em uma VPS própria (DigitalOcean, Hetzner, AWS Lightsail):
```bash
# 1. Clonar repositório
git clone https://github.com/SEU_USUARIO/zion-ia-saas.git /var/www/zion-ia
cd /var/www/zion-ia

# 2. Instalar dependências
npm install --production

# 3. Criar arquivo de configuração .env
cp .env.example .env
nano .env # Preencha suas credenciais

# 4. Gerar banco e master admin
npm run clean-production

# 5. Gerenciar com PM2
npm install -g pm2
pm2 start server.js --name "zion-ia"
pm2 save
pm2 startup
```

---

## 5. Conectando os Agentes do Cloudfy Space / n8n

Cada empresa criada no Painel Master recebe um identificador único de webhook (`slug`).

Para conectar o n8n ou o agente do WhatsApp:
- **Entrada de Lead / Chat:**
  `POST https://seu-dominio.com/api/webhooks/{slug_da_empresa}/agent-chat`
- **Consulta Agendada no Google Calendar:**
  `POST https://seu-dominio.com/api/webhooks/{slug_da_empresa}/calendar-booked`
- **Consulta Remarcada:**
  `POST https://seu-dominio.com/api/webhooks/{slug_da_empresa}/calendar-reschedule`
