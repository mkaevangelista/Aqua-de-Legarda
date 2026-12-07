const $ = (s) => document.querySelector(s);
let token = localStorage.getItem('token');
let user = JSON.parse(localStorage.getItem('user') || 'null');
let cart = {};
let products = [];

// Escape text before putting it in the page
const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '₱' + Number(n).toFixed(2);

async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && token) logout();
  if (!r.ok) throw new Error(d.error || 'Request failed');
  return d;
}

// Run an action, then refresh the current view. Errors show as a message.
async function run(fn, reload) {
  try { await fn(); await reload(); } catch (x) { alert(x.message); }
}

function logout() {
  localStorage.clear(); token = null; user = null; cart = {};
  nav(); show('login');
}

const home = () => (user.role === 'customer' ? 'products' : user.role === 'rider' ? 'deliveries' : 'adminorders');

function nav() {
  const links = !user ? [] :
    user.role === 'customer' ? [['products', 'Products'], ['myorders', 'My orders']] :
    user.role === 'rider' ? [['deliveries', 'Deliveries']] :
    [['adminorders', 'Orders'], ['adminproducts', 'Products']];
  $('#nav').innerHTML = links.map(([v, t]) => `<a href="#" data-v="${v}">${t}</a>`).join('') +
    (user ? `<a href="#" id="out">Log out (${e(user.name)})</a>` : '');
  document.querySelectorAll('[data-v]').forEach((a) => a.onclick = (ev) => { ev.preventDefault(); show(a.dataset.v); });
  if (user) $('#out').onclick = (ev) => { ev.preventDefault(); logout(); };
}

function show(view) {
  const views = { login: viewLogin, products: viewProducts, myorders: viewMyOrders, deliveries: viewDeliveries, adminorders: viewAdminOrders, adminproducts: viewAdminProducts };
  Promise.resolve((views[view] || viewLogin)()).catch((x) => alert(x.message));
}

// ---------- Login and register ----------
function viewLogin() {
  $('#app').innerHTML = `<div class="row">
    <div class="card"><h2>Login</h2>
      <input id="le" placeholder="Email"><input id="lp" type="password" placeholder="Password">
      <button id="lb">Log in</button></div>
    <div class="card"><h2>Create account</h2>
      <input id="rn" placeholder="Full name"><input id="rp" placeholder="Phone"><input id="re" placeholder="Email">
      <input id="ra" placeholder="Delivery address"><input id="rw" type="password" placeholder="Password (6 or more characters)">
      <button id="rb">Register</button></div></div>`;
  $('#lb').onclick = () => auth('/login', { email: $('#le').value, password: $('#lp').value });
  $('#rb').onclick = () => auth('/register', { name: $('#rn').value, phone: $('#rp').value, email: $('#re').value, address: $('#ra').value, password: $('#rw').value });
}

async function auth(path, body) {
  try {
    const d = await api(path, 'POST', body);
    token = d.token; user = d.user;
    localStorage.setItem('token', token); localStorage.setItem('user', JSON.stringify(user));
    nav(); show(home());
  } catch (x) { alert(x.message); }
}

// ---------- Customer: products, cart, checkout ----------
async function viewProducts() { products = await api('/products'); drawShop(); }

function drawShop() {
  const items = Object.entries(cart).map(([id, q]) => ({ p: products.find((x) => x.id == id), q }));
  const total = items.reduce((s, i) => s + i.p.price * i.q, 0);
  $('#app').innerHTML = `<div class="row">
    <div class="grid">${products.map((p) => `<div class="card"><b>${e(p.name)}</b>
      <span>${money(p.price)} · Stock ${p.stock}</span>
      <button data-add="${p.id}" ${p.stock < 1 ? 'disabled' : ''}>Add to cart</button></div>`).join('')}</div>
    <div class="card side"><h3>Your cart</h3>
      ${items.map((i) => `<div class="line"><span>${e(i.p.name)}</span><span>
        <button data-dec="${i.p.id}">−</button> ${i.q} <button data-add="${i.p.id}">+</button></span></div>`).join('') || '<p>Your cart is empty</p>'}
      <b>Total ${money(total)}</b>
      <label><input type="radio" name="t" value="delivery" checked> Door to door delivery</label>
      <label><input type="radio" name="t" value="pickup"> Store pick up</label>
      <input id="addr" placeholder="Delivery address" value="${e(user.address || '')}">
      <select id="pay"><option>GCash</option><option>Maya</option><option>Card</option><option>Cash on delivery</option></select>
      <button id="place">Place order</button></div></div>`;
  document.querySelectorAll('[data-add]').forEach((b) => b.onclick = () => { cart[b.dataset.add] = (cart[b.dataset.add] || 0) + 1; drawShop(); });
  document.querySelectorAll('[data-dec]').forEach((b) => b.onclick = () => { if (--cart[b.dataset.dec] <= 0) delete cart[b.dataset.dec]; drawShop(); });
  $('#place').onclick = placeOrder;
}

async function placeOrder() {
  const items = Object.entries(cart).map(([product_id, qty]) => ({ product_id: +product_id, qty }));
  try {
    await api('/orders', 'POST', {
      items, type: document.querySelector('[name=t]:checked').value,
      address: $('#addr').value, payment_method: $('#pay').value,
    });
    cart = {}; alert('Order placed'); show('myorders');
  } catch (x) { alert(x.message); }
}

const orderCard = (o) => `<b>#${o.id}</b> ${e(o.customer_name)} · ${o.type} · ${money(o.total)}<br>${e(o.items)}<br>
  ${e(o.address || 'Store pick up')}<br>Status: <b>${o.status}</b> · Payment: ${e(o.payment_method)} (${o.payment_status}) · Rider: ${e(o.rider_name || 'none yet')}`;

async function viewMyOrders() {
  const os = await api('/orders');
  $('#app').innerHTML = '<h2>My orders</h2>' + (os.map((o) => `<div class="card">${orderCard(o)}</div>`).join('') || '<p>No orders yet.</p>');
}

// ---------- Rider ----------
async function viewDeliveries() {
  const os = await api('/orders');
  $('#app').innerHTML = '<h2>Assigned deliveries</h2>' + (os.map((o) => `<div class="card">${orderCard(o)}
    <div class="row">${['dispatched', 'arrived', 'delivered'].map((s) => `<button data-id="${o.id}" data-s="${s}">${s}</button>`).join('')}</div></div>`).join('') || '<p>No deliveries assigned.</p>');
  document.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => run(() => api(`/orders/${b.dataset.id}/status`, 'PATCH', { status: b.dataset.s }), viewDeliveries));
}

// ---------- Admin ----------
async function viewAdminOrders() {
  const [os, rs] = await Promise.all([api('/orders'), api('/riders')]);
  $('#app').innerHTML = '<h2>Orders</h2>' + (os.map((o) => `<div class="card">${orderCard(o)}<div class="row">
    <button data-id="${o.id}" data-s="confirmed">Confirm</button>
    <button data-id="${o.id}" data-pay="1">Verify payment</button>
    ${o.type === 'delivery' ? `<select data-rider="${o.id}"><option value="">Assign rider</option>${rs.map((r) => `<option value="${r.id}">${e(r.name)}</option>`).join('')}</select>` : ''}
    <button data-id="${o.id}" data-s="completed">Complete</button>
    <button class="alt" data-id="${o.id}" data-s="cancelled">Cancel</button></div></div>`).join('') || '<p>No orders yet.</p>');
  document.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => run(() => api(`/orders/${b.dataset.id}/status`, 'PATCH', { status: b.dataset.s }), viewAdminOrders));
  document.querySelectorAll('[data-pay]').forEach((b) => b.onclick = () => run(() => api(`/orders/${b.dataset.id}/payment`, 'PATCH'), viewAdminOrders));
  document.querySelectorAll('[data-rider]').forEach((s) => s.onchange = () => s.value && run(() => api(`/orders/${s.dataset.rider}/assign`, 'PATCH', { rider_id: +s.value }), viewAdminOrders));
}

async function viewAdminProducts() {
  const ps = await api('/products');
  $('#app').innerHTML = '<h2>Products</h2>' + ps.map((p) => `<div class="card row" data-p="${p.id}">
    <input class="n" value="${e(p.name)}"><input class="pr" type="number" step="0.01" value="${p.price}"><input class="st" type="number" value="${p.stock}">
    <button data-save="${p.id}">Save</button><button class="alt" data-del="${p.id}">Delete</button></div>`).join('') +
    `<div class="card row"><input id="nn" placeholder="New product name"><input id="np" type="number" step="0.01" placeholder="Price"><input id="ns" type="number" placeholder="Stock"><button id="add">Add product</button></div>`;
  document.querySelectorAll('[data-save]').forEach((b) => b.onclick = () => {
    const r = b.closest('[data-p]');
    run(() => api('/products/' + b.dataset.save, 'PUT', { name: r.querySelector('.n').value, price: +r.querySelector('.pr').value, stock: +r.querySelector('.st').value }), viewAdminProducts);
  });
  document.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => confirm('Delete this product?') && run(() => api('/products/' + b.dataset.del, 'DELETE'), viewAdminProducts));
  $('#add').onclick = () => run(() => api('/products', 'POST', { name: $('#nn').value, price: +$('#np').value, stock: +$('#ns').value }), viewAdminProducts);
}

nav();
show(user ? home() : 'login');
