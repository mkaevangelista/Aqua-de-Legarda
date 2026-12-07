const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const db = require('./db');
const {
  SESSION_TTL_SECONDS,
  createSessionToken,
  hashPassword,
  isInServiceArea,
  readSessionToken,
  verifyPassword
} = require('./lib/security');

const app = express();
const port = Number(process.env.PORT) || 3000;
const sessionSecret = process.env.SESSION_SECRET || (
  process.env.NODE_ENV === 'production' ? '' : crypto.randomBytes(32).toString('hex')
);
const sessionCookie = 'aqua_session';
const secureCookie = process.env.NODE_ENV === 'production';
const serviceAreas = ['Legarda', 'Sampaloc', 'University Belt', 'San Miguel', 'Quiapo'];

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

if (!sessionSecret) {
  throw new Error('SESSION_SECRET must be set to a strong random value in production.');
}
if (!process.env.SESSION_SECRET) {
  console.warn('SESSION_SECRET is unset; using a temporary key. Customer sessions will expire when the server restarts.');
}

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY'
  });
  next();
});
app.use(express.json({ limit: '16kb', strict: true }));

function sendError(res, error) {
  return res.status(error.status).json({
    error: {
      code: error.code,
      message: error.message
    }
  });
}

function readString(value, field, maxLength) {
  if (typeof value !== 'string') {
    throw new ApiError(400, 'INVALID_INPUT', `${field} is required.`);
  }
  const result = value.trim();
  if (!result || result.length > maxLength) {
    throw new ApiError(400, 'INVALID_INPUT', `${field} must be between 1 and ${maxLength} characters.`);
  }
  return result;
}

function readInteger(value, field, min, max) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new ApiError(400, 'INVALID_INPUT', `${field} must be a whole number between ${min} and ${max}.`);
  }
  return number;
}

function readCookie(req, name) {
  const cookies = req.headers.cookie || '';
  for (const cookie of cookies.split(';')) {
    const separator = cookie.indexOf('=');
    if (separator < 0 || cookie.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(cookie.slice(separator + 1).trim());
    } catch {
      return '';
    }
  }
  return '';
}

function setSessionCookie(res, userId) {
  const token = createSessionToken(userId, sessionSecret);
  const secure = secureCookie ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${sessionCookie}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL_SECONDS}${secure}`);
  res.setHeader('Cache-Control', 'no-store');
}

function clearSessionCookie(res) {
  const secure = secureCookie ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${sessionCookie}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
  res.setHeader('Cache-Control', 'no-store');
}

function rateLimit({ windowMs, max }) {
  const requests = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip;
    let record = requests.get(key);
    if (!record || record.expiresAt <= now) {
      record = { count: 0, expiresAt: now + windowMs };
      requests.set(key, record);
    }
    record.count += 1;
    if (requests.size > 10000) {
      for (const [ip, entry] of requests) {
        if (entry.expiresAt <= now) requests.delete(ip);
      }
    }
    if (record.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((record.expiresAt - now) / 1000)));
      return sendError(res, new ApiError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.'));
    }
    return next();
  };
}

async function requireAuth(req, res, next) {
  try {
    const claims = readSessionToken(readCookie(req, sessionCookie), sessionSecret);
    if (!claims || !/^[1-9]\d*$/.test(claims.sub)) {
      throw new ApiError(401, 'AUTH_REQUIRED', 'Sign in to continue.');
    }
    const user = db.prepare(`
      SELECT id, name, email, phone, address
      FROM users
      WHERE id = ?
    `).get(Number(claims.sub));
    if (!user) {
      throw new ApiError(401, 'AUTH_REQUIRED', 'Sign in to continue.');
    }
    req.user = user;
    return next();
  } catch (error) {
    if (error instanceof ApiError) return sendError(res, error);
    return next(error);
  }
}

function publicUser(user) {
  return {
    id: String(user.id),
    name: user.name,
    email: user.email,
    phone: user.phone,
    address: user.address
  };
}

function orderById(id) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) return null;
  return {
    _id: String(order.id),
    items: db.prepare(`
      SELECT product_slug AS productSlug,
             product_name AS productName,
             quantity,
             unit_price AS unitPrice
      FROM order_items
      WHERE order_id = ?
      ORDER BY id
    `).all(order.id),
    emptyContainers: order.empty_containers,
    fulfillment: order.fulfillment,
    address: order.address,
    paymentMethod: order.payment_method,
    paymentStatus: order.payment_status,
    status: order.status,
    total: Number(order.total),
    createdAt: order.created_at
  };
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', database: 'connected', engine: 'sqlite' });
});

app.post('/api/service-area', (req, res, next) => {
  try {
    const body = req.body || {};
    const address = readString(body.address, 'Address', 300);
    const serviceable = isInServiceArea(address);
    res.json({
      serviceable,
      areas: serviceAreas,
      message: serviceable
        ? 'This address is within the current delivery area.'
        : 'This address is outside the current delivery area around Legarda Street.'
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/products', (req, res) => {
  const products = db.prepare(`
    SELECT slug, name, description, price
    FROM products
    WHERE active = 1
    ORDER BY sort_order
  `).all();
  res.json({ products });
});

app.post('/api/auth/register', rateLimit({ windowMs: 60 * 60 * 1000, max: 10 }), async (req, res, next) => {
  try {
    const body = req.body || {};
    const name = readString(body.name, 'Customer name', 100);
    const email = readString(body.email, 'Email', 254).toLowerCase();
    const password = body.password;
    const phone = readString(body.phone, 'Phone number', 30);
    const address = readString(body.address, 'Delivery address', 300);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new ApiError(400, 'INVALID_EMAIL', 'Enter a valid email address.');
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      throw new ApiError(400, 'INVALID_PASSWORD', 'Password must be between 8 and 128 characters.');
    }

    const passwordHash = await hashPassword(password);
    let result;
    try {
      result = db.prepare(`
        INSERT INTO users (name, email, password_hash, phone, address)
        VALUES (?, ?, ?, ?, ?)
      `).run(name, email, passwordHash, phone, address);
    } catch (error) {
      if (error.message.includes('UNIQUE constraint failed: users.email')) {
        throw new ApiError(409, 'EMAIL_IN_USE', 'An account with this email already exists.');
      }
      throw error;
    }

    const user = db.prepare(`
      SELECT id, name, email, phone, address
      FROM users
      WHERE id = ?
    `).get(Number(result.lastInsertRowid));
    setSessionCookie(res, user.id);
    res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 10 }), async (req, res, next) => {
  try {
    const body = req.body || {};
    const email = readString(body.email, 'Email', 254).toLowerCase();
    const password = body.password;
    if (typeof password !== 'string' || password.length > 128) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }

    const user = db.prepare(`
      SELECT id, name, email, phone, address, password_hash
      FROM users
      WHERE email = ? COLLATE NOCASE
    `).get(email);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    setSessionCookie(res, user.id);
    res.json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ user: publicUser(req.user) });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res);
  res.status(204).end();
});

app.get('/api/orders/mine', requireAuth, (req, res) => {
  const orders = db.prepare(`
    SELECT id
    FROM orders
    WHERE customer_id = ?
    ORDER BY created_at DESC, id DESC
    LIMIT 50
  `).all(req.user.id).map((row) => orderById(row.id));
  res.json({ orders });
});

app.post('/api/orders', requireAuth, (req, res, next) => {
  try {
    const body = req.body || {};
    const { items } = body;
    if (!Array.isArray(items) || items.length < 1 || items.length > 10) {
      throw new ApiError(400, 'INVALID_ITEMS', 'Choose between 1 and 10 product types.');
    }

    const quantities = new Map();
    for (const item of items) {
      if (!item || typeof item.productId !== 'string') {
        throw new ApiError(400, 'INVALID_ITEMS', 'Each order item must include a product.');
      }
      const productId = readString(item.productId, 'Product', 80);
      const quantity = readInteger(item.quantity, 'Quantity', 1, 100);
      const combinedQuantity = (quantities.get(productId) || 0) + quantity;
      if (combinedQuantity > 100) {
        throw new ApiError(400, 'INVALID_ITEMS', 'A maximum of 100 refills per product can be ordered.');
      }
      quantities.set(productId, combinedQuantity);
    }

    const fulfillment = body.fulfillment;
    if (!['delivery', 'pickup'].includes(fulfillment)) {
      throw new ApiError(400, 'INVALID_FULFILLMENT', 'Choose delivery or pickup.');
    }
    const paymentMethod = body.paymentMethod;
    if (!['COD', 'GCash'].includes(paymentMethod)) {
      throw new ApiError(400, 'INVALID_PAYMENT_METHOD', 'Choose Cash on Delivery or GCash.');
    }
    const emptyContainers = readInteger(body.emptyContainers ?? 0, 'Empty containers', 0, 100);
    let address = '';
    if (fulfillment === 'delivery') {
      address = readString(body.address, 'Delivery address', 300);
      if (!isInServiceArea(address)) {
        throw new ApiError(422, 'OUT_OF_SERVICE_AREA', 'This address is outside the current delivery area around Legarda Street.');
      }
    }

    const slugs = Array.from(quantities.keys());
    const placeholders = slugs.map(() => '?').join(', ');
    const products = db.prepare(`
      SELECT id, slug, name, price
      FROM products
      WHERE active = 1 AND slug IN (${placeholders})
    `).all(...slugs);
    if (products.length !== quantities.size) {
      throw new ApiError(400, 'PRODUCT_UNAVAILABLE', 'One or more selected products are unavailable.');
    }

    const orderItems = products.map((product) => ({
      productId: product.id,
      productSlug: product.slug,
      productName: product.name,
      quantity: quantities.get(product.slug),
      unitPrice: Number(product.price)
    }));
    const total = Math.round(orderItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0) * 100) / 100;

    db.exec('BEGIN IMMEDIATE');
    let orderId;
    try {
      const insertedOrder = db.prepare(`
        INSERT INTO orders (customer_id, empty_containers, fulfillment, address, payment_method, total)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(req.user.id, emptyContainers, fulfillment, address, paymentMethod, total);
      orderId = Number(insertedOrder.lastInsertRowid);
      const insertItem = db.prepare(`
        INSERT INTO order_items (order_id, product_id, product_slug, product_name, quantity, unit_price)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      orderItems.forEach((item) => insertItem.run(
        orderId,
        item.productId,
        item.productSlug,
        item.productName,
        item.quantity,
        item.unitPrice
      ));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    res.status(201).json({ order: orderById(orderId) });
  } catch (error) {
    next(error);
  }
});

app.use('/api', (req, res) => sendError(res, new ApiError(404, 'NOT_FOUND', 'API endpoint not found.')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/style.css', (req, res) => res.sendFile(path.join(__dirname, 'style.css')));
app.get('/script.js', (req, res) => res.sendFile(path.join(__dirname, 'script.js')));
app.use((req, res) => res.status(404).send('Not found.'));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof ApiError) return sendError(res, error);
  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return sendError(res, new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON.'));
  }
  console.error('Request failed:', error);
  return sendError(res, new ApiError(500, 'INTERNAL_ERROR', 'The request could not be completed.'));
});

function start() {
  return app.listen(port, () => {
    console.log(`Aqua de Legarda is available at http://localhost:${port}`);
  });
}

if (require.main === module) start();

module.exports = { app, start };
