import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function openDatabase(filename = 'data/kidogao.sqlite') {
  const path = resolve(filename)
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'courier')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL COLLATE NOCASE UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS customer_email_not_staff_username
    BEFORE INSERT ON customers
    WHEN EXISTS (SELECT 1 FROM users WHERE username = NEW.email COLLATE NOCASE)
    BEGIN
      SELECT RAISE(ABORT, 'account identifier already exists');
    END;
    CREATE TRIGGER IF NOT EXISTS staff_username_not_customer_email
    BEFORE INSERT ON users
    WHEN EXISTS (SELECT 1 FROM customers WHERE email = NEW.username COLLATE NOCASE)
    BEGIN
      SELECT RAISE(ABORT, 'account identifier already exists');
    END;

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS customer_sessions (
      token_hash TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS customer_sessions_expiration ON customer_sessions(expires_at);

    CREATE TABLE IF NOT EXISTS login_attempts (
      identity_hash TEXT PRIMARY KEY,
      failures INTEGER NOT NULL,
      window_started_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL CHECK (category IN ('pizzas', 'lanches', 'bebidas')),
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS products_category_active ON products(category, active, created_at);

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      fulfillment TEXT NOT NULL CHECK (fulfillment IN ('pickup', 'delivery')),
      street TEXT,
      street_number TEXT,
      neighborhood TEXT,
      complement TEXT,
      reference TEXT,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'pix', 'credit', 'debit')),
      payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'preparing', 'ready', 'out_for_delivery', 'completed', 'cancelled')),
      total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
      assigned_courier_id TEXT REFERENCES users(id),
      courier_payment_authorized INTEGER NOT NULL DEFAULT 0 CHECK (courier_payment_authorized IN (0, 1)),
      customer_id TEXT REFERENCES customers(id),
      created_at TEXT NOT NULL,
      paid_at TEXT,
      paid_by TEXT REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS orders_created_at ON orders(created_at);
    CREATE INDEX IF NOT EXISTS orders_payment_status ON orders(payment_status);
    CREATE INDEX IF NOT EXISTS orders_status ON orders(status);
    CREATE INDEX IF NOT EXISTS orders_courier ON orders(assigned_courier_id);

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      unit_price_cents INTEGER NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0)
    );
    CREATE INDEX IF NOT EXISTS order_items_order ON order_items(order_id);

    CREATE TABLE IF NOT EXISTS payment_events (
      id INTEGER PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id),
      from_status TEXT NOT NULL,
      to_status TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      changed_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS payment_events_order ON payment_events(order_id, created_at);

    CREATE TABLE IF NOT EXISTS order_events (
      id INTEGER PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id),
      from_status TEXT NOT NULL,
      to_status TEXT NOT NULL,
      changed_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS order_events_order ON order_events(order_id, created_at);
  `)
  const orderColumns = db.prepare('PRAGMA table_info(orders)').all()
  if (!orderColumns.some((column) => column.name === 'customer_id')) {
    db.exec('ALTER TABLE orders ADD COLUMN customer_id TEXT REFERENCES customers(id)')
  }
  db.exec('CREATE INDEX IF NOT EXISTS orders_customer ON orders(customer_id, created_at)')
  return db
}
