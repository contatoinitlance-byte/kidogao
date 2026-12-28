function unwrap(result) {
  if (result.error) {
    const error = new Error(result.error.message)
    error.code = result.error.code
    error.errcode = result.error.errcode
    throw error
  }
  return result.data
}

async function fetchAll(buildQuery) {
  const rows = []
  for (let offset = 0; ; offset += 1000) {
    const page = unwrap(await buildQuery().range(offset, offset + 999)) || []
    rows.push(...page)
    if (page.length < 1000) return rows
  }
}

async function fetchChildren(client, table, columns, orderIds) {
  const rows = []
  for (let offset = 0; offset < orderIds.length; offset += 100) {
    const ids = orderIds.slice(offset, offset + 100)
    rows.push(...await fetchAll(() => client.from(table).select(columns).in('order_id', ids).order('id')))
  }
  return rows
}

function mapOrder(row, users, items, events, paymentEvents) {
  const orderItems = items.filter((item) => item.order_id === row.id)
  return {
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
    paymentMethodLabel: { cash: 'Dinheiro', pix: 'Pix', credit: 'Cartão de crédito', debit: 'Cartão de débito' }[row.payment_method],
    paymentStatus: row.payment_status,
    status: row.status,
    statusLabel: {
      pending: 'Pendente',
      preparing: 'Em preparação',
      ready: 'Pronto',
      out_for_delivery: 'Saiu para entrega',
      completed: 'Concluído',
      cancelled: 'Cancelado',
    }[row.status],
    totalCents: Number(row.total_cents),
    assignedCourierId: row.assigned_courier_id,
    courierUsername: users.get(row.assigned_courier_id)?.username || null,
    courierPaymentAuthorized: Boolean(row.courier_payment_authorized),
    createdAt: row.created_at,
    paidAt: row.paid_at,
    paidBy: users.get(row.paid_by)?.username || null,
    items: orderItems.map((item) => ({
      id: item.product_id,
      name: item.product_name,
      unitPriceCents: Number(item.unit_price_cents),
      quantity: item.quantity,
    })),
    history: events.filter((event) => event.order_id === row.id).map((event) => ({
      from_status: event.from_status,
      to_status: event.to_status,
      changed_by: users.get(event.changed_by)?.username || null,
      created_at: event.created_at,
    })),
    paymentHistory: paymentEvents.filter((event) => event.order_id === row.id).map((event) => ({
      from_status: event.from_status,
      to_status: event.to_status,
      payment_method: event.payment_method,
      changed_by: users.get(event.changed_by)?.username || null,
      created_at: event.created_at,
    })),
  }
}

async function mapSupabaseOrders(client, rows, includeDetails) {
  if (!rows.length) return []
  const ids = rows.map((row) => row.id)
  const related = includeDetails
    ? await Promise.all([
      fetchChildren(client, 'order_items', 'id,order_id,product_id,product_name,unit_price_cents,quantity', ids),
      fetchChildren(client, 'order_events', 'id,order_id,from_status,to_status,changed_by,created_at', ids),
      fetchChildren(client, 'payment_events', 'id,order_id,from_status,to_status,payment_method,changed_by,created_at', ids),
    ])
    : [[], [], []]
  const [items, events, paymentEvents] = related
  const userIds = [...new Set([
    ...rows.flatMap((row) => [row.assigned_courier_id, row.paid_by]),
    ...events.map((event) => event.changed_by),
    ...paymentEvents.map((event) => event.changed_by),
  ].filter(Boolean))]
  const users = new Map()
  for (let offset = 0; offset < userIds.length; offset += 100) {
    const page = unwrap(await client.from('users').select('id,username').in('id', userIds.slice(offset, offset + 100)))
    for (const user of page || []) users.set(user.id, user)
  }
  return rows.map((row) => mapOrder(row, users, items, events, paymentEvents))
}

function sqliteMapOrders(db, filters, includeDetails) {
  const clauses = []
  const params = []
  if (filters.id) { clauses.push('o.id = ?'); params.push(filters.id) }
  if (filters.customerId) { clauses.push('o.customer_id = ?'); params.push(filters.customerId) }
  if (filters.courierId) { clauses.push('o.assigned_courier_id = ?'); params.push(filters.courierId) }
  if (filters.excludeCancelled) clauses.push("o.status <> 'cancelled'")
  if (filters.from) { clauses.push('o.created_at >= ?'); params.push(filters.from) }
  if (filters.to) { clauses.push('o.created_at < ?'); params.push(filters.to) }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = db.prepare(`
    SELECT o.*, courier.username AS courier_username, payer.username AS paid_by_username
    FROM orders o
    LEFT JOIN users courier ON courier.id = o.assigned_courier_id
    LEFT JOIN users payer ON payer.id = o.paid_by
    ${where}
    ORDER BY o.created_at DESC
  `).all(...params)
  if (!includeDetails) return rows.map((row) => sqliteMapOrder(row, new Map(), [], [], []))
  const itemQuery = db.prepare('SELECT id, order_id, product_id, product_name, unit_price_cents, quantity FROM order_items WHERE order_id = ? ORDER BY id')
  const eventQuery = db.prepare(`
    SELECT e.id, e.order_id, e.from_status, e.to_status, e.changed_by, u.username, e.created_at
    FROM order_events e LEFT JOIN users u ON u.id = e.changed_by
    WHERE e.order_id = ? ORDER BY e.id
  `)
  const paymentQuery = db.prepare(`
    SELECT e.id, e.order_id, e.from_status, e.to_status, e.payment_method, e.changed_by, u.username, e.created_at
    FROM payment_events e LEFT JOIN users u ON u.id = e.changed_by
    WHERE e.order_id = ? ORDER BY e.id
  `)
  return rows.map((row) => {
    const users = new Map()
    if (row.assigned_courier_id) users.set(row.assigned_courier_id, { username: row.courier_username })
    if (row.paid_by) users.set(row.paid_by, { username: row.paid_by_username })
    const events = eventQuery.all(row.id).map((event) => ({ ...event, changed_by: event.username }))
    const paymentEvents = paymentQuery.all(row.id).map((event) => ({ ...event, changed_by: event.username }))
    for (const event of [...events, ...paymentEvents]) {
      if (event.changed_by) users.set(event.changed_by, { username: event.changed_by })
      if (event.username && event.changed_by !== event.username) users.set(event.changed_by, { username: event.username })
    }
    return sqliteMapOrder(row, users, itemQuery.all(row.id), events, paymentEvents)
  })
}

function sqliteMapOrder(row, users, items, events, paymentEvents) {
  const mapped = mapOrder(row, users, items, events, paymentEvents)
  if (row.courier_username) mapped.courierUsername = row.courier_username
  if (row.paid_by_username) mapped.paidBy = row.paid_by_username
  return mapped
}

export function createSupabaseStore(client, createAuthClient = () => client) {
  return {
    usesSupabaseAuth: true,
    async close() {},
    async cleanupExpiredSessions(now) {
      unwrap(await client.from('sessions').delete().lte('expires_at', now))
      unwrap(await client.from('customer_sessions').delete().lte('expires_at', now))
    },
    async findSession(staffTokenHash, customerTokenHash, now) {
      if (staffTokenHash) {
        const session = unwrap(await client.from('sessions').select('user_id').eq('token_hash', staffTokenHash).gt('expires_at', now).maybeSingle())
        if (session) {
          const user = unwrap(await client.from('users').select('id,username,role').eq('id', session.user_id).maybeSingle())
          if (user) return user
        }
      }
      if (!customerTokenHash) return null
      const session = unwrap(await client.from('customer_sessions').select('customer_id').eq('token_hash', customerTokenHash).gt('expires_at', now).maybeSingle())
      if (!session) return null
      const customer = unwrap(await client.from('customers').select('id,full_name,email').eq('id', session.customer_id).maybeSingle())
      return customer ? { id: customer.id, username: customer.email, role: 'customer', full_name: customer.full_name, email: customer.email } : null
    },
    async findStaffByUsername(username) {
      return unwrap(await client.from('users').select('id,username,role,password_hash').eq('username', username.toLowerCase()).maybeSingle())
    },
    async authenticateCustomer(email, password) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null
      const { data, error } = await createAuthClient().auth.signInWithPassword({
        email: email.toLowerCase(),
        password,
      })
      if (error) {
        if (error.code === 'email_not_confirmed') throw error
        if (error.code === 'invalid_credentials') return null
        throw error
      }
      if (!data.user?.email_confirmed_at) {
        const error = new Error('Email address is not confirmed.')
        error.code = 'email_not_confirmed'
        throw error
      }
      const customer = unwrap(await client.from('customers').select('id,email,full_name').eq('id', data.user.id).maybeSingle())
      if (!customer) throw new Error('Confirmed Supabase account is missing its customer profile.')
      return {
        id: customer.id,
        username: customer.email,
        role: 'customer',
        full_name: customer.full_name,
        email: customer.email,
      }
    },
    async resendCustomerConfirmation(email, emailRedirectTo) {
      const { error } = await createAuthClient().auth.resend({
        type: 'signup',
        email: email.toLowerCase(),
        options: emailRedirectTo ? { emailRedirectTo } : undefined,
      })
      if (error) throw error
    },
    async getLoginAttempts(hashes) {
      const rows = unwrap(await client.from('login_attempts').select('identity_hash,failures,window_started_at').in('identity_hash', hashes))
      return new Map((rows || []).map((row) => [row.identity_hash, row]))
    },
    async recordLoginAttempts(rows) {
      unwrap(await client.from('login_attempts').upsert(rows, { onConflict: 'identity_hash' }))
    },
    async clearLoginAttempts(hashes) {
      unwrap(await client.from('login_attempts').delete().in('identity_hash', hashes))
    },
    async seedProducts(products) {
      if (!products.length) return
      unwrap(await client.from('products').upsert(products, { onConflict: 'id', ignoreDuplicates: true }))
    },
    async listProducts() {
      return unwrap(await client.from('products')
        .select('id,category,name,description,price_cents,active,created_at')
        .eq('active', true)
        .order('category')
        .order('created_at')) || []
    },
    async createProduct(product) {
      return unwrap(await client.from('products')
        .insert(product)
        .select('id,category,name,description,price_cents,active,created_at')
        .single())
    },
    async deactivateProduct(id) {
      return unwrap(await client.from('products')
        .update({ active: false })
        .eq('id', id)
        .eq('active', true)
        .select('id')
        .maybeSingle())
    },
    async registerCustomer(customer, session, { password, emailRedirectTo } = {}) {
      const authClient = createAuthClient()
      const { data, error } = await authClient.auth.signUp({
        email: customer.email,
        password,
        options: {
          data: { full_name: customer.full_name },
          ...(emailRedirectTo ? { emailRedirectTo } : {}),
        },
      })
      if (error) {
        if (['email_exists', 'user_already_exists', 'identity_already_exists'].includes(error.code)) {
          const duplicate = new Error('Account already exists.')
          duplicate.code = '23505'
          throw duplicate
        }
        throw error
      }
      const authUser = data.user
      if (!authUser) throw new Error('Supabase Auth did not return the registered user.')
      if (authUser.identities?.length === 0) {
        const duplicate = new Error('Account already exists.')
        duplicate.code = '23505'
        throw duplicate
      }
      if (data.session) {
        const { error: deleteError } = await authClient.auth.admin.deleteUser(authUser.id)
        if (deleteError) throw deleteError
        const confirmationDisabled = new Error('Email confirmation must be enabled in Supabase Auth.')
        confirmationDisabled.code = 'email_confirmation_disabled'
        throw confirmationDisabled
      }

      try {
        return {
          ...unwrap(await client.from('customers').insert({
            id: authUser.id,
            full_name: customer.full_name,
            email: customer.email,
            created_at: customer.created_at,
          }).select('id,full_name,email').single()),
          confirmationRequired: true,
        }
      } catch (insertError) {
        const { error: deleteError } = await authClient.auth.admin.deleteUser(authUser.id)
        if (deleteError) throw deleteError
        throw insertError
      }
    },
    async createUser(user) {
      return unwrap(await client.from('users').insert(user).select('id,username,role').single())
    },
    async createSession(session, customer = false) {
      const row = {
        token_hash: session.token_hash,
        expires_at: session.expires_at,
        ...(customer ? { customer_id: session.customer_id } : { user_id: session.user_id }),
      }
      unwrap(await client.from(customer ? 'customer_sessions' : 'sessions').insert(row))
    },
    async deleteSession(tokenHash, customer = false) {
      unwrap(await client.from(customer ? 'customer_sessions' : 'sessions').delete().eq('token_hash', tokenHash))
    },
    async createOrder(order, items) {
      return unwrap(await client.rpc('create_order_atomic', { p_order: order, p_items: items }))
    },
    async findOrderRecord(orderId, courierId = null) {
      let query = client.from('orders').select('*').eq('id', orderId)
      if (courierId) query = query.eq('assigned_courier_id', courierId)
      return unwrap(await query.maybeSingle())
    },
    async listOrders(filters = {}, includeDetails = true) {
      const rows = await fetchAll(() => {
        let query = client.from('orders').select('*').order('created_at', { ascending: false })
        if (filters.id) query = query.eq('id', filters.id)
        if (filters.customerId) query = query.eq('customer_id', filters.customerId)
        if (filters.courierId) query = query.eq('assigned_courier_id', filters.courierId)
        if (filters.excludeCancelled) query = query.neq('status', 'cancelled')
        if (filters.from) query = query.gte('created_at', filters.from)
        if (filters.to) query = query.lt('created_at', filters.to)
        return query
      })
      const activeRows = filters.activeOnly
        ? rows.filter((row) => !['completed', 'cancelled'].includes(row.status))
        : rows
      return mapSupabaseOrders(client, activeRows, includeDetails)
    },
    async listCouriers() {
      const couriers = unwrap(await client.from('users').select('id,username,created_at').eq('role', 'courier').order('created_at'))
      const orders = await this.listOrders({ activeOnly: true }, false)
      const activeCounts = new Map()
      for (const order of orders) {
        if (order.assignedCourierId) activeCounts.set(order.assignedCourierId, (activeCounts.get(order.assignedCourierId) || 0) + 1)
      }
      return (couriers || []).map((courier) => ({ ...courier, active_orders: activeCounts.get(courier.id) || 0 }))
    },
    async findCourier(id) {
      return unwrap(await client.from('users').select('id').eq('id', id).eq('role', 'courier').maybeSingle())
    },
    async findUser(id) {
      return unwrap(await client.from('users').select('id,username,role,password_hash').eq('id', id).maybeSingle())
    },
    async rotateAdminPassword(id, passwordHash, keepTokenHash) {
      unwrap(await client.rpc('rotate_admin_password_atomic', {
        p_admin_id: id,
        p_password_hash: passwordHash,
        p_keep_token_hash: keepTokenHash,
      }))
    },
    async markPaid(orderId, actorId, paidAt) {
      unwrap(await client.rpc('update_order_payment_atomic', {
        p_order_id: orderId,
        p_actor_id: actorId,
        p_paid_at: paidAt,
      }))
    },
    async changeStatus(orderId, status, actorId, changedAt) {
      unwrap(await client.rpc('update_order_status_atomic', {
        p_order_id: orderId,
        p_status: status,
        p_actor_id: actorId,
        p_changed_at: changedAt,
      }))
    },
    async assignCourier(orderId, courierId) {
      unwrap(await client.from('orders').update({
        assigned_courier_id: courierId,
        courier_payment_authorized: false,
      }).eq('id', orderId))
    },
    async getOrder(orderId) {
      return (await this.listOrders({ id: orderId }))[0] || null
    },
  }
}

export function createSqliteStore(db) {
  return {
    usesSupabaseAuth: false,
    async close() { db.close() },
    async cleanupExpiredSessions(now) {
      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now)
      db.prepare('DELETE FROM customer_sessions WHERE expires_at <= ?').run(now)
    },
    async findSession(staffTokenHash, customerTokenHash, now) {
      if (staffTokenHash) {
        const user = db.prepare(`
          SELECT s.user_id AS id, u.username, u.role
          FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.expires_at > ?
        `).get(staffTokenHash, now)
        if (user) return user
      }
      if (!customerTokenHash) return null
      const customer = db.prepare(`
        SELECT c.id, c.email AS username, c.full_name, c.email, 'customer' AS role
        FROM customer_sessions s JOIN customers c ON c.id = s.customer_id
        WHERE s.token_hash = ? AND s.expires_at > ?
      `).get(customerTokenHash, now)
      return customer || null
    },
    async findStaffByUsername(username) {
      return db.prepare('SELECT id,username,role,password_hash FROM users WHERE username = ? COLLATE NOCASE').get(username) || null
    },
    async findAccount(username) {
      const staff = await this.findStaffByUsername(username)
      if (staff) return { ...staff, full_name: null, email: null }
      const customer = db.prepare('SELECT id,email,full_name,password_hash FROM customers WHERE email = ? COLLATE NOCASE').get(username)
      return customer ? {
        id: customer.id, username: customer.email, role: 'customer',
        full_name: customer.full_name, email: customer.email, password_hash: customer.password_hash,
      } : null
    },
    async getLoginAttempts(hashes) {
      const get = db.prepare('SELECT identity_hash,failures,window_started_at FROM login_attempts WHERE identity_hash = ?')
      return new Map(hashes.map((hash) => [hash, get.get(hash)]).filter(([, row]) => row))
    },
    async recordLoginAttempts(rows) {
      const save = db.prepare(`
        INSERT INTO login_attempts (identity_hash,failures,window_started_at) VALUES (?,?,?)
        ON CONFLICT(identity_hash) DO UPDATE SET failures=excluded.failures, window_started_at=excluded.window_started_at
      `)
      for (const row of rows) save.run(row.identity_hash, row.failures, row.window_started_at)
    },
    async clearLoginAttempts(hashes) {
      const remove = db.prepare('DELETE FROM login_attempts WHERE identity_hash = ?')
      for (const hash of hashes) remove.run(hash)
    },
    async seedProducts(products) {
      const insert = db.prepare(`
        INSERT OR IGNORE INTO products (id,category,name,description,price_cents,active,created_at)
        VALUES (?,?,?,?,?,?,?)
      `)
      for (const product of products) {
        insert.run(
          product.id,
          product.category,
          product.name,
          product.description,
          product.price_cents,
          Number(product.active),
          product.created_at,
        )
      }
    },
    async listProducts() {
      return db.prepare(`
        SELECT id,category,name,description,price_cents,active,created_at
        FROM products WHERE active=1 ORDER BY category,created_at
      `).all()
    },
    async createProduct(product) {
      db.prepare(`
        INSERT INTO products (id,category,name,description,price_cents,active,created_at)
        VALUES (?,?,?,?,?,?,?)
      `).run(
        product.id,
        product.category,
        product.name,
        product.description,
        product.price_cents,
        Number(product.active),
        product.created_at,
      )
      return db.prepare(`
        SELECT id,category,name,description,price_cents,active,created_at
        FROM products WHERE id=?
      `).get(product.id)
    },
    async deactivateProduct(id) {
      return db.prepare('UPDATE products SET active=0 WHERE id=? AND active=1').run(id).changes > 0
    },
    async registerCustomer(customer, session) {
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare('INSERT INTO customers (id,full_name,email,password_hash,created_at) VALUES (?,?,?,?,?)')
          .run(customer.id, customer.full_name, customer.email, customer.password_hash, customer.created_at)
        db.prepare('INSERT INTO customer_sessions (token_hash,customer_id,expires_at) VALUES (?,?,?)')
          .run(session.token_hash, customer.id, session.expires_at)
        db.exec('COMMIT')
        return { id: customer.id, full_name: customer.full_name, email: customer.email }
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
    async createUser(user) {
      db.prepare('INSERT INTO users (id,username,password_hash,role,created_at) VALUES (?,?,?,?,?)')
        .run(user.id, user.username, user.password_hash, user.role, user.created_at)
      return { id: user.id, username: user.username, role: user.role }
    },
    async createSession(session, customer = false) {
      db.prepare(customer
        ? 'INSERT INTO customer_sessions (token_hash,customer_id,expires_at) VALUES (?,?,?)'
        : 'INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)')
        .run(session.token_hash, customer ? session.customer_id : session.user_id, session.expires_at)
    },
    async deleteSession(tokenHash, customer = false) {
      db.prepare(`DELETE FROM ${customer ? 'customer_sessions' : 'sessions'} WHERE token_hash = ?`).run(tokenHash)
    },
    async createOrder(order, items) {
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare(`
          INSERT INTO orders (
            id,code,customer_id,customer_name,customer_phone,fulfillment,street,street_number,
            neighborhood,complement,reference,payment_method,total_cents,created_at
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).run(
          order.id, order.code, order.customer_id, order.customer_name, order.customer_phone,
          order.fulfillment, order.street, order.street_number, order.neighborhood,
          order.complement, order.reference, order.payment_method, order.total_cents, order.created_at,
        )
        const insertItem = db.prepare('INSERT INTO order_items (order_id,product_id,product_name,unit_price_cents,quantity) VALUES (?,?,?,?,?)')
        for (const item of items) insertItem.run(order.id, item.product_id, item.product_name, item.unit_price_cents, item.quantity)
        db.prepare("INSERT INTO payment_events (order_id,from_status,to_status,payment_method,created_at) VALUES (?,'none','pending',?,?)")
          .run(order.id, order.payment_method, order.created_at)
        db.prepare("INSERT INTO order_events (order_id,from_status,to_status,created_at) VALUES (?,'none','pending',?)")
          .run(order.id, order.created_at)
        db.exec('COMMIT')
        return order.id
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    async findOrderRecord(orderId, courierId = null) {
      return (courierId
        ? db.prepare('SELECT * FROM orders WHERE id = ? AND assigned_courier_id = ?').get(orderId, courierId)
        : db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId)) || null
    },
    async listOrders(filters = {}, includeDetails = true) {
      let orders = sqliteMapOrders(db, filters, includeDetails)
      if (filters.activeOnly) orders = orders.filter((order) => !['completed', 'cancelled'].includes(order.status))
      return orders
    },
    async listCouriers() {
      return db.prepare(`
        SELECT u.id,u.username,u.created_at,
          SUM(CASE WHEN o.status NOT IN ('completed','cancelled') THEN 1 ELSE 0 END) AS active_orders
        FROM users u LEFT JOIN orders o ON o.assigned_courier_id=u.id
        WHERE u.role='courier' GROUP BY u.id ORDER BY u.created_at
      `).all()
    },
    async findCourier(id) {
      return db.prepare("SELECT id FROM users WHERE id = ? AND role = 'courier'").get(id) || null
    },
    async findUser(id) {
      return db.prepare('SELECT id,username,role,password_hash FROM users WHERE id = ?').get(id) || null
    },
    async rotateAdminPassword(id, passwordHash, keepTokenHash) {
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id)
        db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(id, keepTokenHash)
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
    async markPaid(orderId, actorId, paidAt) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const order = db.prepare('SELECT payment_status,payment_method FROM orders WHERE id = ?').get(orderId)
        db.prepare("UPDATE orders SET payment_status='paid',paid_at=?,paid_by=? WHERE id=?").run(paidAt, actorId, orderId)
        db.prepare("INSERT INTO payment_events (order_id,from_status,to_status,payment_method,changed_by,created_at) VALUES (?,'pending','paid',?,?,?)")
          .run(orderId, order.payment_method, actorId, paidAt)
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
    async changeStatus(orderId, status, actorId, changedAt) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const order = db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId)
        db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, orderId)
        db.prepare('INSERT INTO order_events (order_id,from_status,to_status,changed_by,created_at) VALUES (?,?,?,?,?)')
          .run(orderId, order.status, status, actorId, changedAt)
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
    async assignCourier(orderId, courierId) {
      db.prepare('UPDATE orders SET assigned_courier_id=?,courier_payment_authorized=0 WHERE id=?')
        .run(courierId, orderId)
    },
    async getOrder(orderId) {
      return (await this.listOrders({ id: orderId }))[0] || null
    },
  }
}
