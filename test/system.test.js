import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createApplication } from '../server/application.js'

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

test('orders get unique server codes, persist, and calculate totals from the catalog', async (t) => {
  const { base } = await fixture(t)
  const first = await request(base, '/api/orders', { method: 'POST', body: orderBody() })
  const second = await request(base, '/api/orders', { method: 'POST', body: orderBody({ customerName: 'Outra pessoa' }) })

  assert.equal(first.response.status, 201)
  assert.match(first.data.order.code, /^KDG-[A-HJ-NP-Z2-9]{8}$/)
  assert.notEqual(first.data.order.code, second.data.order.code)
  assert.equal(first.data.order.totalCents, 6870)
  assert.equal(first.data.order.items[0].unitPriceCents, 2290)
  assert.equal(first.data.order.paymentStatus, 'pending')
})

test('payment and order status remain independent and payment changes are audited', async (t) => {
  const { base } = await fixture(t)
  const created = await request(base, '/api/orders', { method: 'POST', body: orderBody() })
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

test('delivery details, courier authorization, delivery status and paid reports use persisted data', async (t) => {
  const { base } = await fixture(t)
  const order = await request(base, '/api/orders', {
    method: 'POST',
    body: orderBody({
      fulfillment: 'delivery',
      paymentMethod: 'cash',
      address: { street: 'Rua de Teste', number: '42', neighborhood: 'Centro', complement: 'Casa 2', reference: 'Ao lado da praça' },
    }),
  })
  const admin = await login(base, testEnv.ADMIN_LOGIN, testEnv.ADMIN_PASSWORD)
  const courier = await login(base, testEnv.COURIER_LOGIN, testEnv.COURIER_PASSWORD)
  const cancelled = await request(base, '/api/orders', { method: 'POST', body: orderBody({ customerName: 'Pedido cancelado' }) })
  const courierUser = (await request(base, '/api/admin/couriers', { cookie: admin.cookie })).data.couriers[0]

  assert.equal(order.data.order.address.number, '42')
  const assignment = await request(base, `/api/admin/orders/${order.data.order.id}/courier`, {
    method: 'PATCH',
    cookie: admin.cookie,
    body: { assignedCourierId: courierUser.id, courierPaymentAuthorized: true },
  })
  assert.equal(assignment.data.order.courierPaymentAuthorized, true)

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
  const missingAddress = await request(base, '/api/orders', {
    method: 'POST',
    body: orderBody({ fulfillment: 'delivery', address: { street: 'Rua', number: '', neighborhood: 'Centro' } }),
  })
  const invalidPayment = await request(base, '/api/orders', {
    method: 'POST',
    body: orderBody({ paymentMethod: 'unknown' }),
  })
  assert.equal(missingAddress.response.status, 400)
  assert.equal(invalidPayment.response.status, 400)
})
