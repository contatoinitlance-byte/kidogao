import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createApplication } from '../server/application.js'
import { createSupabaseStore } from '../server/store.js'

const testEnv = {
  ADMIN_LOGIN: 'owner@tests',
  ADMIN_PASSWORD: 'administrator-test-password',
  COURIER_LOGIN: 'driver@tests',
  COURIER_PASSWORD: 'courier-test-password',
  SESSION_SECRET: 'test-only-session-secret-with-sufficient-length',
  BUSINESS_TIME_ZONE: 'America/Sao_Paulo',
  NODE_ENV: 'test',
}

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'kidogao-tests-'))
  const app = await createApplication({
    mode: 'test',
    dbPath: join(directory, 'orders.sqlite'),
    env: testEnv,
  })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const address = app.server.address()
  const base = `http://127.0.0.1:${address.port}`
  t.after(async () => {
    await app.close()
    await rm(directory, { recursive: true, force: true })
  })
  return { base, app }
}

async function request(base, path, { method = 'GET', body, cookie } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json()
  return { response, data }
}

async function login(base, username, password) {
  const result = await request(base, '/api/session', { method: 'POST', body: { username, password } })
  const cookie = result.response.headers.get('set-cookie')?.split(';')[0]
  return { ...result, cookie }
}

async function registerCustomer(base, email = 'customer@example.test', name = 'Cliente de Teste') {
  const result = await request(base, '/api/customers', {
    method: 'POST',
    body: { name, email, password: 'customer-test-password-2026' },
  })
  const cookie = result.response.headers.get('set-cookie')?.split(';')[0]
  return { ...result, cookie }
}

function orderBody(overrides = {}) {
  return {
    customerName: 'Cliente de Teste',
    customerPhone: '(11) 98888-7777',
    fulfillment: 'pickup',
    paymentMethod: 'pix',
    items: [{ id: 'l1', quantity: 3, unitPriceCents: 1 }],
    ...overrides,
  }
}

test('Supabase sessions only insert the owner column used by their table', async () => {
  const inserts = []
  const store = createSupabaseStore({
    from(table) {
      return {
        async insert(row) {
          inserts.push({ table, row })
          return { data: null, error: null }
        },
      }
    },
  })

  await store.createSession({
    token_hash: 'staff-token-hash',
    user_id: 'staff-id',
    customer_id: 'customer-id',
    expires_at: '2030-01-01T00:00:00.000Z',
  })
  await store.createSession({
    token_hash: 'customer-token-hash',
    user_id: 'staff-id',
    customer_id: 'customer-id',
    expires_at: '2030-01-01T00:00:00.000Z',
  }, true)

  assert.deepEqual(inserts, [
    {
      table: 'sessions',
      row: {
        token_hash: 'staff-token-hash',
        user_id: 'staff-id',
        expires_at: '2030-01-01T00:00:00.000Z',
      },
    },
    {
      table: 'customer_sessions',
      row: {
        token_hash: 'customer-token-hash',
        customer_id: 'customer-id',
        expires_at: '2030-01-01T00:00:00.000Z',
      },
    },
  ])
})

test('Supabase customer registration stores only a profile until email confirmation', async () => {
  const inserts = []
  const signupCalls = []
  const customer = {
    id: 'auth-user-id',
    full_name: 'Cliente de Teste',
    email: 'customer@example.test',
    created_at: '2030-01-01T00:00:00.000Z',
  }
  const authClient = {
    auth: {
      async signUp(input) {
        signupCalls.push(input)
        return {
          data: { user: { id: 'auth-user-id', identities: [{ id: 'identity-id' }] }, session: null },
          error: null,
        }
      },
      admin: { async deleteUser() { return { error: null } } },
    },
  }
  const store = createSupabaseStore({
    from(table) {
      assert.equal(table, 'customers')
      return {
        insert(row) {
          inserts.push(row)
          return this
        },
        select() { return this },
        async single() { return { data: inserts[0], error: null } },
      }
    },
  }, () => authClient)

  const result = await store.registerCustomer(customer, null, {
    password: 'customer-test-password-2026',
    emailRedirectTo: 'http://localhost:5173',
  })

  assert.equal(result.confirmationRequired, true)
  assert.deepEqual(inserts, [{
    id: 'auth-user-id',
    full_name: customer.full_name,
    email: customer.email,
    created_at: customer.created_at,
  }])
  assert.equal(signupCalls[0].email, customer.email)
  assert.equal(signupCalls[0].password, 'customer-test-password-2026')
  assert.equal(signupCalls[0].options.emailRedirectTo, 'http://localhost:5173')
})

test('Supabase customer registration rejects projects that skip email confirmation', async () => {
  const deletedUsers = []
  const authClient = {
    auth: {
      async signUp() {
        return {
          data: { user: { id: 'auth-user-id', identities: [{ id: 'identity-id' }] }, session: { access_token: 'test-token' } },
          error: null,
        }
      },
      admin: {
        async deleteUser(id) {
          deletedUsers.push(id)
          return { error: null }
        },
      },
    },
  }
  const store = createSupabaseStore({}, () => authClient)

  await assert.rejects(
    store.registerCustomer({
      full_name: 'Cliente de Teste',
      email: 'customer@example.test',
      created_at: '2030-01-01T00:00:00.000Z',
    }, null, { password: 'customer-test-password-2026' }),
    { code: 'email_confirmation_disabled' },
  )
  assert.deepEqual(deletedUsers, ['auth-user-id'])
})

test('Supabase customer login preserves the unconfirmed-email state', async () => {
  const store = createSupabaseStore({}, () => ({
    auth: {
      async signInWithPassword() {
        return { data: null, error: { code: 'email_not_confirmed' } }
      },
    },
  }))

  await assert.rejects(
    store.authenticateCustomer('customer@example.test', 'customer-test-password-2026'),
    { code: 'email_not_confirmed' },
  )
})

test('email confirmation is required before customer sessions are issued', async (t) => {
  let resendRequested = false
  const store = {
    usesSupabaseAuth: true,
    async cleanupExpiredSessions() {},
    async close() {},
    async findStaffByUsername(username) {
      if (username.toLowerCase() === testEnv.ADMIN_LOGIN) {
        return { id: 'admin-id', username, role: 'admin', password_hash: 'unused' }
      }
      if (username.toLowerCase() === testEnv.COURIER_LOGIN) {
        return { id: 'courier-id', username, role: 'courier', password_hash: 'unused' }
      }
      return null
    },
    async registerCustomer() {
      return { confirmationRequired: true }
    },
    async getLoginAttempts() {
      return new Map()
    },
    async authenticateCustomer() {
      const error = new Error('Email address is not confirmed.')
      error.code = 'email_not_confirmed'
      throw error
    },
    async resendCustomerConfirmation() {
      resendRequested = true
    },
  }
  const app = await createApplication({ mode: 'test', env: testEnv, store })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${app.server.address().port}`
  t.after(() => app.close())

  const registration = await request(base, '/api/customers', {
    method: 'POST',
    body: { name: 'Cliente de Teste', email: 'customer@example.test', password: 'customer-test-password-2026' },
  })
  assert.equal(registration.response.status, 201)
  assert.equal(registration.data.confirmationRequired, true)
  assert.equal(registration.response.headers.get('set-cookie'), null)

  const loginResult = await request(base, '/api/session', {
    method: 'POST',
    body: { username: 'customer@example.test', password: 'customer-test-password-2026' },
  })
  assert.equal(loginResult.response.status, 403)
  assert.equal(loginResult.data.code, 'email_not_confirmed')

  const resent = await request(base, '/api/customers/resend-confirmation', {
    method: 'POST',
    body: { email: 'customer@example.test' },
  })
  assert.equal(resent.response.status, 200)
  assert.equal(resendRequested, true)
})

test('orders get unique server codes, persist, and calculate totals from the catalog', async (t) => {
  const { base } = await fixture(t)
  const anonymous = await request(base, '/api/orders', { method: 'POST', body: orderBody() })
  assert.equal(anonymous.response.status, 401)
  const customer = await registerCustomer(base)
  const first = await request(base, '/api/orders', { method: 'POST', cookie: customer.cookie, body: orderBody() })
  const second = await request(base, '/api/orders', { method: 'POST', cookie: customer.cookie, body: orderBody({ customerName: 'Outro nome enviado pelo cliente' }) })

  assert.equal(first.response.status, 201)
  assert.match(first.data.order.code, /^KDG-[A-HJ-NP-Z2-9]{8}$/)
  assert.notEqual(first.data.order.code, second.data.order.code)
  assert.equal(first.data.order.customerName, 'Cliente de Teste')
  assert.equal(first.data.order.totalCents, 6870)
  assert.equal(first.data.order.items[0].unitPriceCents, 2290)
  assert.equal(first.data.order.paymentStatus, 'pending')
})

test('payment and order status remain independent and payment changes are audited', async (t) => {
  const { base } = await fixture(t)
  const customer = await registerCustomer(base)
  const created = await request(base, '/api/orders', { method: 'POST', cookie: customer.cookie, body: orderBody() })
  const admin = await login(base, testEnv.ADMIN_LOGIN, testEnv.ADMIN_PASSWORD)
  assert.equal(admin.response.status, 200)

  const preparing = await request(base, `/api/admin/orders/${created.data.order.id}/status`, {
    method: 'PATCH',
    cookie: admin.cookie,
    body: { status: 'preparing' },
  })
  assert.equal(preparing.data.order.paymentStatus, 'pending')
  assert.equal(preparing.data.order.status, 'preparing')

  const paid = await request(base, `/api/admin/orders/${created.data.order.id}/payment`, {
    method: 'PATCH',
    cookie: admin.cookie,
    body: {},
  })
  assert.equal(paid.data.order.paymentStatus, 'paid')
  assert.equal(paid.data.order.status, 'preparing')
  assert.equal(paid.data.order.paidBy, testEnv.ADMIN_LOGIN)
  assert.equal(paid.data.order.paymentHistory.at(-1).to_status, 'paid')
})

test('delivery details, courier payment confirmation and paid reports use persisted data', async (t) => {
  const { base } = await fixture(t)
  const customer = await registerCustomer(base)
  const order = await request(base, '/api/orders', {
    method: 'POST',
    cookie: customer.cookie,
    body: orderBody({
      fulfillment: 'delivery',
      paymentMethod: 'cash',
      address: { street: 'Rua de Teste', number: '42', neighborhood: 'Centro', complement: 'Casa 2', reference: 'Ao lado da praça' },
    }),
  })
  const admin = await login(base, testEnv.ADMIN_LOGIN, testEnv.ADMIN_PASSWORD)
  const courier = await login(base, testEnv.COURIER_LOGIN, testEnv.COURIER_PASSWORD)
  const cancelled = await request(base, '/api/orders', { method: 'POST', cookie: customer.cookie, body: orderBody({ customerName: 'Pedido cancelado' }) })
  const courierUser = (await request(base, '/api/admin/couriers', { cookie: admin.cookie })).data.couriers[0]

  assert.equal(order.data.order.address.number, '42')
  const assignment = await request(base, `/api/admin/orders/${order.data.order.id}/courier`, {
    method: 'PATCH',
    cookie: admin.cookie,
    body: { assignedCourierId: courierUser.id },
  })
  assert.equal(assignment.data.order.courierPaymentAuthorized, false)

  for (const status of ['preparing', 'ready']) {
    await request(base, `/api/admin/orders/${order.data.order.id}/status`, {
      method: 'PATCH',
      cookie: admin.cookie,
      body: { status },
    })
  }
  await request(base, `/api/admin/orders/${cancelled.data.order.id}/status`, {
    method: 'PATCH',
    cookie: admin.cookie,
    body: { status: 'cancelled' },
  })
  const assigned = await request(base, '/api/courier/orders', { cookie: courier.cookie })
  assert.equal(assigned.data.orders[0].code, order.data.order.code)
  assert.equal(assigned.data.orders[0].address.reference, 'Ao lado da praça')

  const onRoute = await request(base, `/api/courier/orders/${order.data.order.id}/status`, {
    method: 'PATCH',
    cookie: courier.cookie,
    body: { status: 'out_for_delivery' },
  })
  assert.equal(onRoute.data.order.paymentStatus, 'pending')
  const paid = await request(base, `/api/courier/orders/${order.data.order.id}/payment`, {
    method: 'PATCH',
    cookie: courier.cookie,
    body: {},
  })
  assert.equal(paid.data.order.status, 'out_for_delivery')
  assert.equal(paid.data.order.paymentStatus, 'paid')
  assert.equal(paid.data.order.paidBy, testEnv.COURIER_LOGIN)

  const reportDate = new Date().toLocaleDateString('sv-SE', { timeZone: testEnv.BUSINESS_TIME_ZONE })
  const report = await request(base, `/api/admin/reports?period=day&date=${reportDate}`, { cookie: admin.cookie })
  assert.equal(report.data.current.revenueCents, order.data.order.totalCents)
  assert.equal(report.data.current.paid, 1)
  assert.equal(report.data.current.orders, 1)
})

test('customer cannot use staff endpoints and a courier cannot read administrative data', async (t) => {
  const { base } = await fixture(t)
  const denied = await request(base, '/api/admin/orders')
  assert.equal(denied.response.status, 401)

  const courier = await login(base, testEnv.COURIER_LOGIN, testEnv.COURIER_PASSWORD)
  const forbidden = await request(base, '/api/admin/orders', { cookie: courier.cookie })
  assert.equal(forbidden.response.status, 403)
  const signedOut = await request(base, '/api/session', { method: 'DELETE', cookie: courier.cookie })
  assert.equal(signedOut.response.status, 200)
  const restored = await request(base, '/api/session', { cookie: courier.cookie })
  assert.equal(restored.data.user, null)
})

test('login attempts are rate limited by identifier and source', async (t) => {
  const { base } = await fixture(t)
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await login(base, testEnv.ADMIN_LOGIN, 'wrong-password')
    assert.equal(response.response.status, 401)
  }
  const blocked = await login(base, testEnv.ADMIN_LOGIN, testEnv.ADMIN_PASSWORD)
  assert.equal(blocked.response.status, 429)
})

test('administrator can rotate a password and revoke other sessions', async (t) => {
  const { base } = await fixture(t)
  const firstSession = await login(base, testEnv.ADMIN_LOGIN, testEnv.ADMIN_PASSWORD)
  const otherSession = await login(base, testEnv.ADMIN_LOGIN, testEnv.ADMIN_PASSWORD)
  const changed = await request(base, '/api/admin/password', {
    method: 'PATCH',
    cookie: firstSession.cookie,
    body: { currentPassword: testEnv.ADMIN_PASSWORD, newPassword: 'rotated-test-password-2026' },
  })
  assert.equal(changed.response.status, 200)
  assert.equal((await request(base, '/api/admin/orders', { cookie: firstSession.cookie })).response.status, 200)
  assert.equal((await request(base, '/api/admin/orders', { cookie: otherSession.cookie })).response.status, 401)
  assert.equal((await login(base, testEnv.ADMIN_LOGIN, 'rotated-test-password-2026')).response.status, 200)
})

test('delivery address and payment method are validated before creating an order', async (t) => {
  const { base } = await fixture(t)
  const customer = await registerCustomer(base)
  const missingAddress = await request(base, '/api/orders', {
    method: 'POST',
    cookie: customer.cookie,
    body: orderBody({ fulfillment: 'delivery', address: { street: 'Rua', number: '', neighborhood: 'Centro' } }),
  })
  const invalidPayment = await request(base, '/api/orders', {
    method: 'POST',
    cookie: customer.cookie,
    body: orderBody({ paymentMethod: 'unknown' }),
  })
  assert.equal(missingAddress.response.status, 400)
  assert.equal(invalidPayment.response.status, 400)
})

test('customers can register, sign in, and only see their own order progress', async (t) => {
  const { base } = await fixture(t)
  const customer = await registerCustomer(base, 'first@example.test', 'Primeira Cliente')
  assert.equal(customer.response.status, 201)
  assert.equal(customer.data.user.role, 'customer')
  assert.equal(customer.data.user.name, 'Primeira Cliente')
  assert.equal(customer.data.user.email, 'first@example.test')
  assert.equal((await request(base, '/api/session', { cookie: customer.cookie })).data.user.email, 'first@example.test')
  assert.equal((await request(base, '/api/admin/orders', { cookie: customer.cookie })).response.status, 403)

  const duplicate = await registerCustomer(base, 'FIRST@example.test')
  assert.equal(duplicate.response.status, 409)

  const firstOrder = await request(base, '/api/orders', { method: 'POST', cookie: customer.cookie, body: orderBody() })
  const otherCustomer = await registerCustomer(base, 'second@example.test', 'Segunda Cliente')
  const secondOrder = await request(base, '/api/orders', { method: 'POST', cookie: otherCustomer.cookie, body: orderBody() })
  const firstOrders = await request(base, '/api/customer/orders', { cookie: customer.cookie })
  assert.deepEqual(firstOrders.data.orders.map((order) => order.id), [firstOrder.data.order.id])

  const preparing = await request(base, `/api/admin/orders/${firstOrder.data.order.id}/status`, {
    method: 'PATCH',
    cookie: (await login(base, testEnv.ADMIN_LOGIN, testEnv.ADMIN_PASSWORD)).cookie,
    body: { status: 'preparing' },
  })
  assert.equal(preparing.response.status, 200)
  const updatedOrders = await request(base, '/api/customer/orders', { cookie: customer.cookie })
  assert.equal(updatedOrders.data.orders[0].status, 'preparing')
  assert.notEqual(firstOrder.data.order.id, secondOrder.data.order.id)

  const signedIn = await login(base, 'first@example.test', 'customer-test-password-2026')
  assert.equal(signedIn.response.status, 200)
  assert.equal(signedIn.data.user.email, 'first@example.test')
  assert.equal((await request(base, '/api/customer/orders', { cookie: signedIn.cookie })).data.orders.length, 1)
})

test('administrators can add and remove catalog products without changing saved orders', async (t) => {
  const { base } = await fixture(t)
  const admin = await login(base, testEnv.ADMIN_LOGIN, testEnv.ADMIN_PASSWORD)
  const customer = await registerCustomer(base)
  const initialCatalog = await request(base, '/api/products')
  assert.equal(initialCatalog.data.products.length, 9)

  const unauthorized = await request(base, '/api/admin/products')
  assert.equal(unauthorized.response.status, 401)

  const added = await request(base, '/api/admin/products', {
    method: 'POST',
    cookie: admin.cookie,
    body: {
      name: 'Dogão especial',
      description: 'Salsicha, queijo e molho da casa',
      category: 'lanches',
      price: 11.49,
    },
  })
  assert.equal(added.response.status, 201)
  assert.equal(added.data.product.price, 11.49)

  const createdOrder = await request(base, '/api/orders', {
    method: 'POST',
    cookie: customer.cookie,
    body: orderBody({ items: [{ id: added.data.product.id, quantity: 2, unitPriceCents: 1 }] }),
  })
  assert.equal(createdOrder.response.status, 201)
  assert.equal(createdOrder.data.order.totalCents, 2298)
  assert.equal(createdOrder.data.order.items[0].unitPriceCents, 1149)

  const removed = await request(base, `/api/admin/products/${added.data.product.id}`, {
    method: 'DELETE',
    cookie: admin.cookie,
  })
  assert.equal(removed.response.status, 200)
  assert.equal((await request(base, '/api/products')).data.products.some((product) => product.id === added.data.product.id), false)
  assert.equal((await request(base, '/api/customer/orders', { cookie: customer.cookie })).data.orders[0].items[0].name, 'Dogão especial')
  assert.equal((await request(base, '/api/admin/products/dogao-removido', {
    method: 'DELETE',
    cookie: admin.cookie,
  })).response.status, 404)
})
