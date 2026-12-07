document.addEventListener('DOMContentLoaded', () => {
  const products = {
    slim: { name: '5-Gallon Slim', price: 35 },
    round: { name: '5-Gallon Round', price: 35 },
    dispenser: { name: 'Dispenser Bottle', price: 30 }
  };
  const cart = new Map();
  const cartItems = document.getElementById('cartItems');
  const cartCount = document.getElementById('cartCount');
  const cartCountLabel = document.getElementById('cartCountLabel');
  const totalPrice = document.getElementById('totalPrice');
  const checkoutMessage = document.getElementById('checkoutMessage');
  const deliveryAddress = document.getElementById('deliveryAddress');
  const deliveryAddressGroup = document.getElementById('deliveryAddressGroup');
  const serviceMessage = document.getElementById('serviceMessage');
  const authDialog = document.getElementById('authDialog');
  const authForm = document.getElementById('authForm');
  const authMessage = document.getElementById('authMessage');
  const toast = document.getElementById('toast');
  let authMode = 'login';
  let currentUser = null;
  let toastTimer;

  function formatPrice(amount) {
    return `₱${amount.toFixed(2)}`;
  }

  async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      credentials: 'same-origin',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers
      }
    });
    if (response.status === 204) return null;
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error?.message || 'The request could not be completed.');
      error.code = data.error?.code;
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 3000);
  }

  function renderCart() {
    let itemCount = 0;
    let subtotal = 0;
    cartItems.replaceChildren();

    cart.forEach((quantity, id) => {
      const product = products[id];
      itemCount += quantity;
      subtotal += quantity * product.price;

      const row = document.createElement('div');
      row.className = 'cart-item';
      const details = document.createElement('div');
      const name = document.createElement('span');
      name.className = 'cart-item-name';
      name.textContent = product.name;
      const unit = document.createElement('span');
      unit.className = 'cart-item-unit';
      unit.textContent = `${quantity} × ${formatPrice(product.price)}`;
      details.append(name, unit);

      const linePrice = document.createElement('span');
      linePrice.className = 'cart-item-price';
      linePrice.textContent = formatPrice(quantity * product.price);
      const remove = document.createElement('button');
      remove.className = 'cart-remove';
      remove.type = 'button';
      remove.dataset.remove = id;
      remove.setAttribute('aria-label', `Remove ${product.name} from cart`);
      remove.textContent = '×';
      row.append(details, linePrice, remove);
      cartItems.append(row);
    });

    if (cart.size === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-cart';
      empty.innerHTML = '<span aria-hidden="true">◌</span><strong>Your cart is waiting for a refill.</strong><a href="#products">Browse water options →</a>';
      cartItems.append(empty);
    }

    cartCount.textContent = String(itemCount);
    cartCount.setAttribute('aria-label', `Cart, ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`);
    cartCountLabel.textContent = `(${itemCount} ${itemCount === 1 ? 'item' : 'items'})`;
    totalPrice.textContent = formatPrice(subtotal);
  }

  function getQuantity(input) {
    const quantity = Number.parseInt(input.value, 10);
    return Number.isFinite(quantity) && quantity > 0 ? Math.min(quantity, 100) : 1;
  }

  document.querySelectorAll('[data-qty-step]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.qty);
      const current = getQuantity(input);
      input.value = String(Math.max(1, Math.min(100, current + Number(button.dataset.qtyStep))));
    });
  });

  document.querySelectorAll('[data-add]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.add;
      const input = document.getElementById(`qty-${id}`);
      const quantity = getQuantity(input);
      const newQuantity = (cart.get(id) || 0) + quantity;
      if (newQuantity > 100) {
        document.getElementById('cartStatus').textContent = 'You can add up to 100 refills of each product.';
        return;
      }
      input.value = String(quantity);
      cart.set(id, newQuantity);
      renderCart();
      document.getElementById('cartStatus').textContent = `${quantity} ${products[id].name} refill${quantity === 1 ? '' : 's'} added to your cart.`;
      checkoutMessage.textContent = '';
      showToast(`${products[id].name} added to cart`);
    });
  });

  cartItems.addEventListener('click', (event) => {
    const button = event.target.closest('[data-remove]');
    if (!button) return;
    cart.delete(button.dataset.remove);
    renderCart();
    checkoutMessage.textContent = '';
  });

  async function loadProducts() {
    try {
      const data = await apiRequest('/api/products');
      data.products.forEach((product) => {
        if (!Object.hasOwn(products, product.slug)) return;
        products[product.slug] = { name: product.name, price: product.price };
        const card = document.querySelector(`[data-add="${product.slug}"]`)?.closest('.product-card');
        if (!card) return;
        card.querySelector('.product-details h3').textContent = product.name;
        card.querySelector('.product-details p').textContent = product.description;
        const price = card.querySelector('.product-details > strong');
        price.firstChild.textContent = `₱${product.price}`;
      });
      renderCart();
    } catch (error) {
      document.getElementById('cartStatus').textContent = `Could not load current products: ${error.message}`;
    }
  }

  function setServiceMessage(message, state) {
    serviceMessage.textContent = message;
    serviceMessage.classList.remove('is-success', 'is-error');
    if (state) serviceMessage.classList.add(state);
  }

  document.getElementById('serviceCheckForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const address = document.getElementById('serviceAddress').value.trim();
    try {
      const data = await apiRequest('/api/service-area', {
        method: 'POST',
        body: JSON.stringify({ address })
      });
      setServiceMessage(data.message, data.serviceable ? 'is-success' : 'is-error');
    } catch (error) {
      setServiceMessage(error.message, 'is-error');
    }
  });

  function updateFulfillment() {
    const fulfillment = document.querySelector('input[name="fulfillment"]:checked').value;
    const isDelivery = fulfillment === 'delivery';
    deliveryAddressGroup.hidden = !isDelivery;
    deliveryAddress.required = isDelivery;
    if (!isDelivery) deliveryAddress.setAttribute('aria-invalid', 'false');
    checkoutMessage.textContent = '';
    checkoutMessage.classList.remove('is-error');
  }

  document.querySelectorAll('input[name="fulfillment"]').forEach((radio) => {
    radio.addEventListener('change', updateFulfillment);
  });

  deliveryAddress.addEventListener('input', () => {
    deliveryAddress.removeAttribute('aria-invalid');
    checkoutMessage.textContent = '';
    checkoutMessage.classList.remove('is-error');
  });

  function showCheckoutError(message) {
    checkoutMessage.textContent = message;
    checkoutMessage.classList.add('is-error');
  }

  document.getElementById('checkoutForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    checkoutMessage.textContent = '';
    checkoutMessage.classList.remove('is-error');

    if (cart.size === 0) {
      showCheckoutError('Your cart is empty. Add a refill before placing your order.');
      return;
    }

    if (!currentUser) {
      showCheckoutError('Sign in or create an account to place your order.');
      setAuthMode('login');
      return;
    }

    const fulfillment = document.querySelector('input[name="fulfillment"]:checked').value;
    const paymentMethod = document.querySelector('input[name="payment"]:checked').value;
    const items = Array.from(cart, ([productId, quantity]) => ({ productId, quantity }));
    const request = {
      items,
      fulfillment,
      paymentMethod,
      emptyContainers: document.getElementById('emptyReturn').value
    };
    if (fulfillment === 'delivery') request.address = deliveryAddress.value.trim();

    try {
      const data = await apiRequest('/api/orders', {
        method: 'POST',
        body: JSON.stringify(request)
      });
      const paymentNote = paymentMethod === 'GCash'
        ? ' GCash is recorded as pending; no payment was processed.'
        : ' Pay when your order arrives.';
      checkoutMessage.textContent = `Order ${data.order._id.slice(-6).toUpperCase()} placed for ${formatPrice(data.order.total)}.${paymentNote}`;
      cart.clear();
      renderCart();
      document.getElementById('emptyReturn').value = '0';
    } catch (error) {
      showCheckoutError(error.message);
      if (error.code === 'OUT_OF_SERVICE_AREA') {
        deliveryAddress.setAttribute('aria-invalid', 'true');
        setServiceMessage(error.message, 'is-error');
      }
      if (error.status === 401) {
        currentUser = null;
        updateAuthButtons();
        setAuthMode('login');
      }
    }
  });

  function updateAuthButtons() {
    document.querySelectorAll('[data-auth="login"]').forEach((button) => {
      button.textContent = currentUser ? 'Sign out' : 'Sign in';
      button.title = currentUser ? `Signed in as ${currentUser.name}` : 'Sign in';
    });
  }

  async function loadCurrentUser() {
    try {
      const data = await apiRequest('/api/auth/me');
      currentUser = data.user;
      updateAuthButtons();
      if (!deliveryAddress.value) deliveryAddress.value = currentUser.address;
    } catch (error) {
      if (error.status !== 401) {
        document.getElementById('cartStatus').textContent = `Could not check your account: ${error.message}`;
      }
    }
  }

  function setAuthMode(mode) {
    authMode = mode;
    const isSignup = mode === 'signup';
    document.getElementById('authEyebrow').textContent = isSignup ? 'LET’S GET YOU STARTED' : 'WELCOME BACK';
    document.getElementById('authTitle').textContent = isSignup ? 'Create your account' : 'Sign in to your account';
    document.getElementById('authDescription').textContent = isSignup
      ? 'Save your details and make your next refill even easier.'
      : 'Pick up where you left off and get your next refill on its way.';
    document.getElementById('authSubmit').textContent = isSignup ? 'Create account' : 'Sign in';
    document.getElementById('authSwitch').innerHTML = isSignup
      ? 'Already have an account? <button type="button" data-auth-switch="login">Sign in</button>'
      : 'New to Aqua de Legarda? <button type="button" data-auth-switch="signup">Create an account</button>';
    document.querySelectorAll('.signup-only').forEach((field) => {
      field.hidden = !isSignup;
      field.querySelector('input, textarea').required = isSignup;
    });
    document.getElementById('authPassword').autocomplete = isSignup ? 'new-password' : 'current-password';
    authMessage.textContent = '';
    authForm.reset();
    if (!authDialog.open) authDialog.showModal();
    document.getElementById('authEmail').focus();
    document.body.classList.add('dialog-open');
  }

  document.querySelectorAll('[data-auth]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!currentUser) {
        setAuthMode('login');
        return;
      }
      try {
        await apiRequest('/api/auth/logout', { method: 'POST' });
        currentUser = null;
        updateAuthButtons();
        showToast('You have signed out.');
      } catch (error) {
        showToast(`Could not sign out: ${error.message}`);
      }
    });
  });

  document.getElementById('authSwitch').addEventListener('click', (event) => {
    const button = event.target.closest('[data-auth-switch]');
    if (button) setAuthMode(button.dataset.authSwitch);
  });

  document.querySelector('.dialog-close').addEventListener('click', () => authDialog.close());
  authDialog.addEventListener('close', () => document.body.classList.remove('dialog-open'));
  authDialog.addEventListener('click', (event) => {
    if (event.target === authDialog) authDialog.close();
  });

  authForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    authMessage.textContent = '';
    const email = document.getElementById('authEmail').value.trim();
    const password = document.getElementById('authPassword').value;
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

    if (!validEmail || password.length < 8) {
      authMessage.textContent = 'Please enter a valid email and a password with at least 8 characters.';
      document.getElementById('authPassword').setAttribute('aria-invalid', 'true');
      document.getElementById('authEmail').setAttribute('aria-invalid', String(!validEmail));
      return;
    }

    const body = { email, password };
    if (authMode === 'signup') {
      body.name = document.getElementById('customerName').value.trim();
      body.phone = document.getElementById('customerPhone').value.trim();
      body.address = document.getElementById('customerAddress').value.trim();
      if (!body.name || !body.phone || !body.address) {
        authMessage.textContent = 'Please complete each field to create your account.';
        return;
      }
    }

    try {
      const data = await apiRequest(`/api/auth/${authMode === 'signup' ? 'register' : 'login'}`, {
        method: 'POST',
        body: JSON.stringify(body)
      });
      currentUser = data.user;
      updateAuthButtons();
      if (!deliveryAddress.value) deliveryAddress.value = currentUser.address;
      authDialog.close();
      window.location.hash = 'home';
      showToast(authMode === 'signup' ? `Welcome to Aqua de Legarda, ${currentUser.name.split(/\s+/)[0]}!` : 'You are signed in.');
    } catch (error) {
      authMessage.textContent = error.message;
      if (error.status === 401) {
        document.getElementById('authPassword').setAttribute('aria-invalid', 'true');
      }
    }
  });

  authForm.addEventListener('input', (event) => {
    if (event.target.matches('input, textarea')) {
      event.target.removeAttribute('aria-invalid');
      authMessage.textContent = '';
    }
  });

  renderCart();
  updateFulfillment();
  loadProducts();
  loadCurrentUser();
});
