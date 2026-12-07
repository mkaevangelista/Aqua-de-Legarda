const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

process.env.AQUA_DB_PATH = ':memory:';
process.env.SESSION_SECRET ||= 'test-only-session-secret';
const { app } = require('../server');

async function openServer(t) {
  const server = app.listen(0);
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

async function postJson(baseUrl, route, body, cookie) {
  return fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: JSON.stringify(body)
  });
}

test('serves the storefront without exposing backend source files', async (t) => {
  const baseUrl = await openServer(t);
  const home = await fetch(baseUrl);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Aqua de Legarda/);

  const source = await fetch(`${baseUrl}/server.js`);
  assert.equal(source.status, 404);
  assert.doesNotMatch(await source.text(), /DatabaseSync/);

  const health = await fetch(`${baseUrl}/api/health`);
  assert.deepEqual(await health.json(), { status: 'ok', database: 'connected', engine: 'sqlite' });

  const productsResponse = await fetch(`${baseUrl}/api/products`);
  const { products } = await productsResponse.json();
  assert.equal(productsResponse.status, 200);
  assert.deepEqual(products.map(({ slug, price }) => [slug, price]), [
    ['slim', 35],
    ['round', 35],
    ['dispenser', 30]
  ]);
});

test('registers customers, authenticates sessions, and persists validated orders', async (t) => {
  const baseUrl = await openServer(t);
  const email = `customer-${randomUUID()}@example.com`;
  const registration = await postJson(baseUrl, '/api/auth/register', {
    name: 'Aqua Customer',
    email,
    password: 'water-demo-password',
    phone: '09123456789',
    address: 'Legarda Street, Sampaloc'
  });
  const registered = await registration.json();
  const cookie = registration.headers.get('set-cookie').split(';')[0];

  assert.equal(registration.status, 201);
  assert.equal(registered.user.email, email);
  assert.match(registration.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal(registered.user.passwordHash, undefined);

  const currentUser = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } });
  assert.equal((await currentUser.json()).user.id, registered.user.id);

  const orderResponse = await postJson(baseUrl, '/api/orders', {
    items: [
      { productId: 'slim', quantity: 2 },
      { productId: 'dispenser', quantity: 1 }
    ],
    fulfillment: 'delivery',
    address: 'Legarda Street, Sampaloc',
    emptyContainers: 1,
    paymentMethod: 'GCash'
  }, cookie);
  const { order } = await orderResponse.json();
  assert.equal(orderResponse.status, 201);
  assert.equal(order.total, 100);
  assert.equal(order.paymentStatus, 'pending');
  assert.equal(order.emptyContainers, 1);
  assert.equal(order.items.length, 2);

  const historyResponse = await fetch(`${baseUrl}/api/orders/mine`, { headers: { Cookie: cookie } });
  const { orders } = await historyResponse.json();
  assert.equal(orders.length, 1);
  assert.equal(orders[0]._id, order._id);

  const rejectedOrder = await postJson(baseUrl, '/api/orders', {
    items: [{ productId: 'slim', quantity: 1 }],
    fulfillment: 'delivery',
    address: 'Quezon City',
    paymentMethod: 'COD'
  }, cookie);
  assert.equal(rejectedOrder.status, 422);
  assert.equal((await rejectedOrder.json()).error.code, 'OUT_OF_SERVICE_AREA');

  const pickupOrder = await postJson(baseUrl, '/api/orders', {
    items: [{ productId: 'round', quantity: 1 }],
    fulfillment: 'pickup',
    emptyContainers: 0,
    paymentMethod: 'COD'
  }, cookie);
  const { order: pickup } = await pickupOrder.json();
  assert.equal(pickupOrder.status, 201);
  assert.equal(pickup.total, 35);
  assert.equal(pickup.address, '');
  assert.equal(pickup.paymentMethod, 'COD');

  const updatedHistory = await fetch(`${baseUrl}/api/orders/mine`, { headers: { Cookie: cookie } });
  assert.equal((await updatedHistory.json()).orders.length, 2);

  const duplicateRegistration = await postJson(baseUrl, '/api/auth/register', {
    name: 'Another Customer',
    email,
    password: 'another-password',
    phone: '09123456789',
    address: 'Legarda Street'
  });
  assert.equal(duplicateRegistration.status, 409);

  const wrongPassword = await postJson(baseUrl, '/api/auth/login', {
    email,
    password: 'incorrect-password'
  });
  assert.equal(wrongPassword.status, 401);

  const login = await postJson(baseUrl, '/api/auth/login', {
    email: email.toUpperCase(),
    password: 'water-demo-password'
  });
  assert.equal(login.status, 200);

  const logout = await postJson(baseUrl, '/api/auth/logout', {});
  assert.equal(logout.status, 204);
  const unauthenticated = await fetch(`${baseUrl}/api/orders/mine`);
  assert.equal(unauthenticated.status, 401);
});

test('checks service areas and returns clear validation errors', async (t) => {
  const baseUrl = await openServer(t);
  const serviceable = await postJson(baseUrl, '/api/service-area', { address: 'Legarda Street, Sampaloc' });
  assert.equal((await serviceable.json()).serviceable, true);

  const outside = await postJson(baseUrl, '/api/service-area', { address: 'Quezon City' });
  assert.equal((await outside.json()).serviceable, false);

  const missingAddress = await postJson(baseUrl, '/api/service-area', {});
  assert.equal(missingAddress.status, 400);
  assert.equal((await missingAddress.json()).error.code, 'INVALID_INPUT');
});
