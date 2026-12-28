import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { createServer as createHttpServer } from 'node:http'
import { createClient } from '@supabase/supabase-js'
import { products as initialCatalog } from '../src/data/catalog.js'
import { openDatabase } from './database.js'
import { hashPassword, hashToken, verifyPassword } from './security.js'
import { createSqliteStore, createSupabaseStore } from './store.js'

const SESSION_COOKIE = 'kidogao_session'
const CUSTOMER_SESSION_COOKIE = 'kidogao_customer_session'
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000
const LOGIN_WINDOW_MS = 15 * 60 * 1000
const LOGIN_MAX_FAILURES = 5
const NETWORK_MAX_FAILURES = 30
const paymentMethods = new Set(['cash', 'pix', 'credit', 'debit'])
const productCategories = new Set(['pizzas', 'lanches', 'bebidas'])
const initialProducts = Object.entries(initialCatalog).flatMap(([category, products]) => products.map((product) => ({
  id: product.id,
  category,
  name: product.name,
  description: product.description,
  price_cents: Math.round(product.price * 100),
  active: true,
  created_at: new Date().toISOString(),
})))
const statusTransitions = {
  pending: new Set(['preparing', 'cancelled']),
  preparing: new Set(['ready', 'cancelled']),
  ready: new Set(['out_for_delivery', 'completed', 'cancelled']),
  out_for_delivery: new Set(['completed']),
  completed: new Set(),
  cancelled: new Set(),
}
const paymentLabels = { cash: 'Dinheiro', pix: 'Pix', credit: 'Cartão de crédito', debit: 'Cartão de débito' }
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
  constructor(status, message, code) {
    super(message)
    this.status = status
    this.code = code
  }
}

function assert(condition, status, message) {
  if (!condition) throw new HttpError(status, message)
}

function isUniqueConstraint(error) {
  return error?.code === '23505' || (Number.isInteger(error?.errcode) && (error.errcode & 0xff) === 19)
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
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      try {
        return Promise.resolve(JSON.parse(req.body))
      } catch {
        return Promise.reject(new HttpError(400, 'Formato JSON inválido.'))
      }
    }
    return Promise.resolve(req.body)
  }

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

function createOrderCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let suffix = ''
  for (let index = 0; index < 8; index += 1) suffix += alphabet[randomInt(alphabet.length)]
  return `KDG-${suffix}`
}

function safeUser(user) {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    ...(user.role === 'customer' ? { name: user.full_name, email: user.email } : {}),
  }
}

async function validateOrder(body, accountName, store) {
  assert(body && typeof body === 'object', 400, 'Dados do pedido inválidos.')
  const customerPhone = cleanText(body.customerPhone, 'o telefone', { required: true, max: 30 })
  assert(customerPhone.replace(/\D/g, '').length >= 8, 400, 'Informe um telefone válido.')
  assert(body.fulfillment === 'pickup' || body.fulfillment === 'delivery', 400, 'Escolha retirada ou entrega.')
  assert(paymentMethods.has(body.paymentMethod), 400, 'Escolha uma forma de pagamento válida.')
  assert(Array.isArray(body.items) && body.items.length > 0 && body.items.length <= 30, 400, 'Adicione ao menos um produto.')

  const catalog = new Map((await store.listProducts()).map((product) => [product.id, product]))
  const items = body.items.map((item) => {
    assert(item && typeof item.id === 'string', 400, 'Produto inválido.')
    const product = catalog.get(item.id)
    assert(product, 400, 'Um produto do pedido não está disponível.')
    const quantity = Number(item.quantity)
    assert(Number.isInteger(quantity) && quantity >= 1 && quantity <= 30, 400, 'Quantidade inválida.')
    const unitPriceCents = Number(product.price_cents)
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
    customerName: accountName,
    customerPhone,
    fulfillment: body.fulfillment,
    paymentMethod: body.paymentMethod,
    address,
    items,
    totalCents: items.reduce((sum, item) => sum + item.lineTotalCents, 0),
  }
}

function validateNewProduct(body) {
  assert(body && typeof body === 'object' && !Array.isArray(body), 400, 'Dados do produto inválidos.')
  const name = cleanText(body.name, 'o nome do produto', { required: true, max: 100 })
  const description = cleanText(body.description, 'a descrição', { max: 300 })
  const category = cleanText(body.category, 'a categoria', { required: true, max: 20 })
  assert(productCategories.has(category), 400, 'Escolha uma categoria válida.')
  const price = Number(body.price)
  assert(Number.isFinite(price) && price >= 0.01 && price <= 10000, 400, 'Informe um preço entre R$ 0,01 e R$ 10.000,00.')
  return {
    id: randomUUID(),
    category,
    name,
    description,
    price_cents: Math.round(price * 100),
    active: true,
    created_at: new Date().toISOString(),
  }
}

function publicProduct(product) {
  return {
    id: product.id,
    category: product.category,
    name: product.name,
    description: product.description,
    price: Number(product.price_cents) / 100,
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

async function createReport(store, period, dateText) {
  const { start, end, previousStart, previousEnd } = reportRange(period, dateText)
  const [details, previousDetails] = await Promise.all([
    store.listOrders({ from: iso(start), to: iso(end), excludeCancelled: true }),
    store.listOrders({ from: iso(previousStart), to: iso(previousEnd), excludeCancelled: true }, false),
  ])
  const aggregate = (orders) => {
    const paid = orders.filter((order) => order.paymentStatus === 'paid')
    const revenueCents = paid.reduce((sum, order) => sum + order.totalCents, 0)
    return {
      orders: orders.length,
      paid: paid.length,
      pending: orders.length - paid.length,
      revenueCents,
      averageTicketCents: paid.length ? Math.round(revenueCents / paid.length) : 0,
    }
  }
  const now = aggregate(details)
  const before = aggregate(previousDetails)
  const variation = (value, oldValue) => oldValue === 0 ? null : Math.round(((value - oldValue) / oldValue) * 10000) / 100
  const salesByDay = new Map()
  const methods = new Map()
  for (const order of details) {
    const day = new Date(order.createdAt).toLocaleDateString('sv-SE', { timeZone: process.env.BUSINESS_TIME_ZONE || 'America/Sao_Paulo' })
    const daily = salesByDay.get(day) || { day, revenue_cents: 0, order_count: 0, paid_count: 0 }
    daily.order_count += 1
    if (order.paymentStatus === 'paid') {
      daily.paid_count += 1
      daily.revenue_cents += order.totalCents
      const method = methods.get(order.paymentMethod) || { payment_method: order.paymentMethod, order_count: 0, revenue_cents: 0 }
      method.order_count += 1
      method.revenue_cents += order.totalCents
      methods.set(order.paymentMethod, method)
    }
    salesByDay.set(day, daily)
  }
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
    salesByDay: [...salesByDay.values()].sort((left, right) => left.day.localeCompare(right.day)),
    paymentMethods: [...methods.values()].map((method) => ({
      ...method,
      label: paymentLabels[method.payment_method],
    })),
    orders: details,
  }
}

function setSessionCookie(req, res, token, maxAgeSeconds, secure, cookieName = SESSION_COOKIE) {
  const secureFlag = secure ? '; Secure' : ''
  res.setHeader('Set-Cookie', `${cookieName}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}${secureFlag}`)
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

async function persistOrderChange(operation) {
  try {
    await operation()
  } catch (error) {
    if (error.code === 'P0001') throw new HttpError(409, error.message)
    throw error
  }
}

function createApi({ store, sessionSecret, secureCookies, dummyPasswordHash }) {
  const getSessionUser = (req) => {
    const staffToken = parseCookie(req, SESSION_COOKIE)
    const customerToken = parseCookie(req, CUSTOMER_SESSION_COOKIE)
    return store.findSession(
      staffToken ? hashToken(staffToken) : null,
      customerToken ? hashToken(customerToken) : null,
      new Date().toISOString(),
    )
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

    if (method === 'POST' && pathname === '/api/customers') {
      const body = await readJson(req)
      const fullName = cleanText(body.name, 'seu nome', { required: true, max: 100 })
      const email = cleanText(body.email, 'um e-mail válido', { required: true, max: 254 }).toLowerCase()
      assert(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 400, 'Informe um e-mail válido.')
      const password = passwordValue(body.password)
      assert(password.length >= 12, 400, 'A senha deve ter ao menos 12 caracteres.')
      const createdAt = new Date().toISOString()
      const customer = {
        ...(store.usesSupabaseAuth ? {} : {
          id: randomUUID(),
          password_hash: await hashPassword(password),
        }),
        full_name: fullName,
        email,
        created_at: createdAt,
      }
      const token = store.usesSupabaseAuth ? null : randomBytes(32).toString('base64url')
      const expiresAt = store.usesSupabaseAuth ? null : new Date(Date.now() + SESSION_DURATION_MS).toISOString()
      try {
        const registered = await store.registerCustomer(customer, token ? {
          token_hash: hashToken(token),
          expires_at: expiresAt,
        } : null, {
          password,
          emailRedirectTo: req.headers.origin ? new URL(req.headers.origin).origin : undefined,
        })
        if (registered?.confirmationRequired) {
          return json(res, 201, { confirmationRequired: true, email })
        }
      } catch (error) {
        if (isUniqueConstraint(error)) throw new HttpError(409, 'Este e-mail já está cadastrado ou reservado para outra conta.')
        if (error.code === 'email_confirmation_disabled') {
          throw new HttpError(503, 'Ative “Confirm email” nas configurações de autenticação por e-mail do Supabase.', error.code)
        }
        if (error.code === 'email_address_invalid') throw new HttpError(400, 'Informe um e-mail válido.')
        if (error.code === 'weak_password') throw new HttpError(400, 'A senha não atende aos requisitos do Supabase.')
        if (error.code === 'over_email_send_rate_limit') throw new HttpError(429, 'Muitos e-mails de confirmação. Aguarde antes de tentar novamente.')
        if (error.code === 'signup_disabled' || error.code === 'email_provider_disabled') {
          throw new HttpError(503, 'O cadastro por e-mail está desativado nas configurações do Supabase.', error.code)
        }
        throw error
      }
      const registered = await store.findAccount(email)
      setSessionCookie(req, res, token, SESSION_DURATION_MS / 1000, secureCookies, CUSTOMER_SESSION_COOKIE)
      res.setHeader('Set-Cookie', [
        res.getHeader('Set-Cookie'),
        `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureCookies ? '; Secure' : ''}`,
      ])
      return json(res, 201, {
        user: safeUser(registered),
        expiresAt,
      })
    }

    if (method === 'POST' && pathname === '/api/customers/resend-confirmation') {
      assert(typeof store.resendCustomerConfirmation === 'function', 404, 'Rota não encontrada.')
      const body = await readJson(req)
      const email = cleanText(body.email, 'um e-mail válido', { required: true, max: 254 }).toLowerCase()
      assert(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 400, 'Informe um e-mail válido.')
      try {
        await store.resendCustomerConfirmation(
          email,
          req.headers.origin ? new URL(req.headers.origin).origin : undefined,
        )
      } catch (error) {
        if (error.code === 'over_email_send_rate_limit') {
          throw new HttpError(429, 'Muitos e-mails de confirmação. Aguarde antes de tentar novamente.')
        }
        throw error
      }
      return json(res, 200, { message: 'Se este e-mail precisar de confirmação, enviaremos um novo link.' })
    }

    if (method === 'GET' && pathname === '/api/products') {
      return json(res, 200, { products: (await store.listProducts()).map(publicProduct) })
    }

    if (method === 'POST' && pathname === '/api/orders') {
      const customer = await getSessionUser(req)
      requireRole(customer, 'customer')
      const body = await validateOrder(await readJson(req), customer.full_name, store)
      const orderId = randomUUID()
      const code = createOrderCode()
      const createdAt = new Date().toISOString()
      const order = {
        id: orderId,
        code,
        customer_id: customer.id,
        customer_name: body.customerName,
        customer_phone: body.customerPhone,
        fulfillment: body.fulfillment,
        street: body.address.street,
        street_number: body.address.number,
        neighborhood: body.address.neighborhood,
        complement: body.address.complement,
        reference: body.address.reference,
        payment_method: body.paymentMethod,
        total_cents: body.totalCents,
        created_at: createdAt,
      }
      const items = body.items.map((item) => ({
        product_id: item.id,
        product_name: item.name,
        unit_price_cents: item.unitPriceCents,
        quantity: item.quantity,
      }))
      await store.createOrder(order, items)
      return json(res, 201, { order: await store.getOrder(orderId) })
    }

    if (method === 'POST' && pathname === '/api/session') {
      const body = await readJson(req)
      const username = cleanText(body.username, 'o identificador', { required: true, max: 254 })
      const password = passwordValue(body.password)
      const ip = req.socket.remoteAddress || 'unknown'
      const identities = [
        { hash: loginIdentity('user', username, ip, sessionSecret), limit: LOGIN_MAX_FAILURES },
        { hash: loginIdentity('network', '', ip, sessionSecret), limit: NETWORK_MAX_FAILURES },
      ]
      const now = Date.now()
      const attemptsByHash = await store.getLoginAttempts(identities.map((identity) => identity.hash))
      const previousAttempts = identities.map((identity) => ({
        ...identity,
        attempts: attemptsByHash.get(identity.hash),
      }))
      if (previousAttempts.some(({ attempts, limit }) => attempts && now - attempts.window_started_at < LOGIN_WINDOW_MS && attempts.failures >= limit)) {
        throw new HttpError(429, 'Muitas tentativas. Aguarde 15 minutos e tente novamente.')
      }
      const staff = await store.findStaffByUsername(username)
      let account = null
      if (staff) {
        if (await verifyPassword(password, staff.password_hash || dummyPasswordHash)) {
          account = { ...staff, full_name: null, email: null }
        }
      } else if (store.authenticateCustomer) {
        try {
          account = await store.authenticateCustomer(username, password)
        } catch (error) {
          if (error.code === 'email_not_confirmed') {
            throw new HttpError(403, 'Confirme seu e-mail antes de entrar. Você pode solicitar outro link abaixo.', error.code)
          }
          if (error.code === 'over_request_rate_limit' || error.status === 429) {
            throw new HttpError(429, 'Muitas tentativas. Aguarde e tente novamente.')
          }
          throw error
        }
      } else {
        const localAccount = await store.findAccount(username)
        if (await verifyPassword(password, localAccount?.password_hash || dummyPasswordHash)) {
          account = localAccount
        }
      }
      if (!account) {
        const failures = previousAttempts.map(({ hash, attempts }) => {
          const inWindow = attempts && now - attempts.window_started_at < LOGIN_WINDOW_MS
          return {
            identity_hash: hash,
            failures: inWindow ? attempts.failures + 1 : 1,
            window_started_at: inWindow ? attempts.window_started_at : now,
          }
        })
        await store.recordLoginAttempts(failures)
        throw new HttpError(401, 'Identificador ou senha inválidos.')
      }
      await store.clearLoginAttempts(identities.map((identity) => identity.hash))
      const token = randomBytes(32).toString('base64url')
      const expiresAt = new Date(Date.now() + SESSION_DURATION_MS).toISOString()
      const customer = account.role === 'customer'
      await store.createSession({
        token_hash: hashToken(token),
        user_id: account.id,
        customer_id: account.id,
        expires_at: expiresAt,
      }, customer)
      setSessionCookie(req, res, token, SESSION_DURATION_MS / 1000, secureCookies, customer ? CUSTOMER_SESSION_COOKIE : SESSION_COOKIE)
      const previousSessionCookie = customer ? SESSION_COOKIE : CUSTOMER_SESSION_COOKIE
      res.setHeader('Set-Cookie', [
        res.getHeader('Set-Cookie'),
        `${previousSessionCookie}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureCookies ? '; Secure' : ''}`,
      ])
      return json(res, 200, { user: safeUser(account), expiresAt })
    }

    if (method === 'GET' && pathname === '/api/session') {
      const user = await getSessionUser(req)
      return json(res, 200, { user: user ? safeUser(user) : null })
    }

    if (method === 'DELETE' && pathname === '/api/session') {
      const token = parseCookie(req, SESSION_COOKIE)
      if (token) await store.deleteSession(hashToken(token))
      const customerToken = parseCookie(req, CUSTOMER_SESSION_COOKIE)
      if (customerToken) await store.deleteSession(hashToken(customerToken), true)
      setSessionCookie(req, res, '', 0, secureCookies)
      res.setHeader('Set-Cookie', [
        res.getHeader('Set-Cookie'),
        `${CUSTOMER_SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureCookies ? '; Secure' : ''}`,
      ])
      return json(res, 200, { ok: true })
    }

    const user = await getSessionUser(req)

    if (method === 'GET' && pathname === '/api/customer/orders') {
      requireRole(user, 'customer')
      return json(res, 200, {
        orders: await store.listOrders({ customerId: user.id }),
      })
    }

    if (method === 'GET' && pathname === '/api/admin/products') {
      requireRole(user, 'admin')
      return json(res, 200, { products: (await store.listProducts()).map(publicProduct) })
    }

    if (method === 'POST' && pathname === '/api/admin/products') {
      requireRole(user, 'admin')
      const product = validateNewProduct(await readJson(req))
      const created = await store.createProduct(product)
      return json(res, 201, { product: publicProduct(created) })
    }

    const adminProductMatch = pathname.match(/^\/api\/admin\/products\/([A-Za-z0-9-]+)$/)
    if (adminProductMatch && method === 'DELETE') {
      requireRole(user, 'admin')
      const removed = await store.deactivateProduct(adminProductMatch[1])
      assert(removed, 404, 'Produto não encontrado ou já removido.')
      return json(res, 200, { ok: true })
    }

    if (method === 'GET' && pathname === '/api/admin/orders') {
      requireRole(user, 'admin')
      return json(res, 200, { orders: await store.listOrders() })
    }

    if (method === 'GET' && pathname === '/api/admin/couriers') {
      requireRole(user, 'admin')
      const couriers = await store.listCouriers()
      return json(res, 200, { couriers })
    }

    if (method === 'POST' && pathname === '/api/admin/couriers') {
      requireRole(user, 'admin')
      const body = await readJson(req)
      const username = cleanText(body.username, 'o identificador do entregador', { required: true, max: 120 }).toLowerCase()
      const password = passwordValue(body.password)
      assert(password.length >= 12, 400, 'A senha do entregador deve ter ao menos 12 caracteres.')
      const id = randomUUID()
      const passwordHash = await hashPassword(password)
      try {
        await store.createUser({
          id,
          username,
          password_hash: passwordHash,
          role: 'courier',
          created_at: new Date().toISOString(),
        })
      } catch (error) {
        if (isUniqueConstraint(error)) throw new HttpError(409, 'Este identificador já está cadastrado.')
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
      const account = await store.findUser(user.id)
      assert(await verifyPassword(currentPassword, account.password_hash), 401, 'A senha atual está incorreta.')
      const passwordHash = await hashPassword(newPassword)
      const currentTokenHash = hashToken(parseCookie(req, SESSION_COOKIE))
      await store.rotateAdminPassword(user.id, passwordHash, currentTokenHash)
      return json(res, 200, { ok: true })
    }

    const reportMatch = pathname === '/api/admin/reports' && method === 'GET'
    if (reportMatch) {
      requireRole(user, 'admin')
      const period = url.searchParams.get('period') || 'day'
      const date = url.searchParams.get('date') || new Date().toLocaleDateString('sv-SE')
      return json(res, 200, await createReport(store, period, date))
    }

    const adminOrderMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/(payment|status|courier)$/)
    if (adminOrderMatch && method === 'PATCH') {
      requireRole(user, 'admin')
      const [, orderId, action] = adminOrderMatch
      const body = await readJson(req)
      const order = await store.findOrderRecord(orderId)
      assert(order, 404, 'Pedido não encontrado.')
      const now = new Date().toISOString()
      if (action === 'payment') {
        assert(order.status !== 'cancelled', 409, 'Pedidos cancelados não podem receber confirmação de pagamento.')
        assert(order.payment_status === 'pending', 409, 'Este pedido não está pendente de pagamento.')
        await persistOrderChange(() => store.markPaid(orderId, user.id, now))
      } else if (action === 'status') {
        assert(statusTransitions[order.status]?.has(body.status), 409, 'Esta mudança de andamento não é permitida.')
        if (body.status === 'out_for_delivery') {
          assert(order.fulfillment === 'delivery' && order.assigned_courier_id, 409, 'Atribua um entregador antes de iniciar a rota.')
        }
        await persistOrderChange(() => store.changeStatus(orderId, body.status, user.id, now))
      } else {
        if (body.assignedCourierId) {
          const courier = await store.findCourier(body.assignedCourierId)
          assert(courier, 400, 'Entregador inválido.')
          assert(order.fulfillment === 'delivery', 409, 'Pedidos para retirada não podem ser atribuídos a entregadores.')
          assert(!['completed', 'cancelled'].includes(order.status), 409, 'Este pedido não está mais ativo.')
        }
        await store.assignCourier(orderId, body.assignedCourierId || null)
      }
      return json(res, 200, { order: await store.getOrder(orderId) })
    }

    if (method === 'GET' && pathname === '/api/courier/orders') {
      requireRole(user, 'courier')
      return json(res, 200, {
        orders: await store.listOrders({ courierId: user.id, activeOnly: true }),
      })
    }

    const courierOrderMatch = pathname.match(/^\/api\/courier\/orders\/([^/]+)\/(status|payment)$/)
    if (courierOrderMatch && method === 'PATCH') {
      requireRole(user, 'courier')
      const [, orderId, action] = courierOrderMatch
      const order = await store.findOrderRecord(orderId, user.id)
      assert(order, 404, 'Entrega não encontrada.')
      assert(!['completed', 'cancelled'].includes(order.status), 409, 'Esta entrega já foi encerrada.')
      const body = await readJson(req)
      const now = new Date().toISOString()
      if (action === 'status') {
        const allowed = order.status === 'ready' ? 'out_for_delivery' : order.status === 'out_for_delivery' ? 'completed' : ''
        assert(body.status === allowed, 409, 'Esta mudança de andamento não é permitida para o entregador.')
        await persistOrderChange(() => store.changeStatus(orderId, body.status, user.id, now))
      } else {
        assert(order.status === 'out_for_delivery', 409, 'Confirme o recebimento somente durante a entrega.')
        assert(order.payment_status === 'pending', 409, 'Este pedido não está pendente de pagamento.')
        await persistOrderChange(() => store.markPaid(orderId, user.id, now))
      }
      return json(res, 200, { order: await store.getOrder(orderId) })
    }

    throw new HttpError(404, 'Rota não encontrada.')
  }
}

async function seedAccount(store, { username, password, role }) {
  if (!username && !password) return
  assert(username && password, 500, `Configure o identificador e a senha da conta ${role} no ambiente do servidor.`)
  assert(password.length >= 8, 500, `A senha da conta ${role} deve ter ao menos 8 caracteres.`)
  username = username.toLowerCase()
  const existing = await store.findStaffByUsername(username)
  if (existing) {
    assert(existing.role === role, 500, 'Os identificadores iniciais de administrador e entregador devem ser diferentes.')
    return
  }
  await store.createUser({
    id: randomUUID(),
    username,
    password_hash: await hashPassword(password),
    role,
    created_at: new Date().toISOString(),
  })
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
  let store = options.store
  if (!store && options.dbPath) {
    store = createSqliteStore(openDatabase(options.dbPath))
  } else if (!store) {
    const supabaseUrl = env.SUPABASE_URL
    const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY
    assert(supabaseUrl, 500, 'Configure SUPABASE_URL no ambiente do servidor.')
    assert(supabaseKey, 500, 'Configure SUPABASE_SERVICE_ROLE_KEY no ambiente do servidor.')
    const createAuthClient = () => createClient(supabaseUrl, supabaseKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    })
    const client = createAuthClient()
    store = createSupabaseStore(client, createAuthClient)
  }
  try {
    await store.cleanupExpiredSessions(new Date().toISOString())
    if (store.seedProducts) await store.seedProducts(initialProducts)
    await seedAccount(store, {
      username: env.ADMIN_LOGIN,
      password: env.ADMIN_PASSWORD,
      role: 'admin',
    })
    await seedAccount(store, {
      username: env.COURIER_LOGIN,
      password: env.COURIER_PASSWORD,
      role: 'courier',
    })
  } catch (error) {
    await store.close()
    throw error
  }
  const sessionSecret = env.SESSION_SECRET
  const api = createApi({
    store,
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
      if (!res.headersSent) json(res, status, {
        error: error instanceof HttpError ? error.message : 'Erro interno do servidor.',
        ...(error instanceof HttpError && error.code ? { code: error.code } : {}),
      })
      else res.end()
    }
  })
  return {
    store,
    server,
    async close() {
      await new Promise((resolveClose, reject) => {
        server.close((error) => error ? reject(error) : resolveClose())
      })
      if (vite) await vite.close()
      await store.close()
    },
  }
}
