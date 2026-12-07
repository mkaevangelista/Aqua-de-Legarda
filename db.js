const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const databasePath = process.env.AQUA_DB_PATH || path.join(__dirname, 'aqua.db');
const db = new DatabaseSync(databasePath);

db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    email TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(email) <= 254),
    password_hash TEXT NOT NULL,
    phone TEXT NOT NULL CHECK(length(phone) BETWEEN 1 AND 30),
    address TEXT NOT NULL CHECK(length(address) BETWEEN 1 AND 300),
    role TEXT NOT NULL DEFAULT 'customer' CHECK(role = 'customer'),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    price REAL NOT NULL CHECK(price >= 0),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    sort_order INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    customer_id INTEGER NOT NULL REFERENCES users(id),
    empty_containers INTEGER NOT NULL DEFAULT 0 CHECK(empty_containers BETWEEN 0 AND 100),
    fulfillment TEXT NOT NULL CHECK(fulfillment IN ('delivery', 'pickup')),
    address TEXT NOT NULL DEFAULT '',
    payment_method TEXT NOT NULL CHECK(payment_method IN ('COD', 'GCash')),
    payment_status TEXT NOT NULL DEFAULT 'pending' CHECK(payment_status IN ('pending', 'paid', 'failed')),
    status TEXT NOT NULL DEFAULT 'placed' CHECK(status IN ('placed', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'completed', 'cancelled')),
    total REAL NOT NULL CHECK(total >= 0),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS orders_customer_created ON orders(customer_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id),
    product_slug TEXT NOT NULL,
    product_name TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 100),
    unit_price REAL NOT NULL CHECK(unit_price >= 0)
  );
`);

const insertProduct = db.prepare(`
  INSERT OR IGNORE INTO products (slug, name, description, price, sort_order)
  VALUES (?, ?, ?, ?, ?)
`);
[
  ['slim', '5-Gallon Slim', 'Fits slim water dispensers', 35, 1],
  ['round', '5-Gallon Round', 'A familiar home essential', 35, 2],
  ['dispenser', 'Dispenser Bottle', 'Simple, everyday refill', 30, 3]
].forEach((product) => insertProduct.run(...product));

module.exports = db;
