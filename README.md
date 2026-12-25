# Kidogão

Aplicação de pedidos com site público, API Node, banco SQLite persistente e áreas autenticadas para administração e entregas.

## Requisitos e configuração

- Node.js 22.13 ou superior (Node 24 recomendado).
- Copie `.env.example` para `.env` e configure os valores localmente. Use as credenciais iniciais fornecidas pelo proprietário para `ADMIN_LOGIN`, `ADMIN_PASSWORD`, `COURIER_LOGIN` e `COURIER_PASSWORD`; elas não ficam no frontend nem no repositório.
- Gere `SESSION_SECRET` com um valor aleatório de pelo menos 32 caracteres. Por exemplo, execute `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"` e copie o resultado para `.env`.
- O arquivo `.env` e o banco `data/kidogao.sqlite` são ignorados pelo Git.

As contas iniciais são criadas na primeira inicialização e as senhas são armazenadas com scrypt. A dashboard permite cadastrar entregadores e o administrador pode trocar a própria senha na área Segurança. Os valores de ambiente criam somente contas ainda inexistentes; depois da primeira inicialização, use a troca autenticada de senha em vez de alterar o `.env`.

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

Mantenha `data/kidogao.sqlite` em um volume persistente e faça backup regular. SQLite atende uma instância Node; deployments com múltiplas instâncias precisam migrar para um banco compartilhado antes de escalar horizontalmente. Configure `BUSINESS_TIME_ZONE` para o fuso usado nos relatórios.

## Fluxos

- Clientes enviam pedidos com dados de contato, itens e pagamento escolhido. O servidor recalcula os preços a partir do catálogo compartilhado, gera um código aleatório único e grava pedido, itens e eventos em transação.
- O pagamento é independente do andamento. A equipe registra a confirmação no painel; cada alteração fica no histórico.
- Administradores veem pedidos, atribuem entregadores e autorizam a cobrança na entrega. Entregadores só acessam pedidos atribuídos e podem atualizar a rota, além de confirmar pagamento quando autorizados.
- Relatórios diários, semanais e mensais contam como faturamento apenas pedidos pagos e não cancelados. As telas sincronizam automaticamente a cada 10 segundos.
- Sessões usam cookie HttpOnly/SameSite, expiração e armazenamento do hash do token. Login é limitado por identificador e origem de rede; rotas administrativas e de entregador verificam papel no servidor.

## Testes

```powershell
npm test
npm run build
```
