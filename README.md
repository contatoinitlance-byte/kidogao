# Kidogão

Aplicação de pedidos com site público, API Node, dados persistidos no Supabase e áreas autenticadas para clientes, administração e entregas.

## Requisitos e configuração

- Node.js 22.13 ou superior (Node 24 recomendado).
- Copie `.env.example` para `.env` e configure os valores localmente. `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` são usados somente pelo servidor; nunca exponha a chave secreta em variáveis `VITE_*` ou no frontend. Configure também as credenciais iniciais para `ADMIN_LOGIN`, `ADMIN_PASSWORD`, `COURIER_LOGIN` e `COURIER_PASSWORD`.
- Gere `SESSION_SECRET` com um valor aleatório de pelo menos 32 caracteres. Por exemplo, execute `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"` e copie o resultado para `.env`.
- Abra o SQL Editor do projeto Supabase e execute o conteúdo atualizado de `supabase/schema.sql` (também se já executou uma versão anterior; o script aplica os ajustes necessários). O `.env` é ignorado pelo Git.
- No Supabase, abra Authentication → Sign In / Providers → Email e habilite **Confirm email**. Em Authentication → URL Configuration, configure o Site URL e inclua as URLs do site (por exemplo, `http://localhost:5173` para desenvolvimento) na lista de redirecionamentos permitidos. Para produção, configure também um provedor SMTP próprio para entrega confiável.

As contas iniciais da equipe são criadas na primeira inicialização e suas senhas são armazenadas com scrypt. As senhas de clientes são gerenciadas pelo Supabase Auth; o cadastro só libera o acesso após a confirmação do e-mail. A dashboard permite cadastrar entregadores e o administrador pode trocar a própria senha na área Segurança. Os valores de ambiente criam somente contas ainda inexistentes; depois da primeira inicialização, use a troca autenticada de senha em vez de alterar o `.env`.

## Executar

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

O servidor serve o site e a API na porta configurada (`5173` por padrão). Para produção, gere os arquivos do frontend e inicie o mesmo servidor:

```powershell
npm run build
npm start
```

O Supabase é o armazenamento compartilhado de contas, sessões, produtos, pedidos, pagamentos e históricos. Os produtos iniciais são carregados uma vez a partir de `server/catalog.js`; depois, a equipe pode adicionar e remover produtos na aba Produtos do painel. Configure `BUSINESS_TIME_ZONE` para o fuso usado nos relatórios.

### Deploy na Vercel

A pasta `api/` publica as rotas do backend em uma Vercel Function; `vercel.json` encaminha também as rotas aninhadas, como `/api/customer/orders`, para essa função. Configure as variáveis `ADMIN_LOGIN`, `ADMIN_PASSWORD`, `COURIER_LOGIN`, `COURIER_PASSWORD`, `SESSION_SECRET`, `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` no projeto da Vercel para os ambientes usados. Use `SESSION_SECRET` com pelo menos 32 caracteres e mantenha a chave do Supabase somente nas variáveis do servidor. Faça um novo deploy após salvar as variáveis e confirme que o schema de `supabase/schema.sql` já foi aplicado ao projeto Supabase.

## Fluxos

- Visitantes podem consultar o cardápio sem entrar. Para adicionar itens ao carrinho ou concluir um pedido, precisam criar uma conta com nome, e-mail e senha de ao menos 12 caracteres, confirmar o e-mail e entrar. Se necessário, podem solicitar o reenvio do link de confirmação. O identificador interno `kidogao@acesso` continua sendo aceito no login da equipe e não é tratado como e-mail de cliente.
- Clientes acompanham os pedidos na área Minha conta, com atualização automática do andamento e do pagamento. O servidor recalcula os preços a partir do catálogo compartilhado, gera um código aleatório único e grava pedido, itens e eventos atomicamente no Supabase.
- O pagamento é independente do andamento. A equipe registra a confirmação no painel; cada alteração fica no histórico.
- Administradores veem pedidos e atribuem entregadores. Entregadores só acessam pedidos atribuídos, podem atualizar a rota e confirmar o pagamento durante a entrega.
- Relatórios diários, semanais e mensais contam como faturamento apenas pedidos pagos e não cancelados. As telas sincronizam automaticamente a cada 10 segundos.
- Sessões usam cookie HttpOnly/SameSite, expiração e armazenamento do hash do token. Login é limitado por identificador e origem de rede; rotas administrativas e de entregador verificam papel no servidor.

## Testes

```powershell
npm test
npm run build
```
