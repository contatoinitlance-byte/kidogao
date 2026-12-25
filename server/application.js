import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { createServer as createHttpServer } from 'node:http'
import { productById } from '../src/data/catalog.js'
import { openDatabase } from './database.js'
import { hashPassword, hashToken, verifyPassword } from './security.js'

const SESSION_COOKIE = 'kidogao_session'
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000
const LOGIN_WINDOW_MS = 15 * 60 * 1000
const LOGIN_MAX_FAILURES = 5
const NETWORK_MAX_FAILURES = 30
const paymentMethods = new Set(['cash', 'pix', 'credit', 'debit'])
const statusTransitions = {
  pending: new Set(['preparing', 'cancelled']),
  preparing: new Set(['ready', 'cancelled']),
  ready: new Set(['out_for_delivery', 'completed', 'cancelled']),
  out_for_delivery: new Set(['completed']),
  completed: new Set(),
  cancelled: new Set(),
}
const paymentLabels = { cash: 'Dinheiro', pix: 'Pix', credit: 'Cartão de crédito', debit: 'Cartão de débito' }
const statusLabels = {
  pending: 'Pendente',
  preparing: 'Em preparação',
  ready: 'Pronto',
  out_for_delivery: 'Saiu para entrega',
  completed: 'Concluído',
  cancelled: 'Cancelado',
}
const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
}

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function assert(condition, status, message) {
  if (!condition) throw new HttpError(status, message)
}

function cleanText(value, field, { required = false, max = 180 } = {}) {
  const text = typeof value === 'string' ? value.trim() : ''
  assert(!required || text.length > 0, 400, `Informe ${field}.`)
  assert(text.length <= max, 400, `${field} excede o limite permitido.`)
  return text
}

function passwordValue(value) {
  assert(typeof value === 'string' && value.length > 0 && value.length <= 200, 400, 'Informe uma senha válida.')
  return value
}

function parseCookie(req, name) {
  const cookie = req.headers.cookie || ''
  const entry = cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : ''
}

function readJson(req) {
  return new Promise((resolveBody, reject) => {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
      if (Buffer.byteLength(body) > 65536) {
        reject(new HttpError(413, 'A solicitação é muito grande.'))
        req.destroy()
      }
    })
    req.on('end', () => {
      try {
        resolveBody(body ? JSON.parse(body) : {})
      } catch {
        reject(new HttpError(400, 'Formato JSON inválido.'))
      }
    })
    req.on('error', reject)
  })
}

function json(res, status, value, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  })
  res.end(JSON.stringify(value))
}

function transaction(db, action) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = action()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function createOrderCode(db) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  for (let attempt = 0; attempt < 10; attempt += 1) {
    let suffix = ''
    for (let index = 0; index < 8; index += 1) suffix += alphabet[randomInt(alphabet.length)]
    const code = `KDG-${suffix}`
    if (!db.prepare('SELECT 1 FROM orders WHERE code = ?').get(code)) return code
  }
  throw new HttpError(503, 'Não foi possível gerar o código do pedido. Tente novamente.')
}

function orderRows(db, where = '', params = []) {
  const rows = db.prepare(`
    SELECT o.*, u.username AS courier_username, payer.username AS paid_by_username
    FROM orders o
    LEFT JOIN users u ON u.id = o.assigned_courier_id
    LEFT JOIN users payer ON payer.id = o.paid_by
    ${where}
    ORDER BY o.created_at DESC
  `).all(...params)
  const itemQuery = db.prepare(`
    SELECT product_id, product_name, unit_price_cents, quantity
    FROM order_items WHERE order_id = ? ORDER BY id
  `)
  const eventQuery = db.prepare(`
    SELECT e.from_status, e.to_status, u.username AS changed_by, e.created_at
    FROM order_events e LEFT JOIN users u ON u.id = e.changed_by
    WHERE e.order_id = ? ORDER BY e.id
  `)
  const paymentEventQuery = db.prepare(`
    SELECT e.from_status, e.to_status, e.payment_method, u.username AS changed_by, e.created_at
    FROM payment_events e LEFT JOIN users u ON u.id = e.changed_by
    WHERE e.order_id = ? ORDER BY e.id
  `)
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    fulfillment: row.fulfillment,
    address: row.fulfillment === 'delivery' ? {
      street: row.street,
      number: row.street_number,
      neighborhood: row.neighborhood,
      complement: row.complement,
      reference: row.reference,
    } : null,
    paymentMethod: row.payment_method,
    paymentMethodLabel: paymentLabels[row.payment_method],
    paymentStatus: row.payment_status,
    status: row.status,
    statusLabel: statusLabels[row.status],
    totalCents: row.total_cents,
    assignedCourierId: row.assigned_courier_id,
    courierUsername: row.courier_username,
    courierPaymentAuthorized: Boolean(row.courier_payment_authorized),
    createdAt: row.created_at,
    paidAt: row.paid_at,
    paidBy: row.paid_by_username,
    items: itemQuery.all(row.id).map((item) => ({
      id: item.product_id,
      name: item.product_name,
      unitPriceCents: item.unit_price_cents,
      quantity: item.quantity,
    })),
    history: eventQuery.all(row.id),
    paymentHistory: paymentEventQuery.all(row.id),
  }))
}

function safeUser(user) {
  return { id: user.id, username: user.username, role: user.role }
}

function validateOrder(body) {
  assert(body && typeof body === 'object', 400, 'Dados do pedido inválidos.')
  const customerName = cleanText(body.customerName, 'o nome', { required: true, max: 100 })
  const customerPhone = cleanText(body.customerPhone, 'o telefone', { required: true, max: 30 })
  assert(customerPhone.replace(/\D/g, '').length >= 8, 400, 'Informe um telefone válido.')
  assert(body.fulfillment === 'pickup' || body.fulfillment === 'delivery', 400, 'Escolha retirada ou entrega.')
  assert(paymentMethods.has(body.paymentMethod), 400, 'Escolha uma forma de pagamento válida.')
  assert(Array.isArray(body.items) && body.items.length > 0 && body.items.length <= 30, 400, 'Adicione ao menos um produto.')

  const items = body.items.map((item) => {
    assert(item && typeof item.id === 'string', 400, 'Produto inválido.')
    const product = productById[item.id]
    assert(product, 400, 'Um produto do pedido não está disponível.')
    const quantity = Number(item.quantity)
    assert(Number.isInteger(quantity) && quantity >= 1 && quantity <= 30, 400, 'Quantidade inválida.')
    const unitPriceCents = Math.round(product.price * 100)
    return {
      id: product.id,
      name: product.name,
      unitPriceCents,
      quantity,
      lineTotalCents: unitPriceCents * quantity,
    }
  })
  const address = body.fulfillment === 'delivery' ? {
    street: cleanText(body.address?.street, 'a rua', { required: true, max: 160 }),
    number: cleanText(body.address?.number, 'o número', { required: true, max: 30 }),
    neighborhood: cleanText(body.address?.neighborhood, 'o bairro', { required: true, max: 100 }),
    complement: cleanText(body.address?.complement, 'o complemento', { max: 100 }),
    reference: cleanText(body.address?.reference, 'a referência', { max: 160 }),
  } : { street: '', number: '', neighborhood: '', complement: '', reference: '' }

  return {
    customerName,
    customerPhone,
    fulfillment: body.fulfillment,
    paymentMethod: body.paymentMethod,
    address,
    items,
    totalCents: items.reduce((sum, item) => sum + item.lineTotalCents, 0),
  }
}

function localDateStart(dateText) {
  const [year, month, day] = dateText.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  assert(date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day, 400, 'Data inválida.')
  return date
}

function reportRange(period, dateText) {
  const selected = localDateStart(dateText)
  let start
  let end
  let previousStart
  let previousEnd
  if (period === 'day') {
    start = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate())
    end = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() + 1)
    previousStart = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() - 1)
    previousEnd = start
  } else if (period === 'week') {
    const mondayOffset = (selected.getDay() + 6) % 7
    start = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() - mondayOffset)
    end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7)
    previousStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 7)
    previousEnd = start
  } else if (period === 'month') {
    start = new Date(selected.getFullYear(), selected.getMonth(), 1)
    end = new Date(selected.getFullYear(), selected.getMonth() + 1, 1)
    previousStart = new Date(selected.getFullYear(), selected.getMonth() - 1, 1)
    previousEnd = start
  } else {
    throw new HttpError(400, 'Período de relatório inválido.')
  }
  return { start, end, previousStart, previousEnd }
}

function iso(date) {
  return date.toISOString()
}

function reportAggregate(db, start, end) {
  return db.prepare(`
    SELECT
      COUNT(*) AS order_count,
      SUM(CASE WHEN payment_status = 'paid' THEN 1 ELSE 0 END) AS paid_count,
      SUM(CASE WHEN payment_status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
      SUM(CASE WHEN payment_status = 'paid' THEN total_cents ELSE 0 END) AS revenue_cents
    FROM orders
    WHERE status <> 'cancelled' AND created_at >= ? AND created_at < ?
  `).get(iso(start), iso(end))
}

function createReport(db, period, dateText) {
  const { start, end, previousStart, previousEnd } = reportRange(period, dateText)
  const current = reportAggregate(db, start, end)
  const previous = reportAggregate(db, previousStart, previousEnd)
  const sales = db.prepare(`
    SELECT date(created_at, 'localtime') AS day,
      SUM(CASE WHEN payment_status = 'paid' THEN total_cents ELSE 0 END) AS revenue_cents,
      COUNT(*) AS order_count,
      SUM(CASE WHEN payment_status = 'paid' THEN 1 ELSE 0 END) AS paid_count
    FROM orders
    WHERE status <> 'cancelled' AND created_at >= ? AND created_at < ?
    GROUP BY date(created_at, 'localtime') ORDER BY day
  `).all(iso(start), iso(end))
  const paymentMethods = db.prepare(`
    SELECT payment_method, COUNT(*) AS order_count, SUM(total_cents) AS revenue_cents
    FROM orders
    WHERE status <> 'cancelled' AND payment_status = 'paid' AND created_at >= ? AND created_at < ?
    GROUP BY payment_method
  `).all(iso(start), iso(end))
  const details = orderRows(db, `
    WHERE o.status <> 'cancelled' AND o.created_at >= ? AND o.created_at < ?
  `, [iso(start), iso(end)])
  const normalize = (row) => ({
    orders: row.order_count || 0,
    paid: row.paid_count || 0,
    pending: row.pending_count || 0,
    revenueCents: row.revenue_cents || 0,
    averageTicketCents: row.paid_count ? Math.round(row.revenue_cents / row.paid_count) : 0,
  })
  const now = normalize(current)
  const before = normalize(previous)
  const variation = (value, oldValue) => oldValue === 0 ? null : Math.round(((value - oldValue) / oldValue) * 10000) / 100
  return {
    period,
    from: start.toISOString(),
    to: end.toISOString(),
    current: now,
    previous: before,
    comparison: {
      revenuePercent: variation(now.revenueCents, before.revenueCents),
      ordersPercent: variation(now.orders, before.orders),
    },
    salesByDay: sales,
    paymentMethods: paymentMethods.map((method) => ({
      ...method,
      label: paymentLabels[method.payment_method],
    })),
    orders: details,
  }
}

function setSessionCookie(req, res, token, maxAgeSeconds, secure) {
  const secureFlag = secure ? '; Secure' : ''
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}${secureFlag}`)
}

function ensureSameOrigin(req) {
  const origin = req.headers.origin
  if (!origin) return
  let requestOrigin
  try {
    requestOrigin = new URL(origin)
  } catch {
    throw new HttpError(403, 'Origem da solicitação inválida.')
  }
  assert(requestOrigin.host === req.headers.host, 403, 'Origem da solicitação não autorizada.')
}

function createApi({ db, sessionSecret, secureCookies, dummyPasswordHash }) {
  const getSessionUser = (req) => {
    const token = parseCookie(req, SESSION_COOKIE)
    if (!token) return null
    const session = db.prepare(`
      SELECT s.token_hash, s.user_id, u.username, u.role
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?
    `).get(hashToken(token), new Date().toISOString())
    if (!session) return null
    return { id: session.user_id, username: session.username, role: session.role }
  }
  const requireRole = (user, role) => {
    assert(user, 401, 'Faça login para continuar.')
    assert(user.role === role, 403, 'Você não tem permissão para acessar esta área.')
  }
  const loginIdentity = (scope, identifier, ip, secret) => createHash('sha256')
    .update(`${scope}\0${identifier.toLowerCase()}\0${ip}\0${secret}`)
    .digest('hex')

  return async (req, res, url) => {
    const method = req.method || 'GET'
    const pathname = url.pathname
    const mutate = !['GET', 'HEAD', 'OPTIONS'].includes(method)
    if (mutate) ensureSameOrigin(req)

    if (method === 'POST' && pathname === '/api/orders') {
      const body = validateOrder(await readJson(req))
      const orderId = randomUUID()
      const code = createOrderCode(db)
      const createdAt = new Date().toISOString()
      transaction(db, () => {
        db.prepare(`
          INSERT INTO orders (
            id, code, customer_name, customer_phone, fulfillment, street, street_number,
            neighborhood, complement, reference, payment_method, total_cents, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          orderId, code, body.customerName, body.customerPhone, body.fulfillment,
          body.address.street, body.address.number, body.address.neighborhood,
          body.address.complement, body.address.reference, body.paymentMethod,
          body.totalCents, createdAt,
        )
        const insertItem = db.prepare(`
          INSERT INTO order_items (order_id, product_id, product_name, unit_price_cents, quantity)
          VALUES (?, ?, ?, ?, ?)
        `)
        for (const item of body.items) insertItem.run(orderId, item.id, item.name, item.unitPriceCents, item.quantity)
        db.prepare(`
          INSERT INTO payment_events (order_id, from_status, to_status, payment_method, changed_by, created_at)
          VALUES (?, 'none', 'pending', ?, NULL, ?)
        `).run(orderId, body.paymentMethod, createdAt)
        db.prepare(`
          INSERT INTO order_events (order_id, from_status, to_status, changed_by, created_at)
          VALUES (?, 'none', 'pending', NULL, ?)
        `).run(orderId, createdAt)
      })
      return json(res, 201, { order: orderRows(db, 'WHERE o.id = ?', [orderId])[0] })
    }

    if (method === 'POST' && pathname === '/api/session') {
      const body = await readJson(req)
      const username = cleanText(body.username, 'o identificador', { required: true, max: 120 })
      const password = passwordValue(body.password)
      const ip = req.socket.remoteAddress || 'unknown'
      const identities = [
        { hash: loginIdentity('user', username, ip, sessionSecret), limit: LOGIN_MAX_FAILURES },
        { hash: loginIdentity('network', '', ip, sessionSecret), limit: NETWORK_MAX_FAILURES },
      ]
      const now = Date.now()
      const getAttempts = db.prepare('SELECT failures, window_started_at FROM login_attempts WHERE identity_hash = ?')
      const previousAttempts = identities.map((identity) => ({
        ...identity,
        attempts: getAttempts.get(identity.hash),
      }))
      if (previousAttempts.some(({ attempts, limit }) => attempts && now - attempts.window_started_at < LOGIN_WINDOW_MS && attempts.failures >= limit)) {
        throw new HttpError(429, 'Muitas tentativas. Aguarde 15 minutos e tente novamente.')
      }
      const account = db.prepare('SELECT id, username, password_hash, role FROM users WHERE username = ? COLLATE NOCASE').get(username)
      const valid = await verifyPassword(password, account?.password_hash || dummyPasswordHash)
      if (!valid) {
        const recordFailure = db.prepare(`
          INSERT INTO login_attempts (identity_hash, failures, window_started_at) VALUES (?, ?, ?)
          ON CONFLICT(identity_hash) DO UPDATE SET failures = excluded.failures, window_started_at = excluded.window_started_at
        `)
        for (const { hash, attempts } of previousAttempts) {
          const inWindow = attempts && now - attempts.window_started_at < LOGIN_WINDOW_MS
          recordFailure.run(hash, inWindow ? attempts.failures + 1 : 1, inWindow ? attempts.window_started_at : now)
        }
        throw new HttpError(401, 'Identificador ou senha inválidos.')
      }
      const clearAttempts = db.prepare('DELETE FROM login_attempts WHERE identity_hash = ?')
      for (const { hash } of identities) clearAttempts.run(hash)
      const token = randomBytes(32).toString('base64url')
      const expiresAt = new Date(Date.now() + SESSION_DURATION_MS).toISOString()
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hashToken(token), account.id, expiresAt)
      setSessionCookie(req, res, token, SESSION_DURATION_MS / 1000, secureCookies)
      return json(res, 200, { user: safeUser(account), expiresAt })
    }

    if (method === 'GET' && pathname === '/api/session') {
      const user = getSessionUser(req)
      return json(res, 200, { user: user ? safeUser(user) : null })
    }

    if (method === 'DELETE' && pathname === '/api/session') {
      const token = parseCookie(req, SESSION_COOKIE)
      if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
      setSessionCookie(req, res, '', 0, secureCookies)
      return json(res, 200, { ok: true })
    }

    const user = getSessionUser(req)

    if (method === 'GET' && pathname === '/api/admin/orders') {
      requireRole(user, 'admin')
      return json(res, 200, { orders: orderRows(db) })
    }

    if (method === 'GET' && pathname === '/api/admin/couriers') {
      requireRole(user, 'admin')
      const couriers = db.prepare(`
        SELECT u.id, u.username, u.created_at,
          SUM(CASE WHEN o.status NOT IN ('completed', 'cancelled') THEN 1 ELSE 0 END) AS active_orders
        FROM users u LEFT JOIN orders o ON o.assigned_courier_id = u.id
        WHERE u.role = 'courier' GROUP BY u.id ORDER BY u.created_at
      `).all()
      return json(res, 200, { couriers })
    }

    if (method === 'POST' && pathname === '/api/admin/couriers') {
      requireRole(user, 'admin')
      const body = await readJson(req)
      const username = cleanText(body.username, 'o identificador do entregador', { required: true, max: 120 })
      const password = passwordValue(body.password)
      assert(password.length >= 12, 400, 'A senha do entregador deve ter ao menos 12 caracteres.')
      const id = randomUUID()
      const passwordHash = await hashPassword(password)
      try {
        db.prepare('INSERT INTO users (id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(id, username, passwordHash, 'courier', new Date().toISOString())
      } catch (error) {
        if (String(error.code).startsWith('SQLITE_CONSTRAINT')) throw new HttpError(409, 'Este identificador já está cadastrado.')
        throw error
      }
      return json(res, 201, { courier: safeUser({ id, username, role: 'courier' }) })
    }

    if (method === 'PATCH' && pathname === '/api/admin/password') {
      requireRole(user, 'admin')
      const body = await readJson(req)
      const currentPassword = passwordValue(body.currentPassword)
      const newPassword = passwordValue(body.newPassword)
      assert(newPassword.length >= 12, 400, 'A nova senha deve ter ao menos 12 caracteres.')
      const account = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id)
      assert(await verifyPassword(currentPassword, account.password_hash), 401, 'A senha atual está incorreta.')
      const passwordHash = await hashPassword(newPassword)
      const currentTokenHash = hashToken(parseCookie(req, SESSION_COOKIE))
      transaction(db, () => {
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, user.id)
        db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(user.id, currentTokenHash)
      })
      return json(res, 200, { ok: true })
    }

    const reportMatch = pathname === '/api/admin/reports' && method === 'GET'
    if (reportMatch) {
      requireRole(user, 'admin')
      const period = url.searchParams.get('period') || 'day'
      const date = url.searchParams.get('date') || new Date().toLocaleDateString('sv-SE')
      return json(res, 200, createReport(db, period, date))
    }

    const adminOrderMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/(payment|status|courier)$/)
    if (adminOrderMatch && method === 'PATCH') {
      requireRole(user, 'admin')
      const [, orderId, action] = adminOrderMatch
      const body = await readJson(req)
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId)
      assert(order, 404, 'Pedido não encontrado.')
      const now = new Date().toISOString()
      if (action === 'payment') {
        assert(order.status !== 'cancelled', 409, 'Pedidos cancelados não podem receber confirmação de pagamento.')
        assert(order.payment_status === 'pending', 409, 'Este pedido não está pendente de pagamento.')
        transaction(db, () => {
          db.prepare("UPDATE orders SET payment_status = 'paid', paid_at = ?, paid_by = ? WHERE id = ?")
            .run(now, user.id, orderId)
          db.prepare(`
            INSERT INTO payment_events (order_id, from_status, to_status, payment_method, changed_by, created_at)
            VALUES (?, ?, 'paid', ?, ?, ?)
          `).run(orderId, order.payment_status, order.payment_method, user.id, now)
        })
      } else if (action === 'status') {
        assert(statusTransitions[order.status]?.has(body.status), 409, 'Esta mudança de andamento não é permitida.')
        if (body.status === 'out_for_delivery') {
          assert(order.fulfillment === 'delivery' && order.assigned_courier_id, 409, 'Atribua um entregador antes de iniciar a rota.')
        }
        transaction(db, () => {
          db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(body.status, orderId)
          db.prepare(`
            INSERT INTO order_events (order_id, from_status, to_status, changed_by, created_at)
            VALUES (?, ?, ?, ?, ?)
          `).run(orderId, order.status, body.status, user.id, now)
        })
      } else {
        if (body.assignedCourierId) {
          const courier = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'courier'").get(body.assignedCourierId)
          assert(courier, 400, 'Entregador inválido.')
          assert(order.fulfillment === 'delivery', 409, 'Pedidos para retirada não podem ser atribuídos a entregadores.')
          assert(!['completed', 'cancelled'].includes(order.status), 409, 'Este pedido não está mais ativo.')
        }
        assert(!body.courierPaymentAuthorized || (body.assignedCourierId && order.payment_status === 'pending' && order.fulfillment === 'delivery'), 400, 'Atribua um entregador a um pedido pendente antes de autorizar a cobrança.')
        transaction(db, () => {
          db.prepare('UPDATE orders SET assigned_courier_id = ?, courier_payment_authorized = ? WHERE id = ?')
            .run(body.assignedCourierId || null, body.courierPaymentAuthorized ? 1 : 0, orderId)
        })
      }
      return json(res, 200, { order: orderRows(db, 'WHERE o.id = ?', [orderId])[0] })
    }

    if (method === 'GET' && pathname === '/api/courier/orders') {
      requireRole(user, 'courier')
      return json(res, 200, {
        orders: orderRows(db, `
          WHERE o.assigned_courier_id = ? AND o.status NOT IN ('completed', 'cancelled')
        `, [user.id]),
      })
    }

    const courierOrderMatch = pathname.match(/^\/api\/courier\/orders\/([^/]+)\/(status|payment)$/)
    if (courierOrderMatch && method === 'PATCH') {
      requireRole(user, 'courier')
      const [, orderId, action] = courierOrderMatch
      const order = db.prepare('SELECT * FROM orders WHERE id = ? AND assigned_courier_id = ?').get(orderId, user.id)
      assert(order, 404, 'Entrega não encontrada.')
      assert(!['completed', 'cancelled'].includes(order.status), 409, 'Esta entrega já foi encerrada.')
      const body = await readJson(req)
      const now = new Date().toISOString()
      if (action === 'status') {
        const allowed = order.status === 'ready' ? 'out_for_delivery' : order.status === 'out_for_delivery' ? 'completed' : ''
        assert(body.status === allowed, 409, 'Esta mudança de andamento não é permitida para o entregador.')
        transaction(db, () => {
          db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(body.status, orderId)
          db.prepare(`
            INSERT INTO order_events (order_id, from_status, to_status, changed_by, created_at)
            VALUES (?, ?, ?, ?, ?)
          `).run(orderId, order.status, body.status, user.id, now)
        })
      } else {
        assert(order.status === 'out_for_delivery', 409, 'Confirme o recebimento somente durante a entrega.')
        assert(order.courier_payment_authorized === 1, 403, 'O administrador ainda não autorizou esta cobrança.')
        assert(order.payment_status === 'pending', 409, 'Este pedido não está pendente de pagamento.')
        transaction(db, () => {
          db.prepare("UPDATE orders SET payment_status = 'paid', paid_at = ?, paid_by = ? WHERE id = ?")
            .run(now, user.id, orderId)
          db.prepare(`
            INSERT INTO payment_events (order_id, from_status, to_status, payment_method, changed_by, created_at)
            VALUES (?, ?, 'paid', ?, ?, ?)
          `).run(orderId, order.payment_status, order.payment_method, user.id, now)
        })
      }
      return json(res, 200, { order: orderRows(db, 'WHERE o.id = ?', [orderId])[0] })
    }

    throw new HttpError(404, 'Rota não encontrada.')
  }
}

async function seedAccount(db, { username, password, role }) {
  if (!username && !password) return
  assert(username && password, 500, `Configure o identificador e a senha da conta ${role} no ambiente do servidor.`)
  assert(password.length >= 8, 500, `A senha da conta ${role} deve ter ao menos 8 caracteres.`)
  const existing = db.prepare('SELECT id, role FROM users WHERE username = ? COLLATE NOCASE').get(username)
  if (existing) {
    assert(existing.role === role, 500, 'Os identificadores iniciais de administrador e entregador devem ser diferentes.')
    return
  }
  db.prepare('INSERT INTO users (id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(randomUUID(), username, await hashPassword(password), role, new Date().toISOString())
}

function staticFile(req, res, pathname, distPath) {
  const requested = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1))
  const candidate = resolve(distPath, requested)
  if (!candidate.startsWith(`${distPath}${sep}`) && candidate !== resolve(distPath, 'index.html')) return false
  if (!existsSync(candidate) || !statSync(candidate).isFile()) return false
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[extname(candidate)] || 'application/octet-stream',
    'Cache-Control': candidate.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  })
  if (req.method === 'HEAD') res.end()
  else createReadStream(candidate).pipe(res)
  return true
}

export async function createApplication(options = {}) {
  const env = options.env || process.env
  assert(env.ADMIN_LOGIN && env.ADMIN_PASSWORD, 500, 'Configure ADMIN_LOGIN e ADMIN_PASSWORD no ambiente do servidor.')
  assert(env.COURIER_LOGIN && env.COURIER_PASSWORD, 500, 'Configure COURIER_LOGIN e COURIER_PASSWORD no ambiente do servidor.')
  assert(env.SESSION_SECRET?.length >= 32, 500, 'Configure SESSION_SECRET com pelo menos 32 caracteres no ambiente do servidor.')
  assert(env.ADMIN_LOGIN.toLowerCase() !== env.COURIER_LOGIN.toLowerCase(), 500, 'Use identificadores diferentes para administrador e entregador.')
  process.env.TZ = env.BUSINESS_TIME_ZONE || 'America/Sao_Paulo'
  const db = openDatabase(options.dbPath || env.DATABASE_PATH || 'data/kidogao.sqlite')
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString())
  try {
    await seedAccount(db, {
      username: env.ADMIN_LOGIN,
      password: env.ADMIN_PASSWORD,
      role: 'admin',
    })
    await seedAccount(db, {
      username: env.COURIER_LOGIN,
      password: env.COURIER_PASSWORD,
      role: 'courier',
    })
  } catch (error) {
    db.close()
    throw error
  }
  const sessionSecret = env.SESSION_SECRET
  const api = createApi({
    db,
    sessionSecret,
    secureCookies: env.NODE_ENV === 'production',
    dummyPasswordHash: await hashPassword(randomBytes(24).toString('hex')),
  })
  const development = options.mode === 'development'
  let vite
  if (development) {
    const { createServer: createViteServer } = await import('vite')
    vite = await createViteServer({ server: { middlewareMode: true }, appType: 'custom' })
  }
  const distPath = resolve(options.distPath || 'dist')
  const server = createHttpServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    res.setHeader('X-Frame-Options', 'DENY')
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
      if (url.pathname.startsWith('/api/')) {
        await api(req, res, url)
        return
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Método não permitido.')
      if (vite) {
        vite.middlewares(req, res, async (error) => {
          if (error) {
            vite.ssrFixStacktrace(error)
            res.statusCode = 500
            res.end('Erro interno do servidor.')
            return
          }
          if (!res.writableEnded && (req.method === 'GET' || req.method === 'HEAD') && !extname(url.pathname)) {
            try {
              const html = await vite.transformIndexHtml(url.pathname, readFileSync(resolve('index.html'), 'utf8'))
              res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
              res.end(req.method === 'HEAD' ? undefined : html)
            } catch (transformError) {
              vite.ssrFixStacktrace(transformError)
              console.error(transformError)
              res.statusCode = 500
              res.end('Erro interno do servidor.')
            }
            return
          }
          if (!res.writableEnded) {
            res.statusCode = 404
            res.end('Arquivo não encontrado.')
          }
        })
        return
      }
      if (staticFile(req, res, url.pathname, distPath)) return
      if (staticFile(req, res, '/index.html', distPath)) return
      throw new HttpError(404, 'Página não encontrada.')
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500
      if (status >= 500) console.error(error)
      if (!res.headersSent) json(res, status, { error: status >= 500 ? 'Erro interno do servidor.' : error.message })
      else res.end()
    }
  })
  return {
    db,
    server,
    async close() {
      await new Promise((resolveClose, reject) => {
        server.close((error) => error ? reject(error) : resolveClose())
      })
      if (vite) await vite.close()
      db.close()
    },
  }
}
