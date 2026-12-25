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

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS login_attempts (
      identity_hash TEXT PRIMARY KEY,
      failures INTEGER NOT NULL,
      window_started_at INTEGER NOT NULL
    );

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
  return db
}
