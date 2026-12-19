(function () {
  const STORAGE_KEY = 'makerspace-demo-state';
  const SESSION_TOKEN_KEY = 'makerspace-session-token';
  // Last inventory announcements shown, so the feed paints instantly on the
  // next visit instead of waiting on the (slow) shared server.
  const INVENTORY_FEED_CACHE_KEY = 'makerspace-inventory-feed';
  const ADMIN_EMAIL = 'krishk27411@stu.powayusd.com';
  const ACTIVE_STATUSES = ['pending', 'approved'];
  const HISTORY_STATUSES = ['completed', 'closed'];
  const ALLOWED_MATERIALS = ['PLA', 'PETG', 'SILK+'];
  // Fallback if HTML was cached before _config.yml injected MAKERSPACE_API.
  const FALLBACK_PRODUCTION_API = 'https://makerspace-api-o7u6.onrender.com';
  // School firewalls often drop long hangs before Render finishes waking up.
  const API_TIMEOUT_MS = 25000;
  const API_STATUS_ID = 'makerspaceApiStatus';

  function isLocalhostHost() {
    if (typeof window === 'undefined') return false;
    const host = window.location.hostname;
    return host === 'localhost' || host === '127.0.0.1';
  }

  // Browser → Flask CORS fails on github.io / most school origins.
  // Only localhost may call Flask directly; everyone else must use the API proxy.
  function directFlaskAllowed() {
    return isLocalhostHost();
  }

  // Shared API base. Layout injects window.MAKERSPACE_API in production;
  // localhost auto-points at makerspace_backend/server.py on :8787.
  function resolveApiBase() {
    if (typeof window !== 'undefined' && typeof window.MAKERSPACE_API === 'string' && window.MAKERSPACE_API) {
      return window.MAKERSPACE_API.replace(/\/$/, '');
    }
    if (typeof window === 'undefined') return '';
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') return 'http://localhost:8787';
    // Stale HTML cache can miss the injected config — use known production API.
    if (host.endsWith('github.io') || host === 'pages.opencodingsociety.com') {
      return FALLBACK_PRODUCTION_API;
    }
    return '';
  }

  const API_BASE = resolveApiBase();
  let stateCache = null;
  let apiHealthy = null;
  let apiStatusKind = ''; // '', 'ok', 'waking', 'blocked'

  // Single student-facing copy when the shared Render API is down or waking up.
  const SERVER_DOWN_MESSAGE =
    'The shared makerspace server is offline or still waking up. Please wait about a minute, then try again.';
  const SERVER_DOWN_HINT =
    'If it still fails after a minute, tap Retry connection at the top of the page.';
  // Shown after repeated failures so users can tell "still waking" from
  // "this network can't reach the server at all".
  const SERVER_UNREACHABLE_HINT =
    'Still not connecting after a few minutes — this network may be blocking the server, or the server may be down. Try again later or a different network.';
  const CACHE_BUST = 'ms40';
  const DECLINED_MESSAGE = 'Go to the library to know why';
  // Must match makerspace_backend/model_files.py MAX_MODEL_BYTES.
  const MAX_MODEL_BYTES = 20 * 1024 * 1024;
  const MODEL_UPLOAD_TIMEOUT_MS = 120000;
  let hydrateFailures = 0;
  function isServerDownError(error) {
    if (!error) return false;
    if (error.code === 'NETWORK') return true;
    if (error.code === 'NO_API') return false;
    const raw = (error.message || '') + ' ' + (error.name || '');
    return /failed to fetch|networkerror|load failed|cannot reach|aborted|timeout|network/i.test(raw);
  }

  function serverDownMessage(actionLabel) {
    const what = actionLabel ? `${actionLabel} ` : '';
    const lowerWhat = what ? what.charAt(0).toLowerCase() + what.slice(1) : '';
    return `${lowerWhat ? `Sorry — ${lowerWhat}` : ''}${lowerWhat ? "couldn't be completed right now. " : ''}${SERVER_DOWN_MESSAGE} ${SERVER_DOWN_HINT}`;
  }

  function msBaseUrl() {
    if (typeof window !== 'undefined' && typeof window.MAKERSPACE_BASE === 'string') {
      return window.MAKERSPACE_BASE.replace(/\/$/, '');
    }
    const fromDom = document.documentElement.getAttribute('data-makerspace-base');
    if (typeof fromDom === 'string') return fromDom.replace(/\/$/, '');
    const scripts = document.querySelectorAll('script[src*="makerspace.js"]');
    for (let i = 0; i < scripts.length; i += 1) {
      const src = scripts[i].getAttribute('src') || '';
      const marker = '/assets/js/makerspace.js';
      const idx = src.indexOf(marker);
      if (idx > 0) return src.slice(0, idx).replace(/\/$/, '');
      if (idx === 0) return '';
    }
    return '';
  }

  // Page setup re-runs after every client-side page swap (page-router.js),
  // but listeners on `document` survive swaps: register each one only once.
  const documentListenerKeys = new Set();

  function listenOnDocumentOnce(key, type, handler) {
    if (documentListenerKeys.has(key)) return;
    documentListenerKeys.add(key);
    document.addEventListener(type, handler);
  }

  // Go to another makerspace page without a full reload when the router is
  // loaded (no tab loading spinner); otherwise a normal navigation.
  function goTo(url) {
    if (window.MakerspaceRouter) window.MakerspaceRouter.navigate(url);
    else window.location.href = url;
  }

  function msUrl(path) {
    const base = msBaseUrl();
    let raw = path || '/';
    if (!raw.startsWith('/')) raw = '/' + raw;
    let hash = '';
    const hashIdx = raw.indexOf('#');
    if (hashIdx >= 0) {
      hash = raw.slice(hashIdx);
      raw = raw.slice(0, hashIdx);
    }
    let clean = raw.split('?')[0];
    if (clean.length > 1 && !clean.endsWith('/')) clean += '/';
    if (clean !== '/' && base) {
      if (clean === base + '/' || clean.startsWith(base + '/')) {
        return clean + hash;
      }
    }
    if (clean === '/') return (base || '') + '/' + hash;
    return base + clean + hash;
  }

  function sessionToken() {
    try {
      return localStorage.getItem(SESSION_TOKEN_KEY) || '';
    } catch (error) {
      return '';
    }
  }

  function setSessionToken(token) {
    try {
      if (token) localStorage.setItem(SESSION_TOKEN_KEY, token);
      else localStorage.removeItem(SESSION_TOKEN_KEY);
    } catch (error) { /* ignore quota */ }
  }

  function defaultInventory() {
    return [
      { id: 'inv-pla-orange', name: 'Orange', material: 'PLA' },
      { id: 'inv-pla-white', name: 'White', material: 'PLA' },
      { id: 'inv-petg-clear', name: 'Clear', material: 'PETG' },
      { id: 'inv-pla-dark-green', name: 'Dark Green', material: 'PLA' },
      { id: 'inv-pla-yellow', name: 'Yellow', material: 'PLA' },
      { id: 'inv-pla-red', name: 'Red', material: 'PLA' },
      { id: 'inv-pla-lime-green', name: 'Lime Green', material: 'PLA' },
      { id: 'inv-pla-purple', name: 'PLA basic purple', material: 'PLA' },
      { id: 'inv-pla-blue', name: 'PLA basic blue', material: 'PLA' },
      { id: 'inv-silk-blue', name: 'SILK+ blue', material: 'SILK+' },
      { id: 'inv-pla-matte-orange', name: 'PLA matte orange', material: 'PLA' },
      { id: 'inv-pla-mistletoe-green', name: 'PLA basic mistletoe green', material: 'PLA' },
      { id: 'inv-pla-matte-mandarin-orange', name: 'PLA matte mandarin orange', material: 'PLA' },
      { id: 'inv-petg-dark-brown', name: 'PETG dark brown', material: 'PETG' },
      { id: 'inv-petg-translucent', name: 'PETG translucent', material: 'PETG' },
      { id: 'inv-pla-matte-charcoal', name: 'PLA matte charcoal', material: 'PLA' },
      { id: 'inv-petg-black', name: 'PETG black', material: 'PETG' }
    ];
  }

  // Inventory names arrive in mixed styles ("Black", "PETG black",
  // "PLA basic purple"). The material already shows as its own tag, so drop
  // a repeated material prefix and capitalize each word:
  // "PETG black" -> "Black", "PLA basic purple" -> "Basic Purple".
  function inventoryDisplayName(name, material) {
    const original = String(name || '').trim().replace(/\s+/g, ' ');
    let text = original;
    if (material) {
      const prefix = String(material).toLowerCase() + ' ';
      if (text.toLowerCase().startsWith(prefix) && text.length > prefix.length) {
        text = text.slice(prefix.length);
      }
    }
    return text
      .split(' ')
      .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word))
      .join(' ');
  }

  // Identity for matching colors across naming styles. "Basic" is the
  // default finish, so "Basic Orange" and "Orange" are the same filament.
  function inventoryKey(item) {
    const color = inventoryDisplayName(item.name, item.material).toLowerCase().replace(/^basic /, '');
    return `${item.material || ''}|${color}`;
  }

  function defaultState() {
    return {
      users: [
        {
          id: 'admin-1',
          name: 'Krish Kelageri',
          email: ADMIN_EMAIL,
          schoolId: '1927411',
          password: 'KrishK',
          role: 'admin'
        }
      ],
      requests: [],
      chats: [],
      inventory: defaultInventory(),
      session: null
    };
  }

  function normalizeServerState(raw) {
    const seed = defaultState();
    const parsed = raw && typeof raw === 'object' ? raw : {};
    return {
      users: Array.isArray(parsed.users) ? parsed.users : seed.users,
      requests: Array.isArray(parsed.requests) ? parsed.requests : [],
      chats: Array.isArray(parsed.chats) ? parsed.chats : [],
      inventory: Array.isArray(parsed.inventory) ? parsed.inventory : seed.inventory,
      session: parsed.session && typeof parsed.session === 'object' ? parsed.session : null
    };
  }

  function readState() {
    if (stateCache) return stateCache;

    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      raw = null;
    }

    if (!raw) {
      const fresh = defaultState();
      writeState(fresh);
      return fresh;
    }

    try {
      const parsed = JSON.parse(raw);
      const normalized = normalizeServerState(parsed);
      stateCache = normalized;
      return stateCache;
    } catch (error) {
      const fresh = defaultState();
      writeState(fresh);
      return fresh;
    }
  }

  function writeState(state) {
    stateCache = normalizeServerState(state);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stateCache));
    } catch (error) { /* ignore quota */ }
    return stateCache;
  }

  function applyApiPayload(payload) {
    if (!payload || typeof payload !== 'object') return readState();
    return writeState(payload);
  }

  async function apiFetch(path, options) {
    if (!API_BASE) {
      const err = new Error('Makerspace API is not configured for this environment.');
      err.code = 'NO_API';
      throw err;
    }
    const opts = options || {};
    const headers = Object.assign({}, opts.headers || {});
    if (opts.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const token = sessionToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    const timeoutMs = opts.timeoutMs || API_TIMEOUT_MS;
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, timeoutMs);
    let res;
    try {
      res = await fetch(API_BASE + path, Object.assign({}, opts, { headers, signal: controller.signal }));
    } catch (error) {
      clearTimeout(timer);
      const err = new Error(
        `${SERVER_DOWN_MESSAGE} ${SERVER_DOWN_HINT}`
      );
      err.code = 'NETWORK';
      err.cause = error;
      throw err;
    }
    clearTimeout(timer);
    let data = null;
    try {
      data = await res.json();
    } catch (error) {
      data = null;
    }
    if (!res.ok) {
      const message = (data && data.error) || `Request failed (${res.status})`;
      const err = new Error(message);
      err.status = res.status;
      // 502/503/504 from Cloudflare/Render means the origin is still waking —
      // retryable like a network error, not a hard block.
      err.code = (res.status === 502 || res.status === 503 || res.status === 504)
        ? 'NETWORK'
        : 'API_ERROR';
      throw err;
    }
    apiHealthy = true;
    return data || {};
  }

  async function apiFetchWithRetry(path, options, retries) {
    const attempts = typeof retries === 'number' ? retries : 1;
    let lastError;
    for (let i = 0; i <= attempts; i += 1) {
      try {
        return await apiFetch(path, options);
      } catch (error) {
        lastError = error;
        if (error && error.code === 'NETWORK' && i < attempts) {
          await new Promise(function (resolve) { setTimeout(resolve, 2500); });
          continue;
        }
        throw error;
      }
    }
    throw lastError;
  }

  let hydrateInFlight = null;

  function hydrateFromApi() {
    // One hydrate at a time — the recovery loop, the 10s poll, and the Retry
    // button would otherwise stack concurrent requests while the server is slow.
    if (hydrateInFlight) return hydrateInFlight;
    const request = (async function () {
      if (!API_BASE) {
        apiHealthy = false;
        setApiStatus('blocked', 'Shared makerspace server is not configured on this page.');
        return false;
      }
      try {
        const data = await apiFetchWithRetry('/api/state', null, 1);
        applyApiPayload(data);
        apiHealthy = true;
        hydrateFailures = 0;
        setApiStatus('ok', 'Shared server connected.');
        return true;
      } catch (error) {
        apiHealthy = false;
        hydrateFailures += 1;
        console.warn('Makerspace API hydrate failed; using local cache.', error);
        const reason = (error && error.code) || 'network';
        if (reason === 'NETWORK') {
          const hint = hydrateFailures >= 4 ? SERVER_UNREACHABLE_HINT : SERVER_DOWN_HINT;
          setApiStatus('waking', `${SERVER_DOWN_MESSAGE} ${hint}`);
        } else {
          setApiStatus('blocked', (error && error.message) || 'Shared server error.');
        }
        return false;
      }
    })();
    hydrateInFlight = request;
    const clear = function () {
      if (hydrateInFlight === request) hydrateInFlight = null;
    };
    request.then(clear, clear);
    return request;
  }

  function setApiStatus(kind, message) {
    apiStatusKind = kind || '';
    let el = document.getElementById(API_STATUS_ID);
    if (!el) {
      const main = document.getElementById('main') || document.querySelector('.makerspace-main') || document.body;
      el = document.createElement('div');
      el.id = API_STATUS_ID;
      el.className = 'api-status';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      main.insertBefore(el, main.firstChild);
    }
    el.className = 'api-status' + (kind ? ' is-' + kind : '');
    el.hidden = !kind || kind === 'ok';
    if (!kind || kind === 'ok') {
      el.innerHTML = '';
      return;
    }
    const server = API_BASE || 'not configured';
    const title = kind === 'waking' ? 'Shared server offline / waking up' : 'Shared server problem';
    el.innerHTML = `
      <div class="api-status-text">
        <strong>${title}</strong>
        <span>${escapeHtml(message || '')}</span>
        <span class="api-status-meta">Please wait about a minute, then tap Retry. Server: ${escapeHtml(server)}</span>
      </div>
      <button type="button" class="makerspace-action-button api-status-retry" data-api-retry>Retry connection</button>
    `;
  }

  async function retryApiConnection() {
    setApiStatus('waking', 'Retrying shared server…');
    const ok = await hydrateFromApi();
    // On failure hydrateFromApi shows the correct error banner itself
    // (including the long-wait "may be blocked" hint) — don't overwrite it.
    if (ok) safeRenderAll();
  }

  // Clears the "waking up" banner without user action: hydrate whenever the
  // shared API is unhealthy. Runs on every page — retries used to exist only
  // on list pages, so Home / Sign in could sit on "waking" forever.
  // Also runs when apiHealthy is true but a non-hydrate action (sign-in,
  // chat, inventory) left the banner up: those set 'waking'/'blocked' without
  // flipping apiHealthy, which would otherwise freeze the banner forever.
  async function recoverApiState() {
    if (!API_BASE) return;
    const bannerStuck = apiStatusKind === 'waking' || apiStatusKind === 'blocked';
    if (apiHealthy && !bannerStuck) return;
    const ok = await hydrateFromApi();
    if (ok) safeRenderAll();
  }

  function attachApiStatusHandlers() {
    listenOnDocumentOnce('attachApiStatusHandlers:click:1', 'click', function (event) {
      const btn = event.target.closest('[data-api-retry]');
      if (!btn) return;
      event.preventDefault();
      retryApiConnection();
    });
  }

  function currentUser() {
    const state = readState();
    return state.session
      ? (state.users.find((user) => user.email === state.session.email) || null)
      : null;
  }

  async function clearSession() {
    const token = sessionToken();
    const local = readState();
    local.session = null;
    writeState(local);
    if (token && API_BASE) {
      try {
        await apiFetch('/api/auth/signout', { method: 'POST' });
      } catch (error) { /* token already useless locally */ }
    }
    setSessionToken('');
  }

  function showAlert(selector, message, type) {
    const el = document.querySelector(selector);
    if (!el) {
      // No dedicated alert node on this page — still tell the student what happened.
      const main = document.getElementById('main') || document.querySelector('.makerspace-main') || document.body;
      let fallback = document.getElementById('msToastAlert');
      if (!fallback) {
        fallback = document.createElement('div');
        fallback.id = 'msToastAlert';
        fallback.className = 'alert';
        fallback.setAttribute('role', 'status');
        fallback.setAttribute('aria-live', 'polite');
        main.insertBefore(fallback, main.firstChild);
      }
      fallback.textContent = message;
      fallback.className = `alert show ${type || 'error'}`;
      return;
    }
    el.textContent = message;
    el.className = `alert show ${type}`;
  }

  function normalizeStatus(status) {
    return (status || 'Pending').toLowerCase();
  }

  function isActiveStatus(status) {
    return ACTIVE_STATUSES.includes(normalizeStatus(status));
  }

  function isHistoryStatus(status) {
    return HISTORY_STATUSES.includes(normalizeStatus(status));
  }

  function canViewRequest(item, user) {
    if (!user || !item) return false;
    if (user.role === 'admin') return true;
    return item.email === user.email;
  }

  // Flask microblog adapter: localhost fallback for inventory announcements.
  function microblogChat() {
    return (typeof window !== 'undefined' && window.MakerspaceMicroblogChat) || null;
  }

  const INVENTORY_TOPIC = 'makerspace-inventory';

  function inventoryTopic() {
    const mb = microblogChat();
    return (mb && mb.INVENTORY_TOPIC) || INVENTORY_TOPIC;
  }

  function buildInventoryAnnouncement(action, name) {
    if (action === 'removed' || action === 'out') {
      return name + ' is out of stock.';
    }
    if (action === 'in') {
      return name + ' is back in stock.';
    }
    return name + ' was added.';
  }

  // Post to the shared Flask inventory topic so localhost admin edits still
  // announce where production devices listen (not local-only Flask).
  async function announceInventoryChange(action, item, actor) {
    if (!item) {
      return { ok: false, reason: 'no-item' };
    }
    const user = currentUser();
    if (!user) {
      return { ok: false, reason: 'not-signed-in' };
    }
    if (user.role !== 'admin') {
      return { ok: false, reason: 'not-admin' };
    }
    const label = `${item.material ? item.material + ' ' : ''}${inventoryDisplayName(item.name, item.material)}`;
    const text = buildInventoryAnnouncement(action, label);

    if (API_BASE) {
      try {
        const data = await apiFetchWithRetry('/api/inventory-feed', {
          method: 'POST',
          body: JSON.stringify({ message: text, topic: inventoryTopic() })
        }, 1);
        if (data && data.ok) return { ok: true };
        return { ok: false, reason: 'flask-rejected' };
      } catch (error) {
        console.warn('Inventory feed proxy announcement failed.', error);
        return { ok: false, reason: (error && error.code) || 'network' };
      }
    }

    if (!directFlaskAllowed()) {
      return { ok: false, reason: 'no-api' };
    }

    const mb = microblogChat();
    if (!mb || !mb.sendMessageToTopic) {
      return { ok: false, reason: 'chat-unavailable' };
    }
    try {
      const sent = await mb.sendMessageToTopic(
        inventoryTopic(),
        text,
        (actor && actor.name) || user.name || 'Inventory',
        user
      );
      if (sent) return { ok: true };
      return { ok: false, reason: 'flask-rejected' };
    } catch (error) {
      console.warn('Inventory microblog announcement failed:', error);
      return { ok: false, reason: 'network' };
    }
  }

  // Matches the text buildInventoryAnnouncement produces.
  function isAutomaticInventoryAnnouncement(text) {
    return /^.+ (was added|is out of stock|is back in stock)\.$/.test(String(text || '').trim());
  }

  function inventoryAnnounceLabel(result) {
    if (result && result.ok) {
      return 'Posted to the shared stock chat.';
    }
    if (!result) return 'Announcement skipped.';
    if (result.reason === 'not-admin') {
      return 'Announcement skipped — only admins can post inventory updates.';
    }
    if (result.reason === 'not-signed-in') {
      return 'Announcement skipped — sign in with your makerspace account first.';
    }
    if (result.reason === 'no-api') {
      return 'Announcement skipped — shared server not configured. Hard-refresh the page.';
    }
    if (result.reason === 'NETWORK' || result.reason === 'network') {
      return `Announcement failed — ${SERVER_DOWN_MESSAGE} ${SERVER_DOWN_HINT}`;
    }
    if (result.reason === 'chat-unavailable') {
      return 'Announcement skipped — stock chat script not loaded (hard-refresh the page).';
    }
    return 'Announcement failed — check network / makerspace API, then try again.';
  }

  async function loadInventoryAnnouncements() {
    const user = currentUser();
    if (!user) return { ok: false, messages: [], reason: 'not-signed-in' };

    // Production/github.io: only the makerspace API proxy (Flask CORS will fail).
    if (API_BASE) {
      try {
        const data = await apiFetchWithRetry('/api/inventory-feed?topic=' + encodeURIComponent(inventoryTopic()), null, 1);
        return { ok: true, messages: (data && data.messages) || [] };
      } catch (error) {
        console.warn('Inventory feed proxy load failed.', error);
        return { ok: false, messages: [], reason: (error && error.code) || 'network' };
      }
    }

    if (!directFlaskAllowed()) {
      return { ok: false, messages: [], reason: 'no-api' };
    }

    const mb = microblogChat();
    if (!mb || !mb.loadMessagesForTopic) return { ok: false, messages: [], reason: 'chat-unavailable' };
    try {
      return await mb.loadMessagesForTopic(inventoryTopic(), user);
    } catch (error) {
      return { ok: false, messages: [], reason: 'network' };
    }
  }

  function readCachedInventoryFeed() {
    try {
      const parsed = JSON.parse(localStorage.getItem(INVENTORY_FEED_CACHE_KEY) || 'null');
      return Array.isArray(parsed) ? parsed : null;
    } catch (error) {
      return null;
    }
  }

  function writeCachedInventoryFeed(messages) {
    try {
      localStorage.setItem(INVENTORY_FEED_CACHE_KEY, JSON.stringify(messages));
    } catch (error) {
      console.warn('Could not cache inventory updates.', error);
    }
  }

  function inventoryFeedItemsHtml(messages) {
    if (!messages.length) {
      return '<div class="makerspace-empty">No inventory updates yet.</div>';
    }
    return messages.map(function (message) {
      const when = message.ts ? new Date(message.ts).toLocaleString() : '';
      return `
          <article class="inventory-feed-item">
            <div class="inventory-feed-meta">
              <strong>${escapeHtml(message.sender || 'Staff')}</strong>
              <span>${escapeHtml(when)}</span>
            </div>
            <p>${escapeHtml(message.text || '')}</p>
          </article>
        `;
    }).join('');
  }

  // Only touch the DOM when the markup changed, so refreshes don't flicker.
  function setInventoryFeedHtml(target, html) {
    if (target.dataset.renderedHtml === html) return;
    target.dataset.renderedHtml = html;
    target.innerHTML = html;
  }

  function inventoryFeedErrorHtml(reason) {
    if (reason === 'NETWORK' || reason === 'network') {
      return `
            <div class="makerspace-empty">Couldn’t load inventory updates.</div>
            <p class="request-hint">${escapeHtml(SERVER_DOWN_MESSAGE)} ${escapeHtml(SERVER_DOWN_HINT)}</p>
            <button type="button" class="makerspace-action-button" data-api-retry>Retry connection</button>
          `;
    }
    if (reason === 'not-signed-in' || reason === 'no-api') {
      return '<div class="makerspace-empty">Sign in with your makerspace account to view inventory updates.</div>';
    }
    return `
          <div class="makerspace-empty">Couldn’t load updates.</div>
          <button type="button" class="makerspace-action-button" data-api-retry>Retry connection</button>
        `;
  }

  let inventoryFeedInFlight = null;
  let inventoryFeedRefreshQueued = false;

  function renderInventoryFeed() {
    const container = document.getElementById('inventoryFeed');
    if (!container) return;

    // Read-only for everyone: the only posts are the automatic
    // announcements sent when an admin changes inventory.
    if (!currentUser()) {
      setInventoryFeedHtml(container, inventoryFeedErrorHtml('not-signed-in'));
      return;
    }

    // Paint the last known posts right away; the fetch below refreshes them.
    const cached = readCachedInventoryFeed();
    if (!container.dataset.renderedHtml) {
      setInventoryFeedHtml(
        container,
        cached ? inventoryFeedItemsHtml(cached) : '<div class="makerspace-empty">Loading inventory updates…</div>'
      );
    }

    // renderAll runs several times during page load; share one request, but
    // remember a refresh asked for mid-flight (e.g. right after a stock change).
    if (inventoryFeedInFlight) {
      inventoryFeedRefreshQueued = true;
      return;
    }
    inventoryFeedInFlight = loadInventoryAnnouncements().then(function (result) {
      const target = document.getElementById('inventoryFeed');
      if (!target) return;
      if (!result.ok) {
        // Keep showing cached posts rather than swapping them for an error.
        if (readCachedInventoryFeed()) return;
        setInventoryFeedHtml(target, inventoryFeedErrorHtml(result.reason || ''));
        if (result.reason === 'NETWORK' || result.reason === 'network') {
          setApiStatus('waking', SERVER_DOWN_MESSAGE);
        }
        return;
      }
      // Old hand-typed notes stay in the shared topic; only show automatic ones.
      const latest = (result.messages || []).filter(function (message) {
        return isAutomaticInventoryAnnouncement(message.text);
      }).reverse().slice(0, 4);
      writeCachedInventoryFeed(latest);
      setInventoryFeedHtml(target, inventoryFeedItemsHtml(latest));
    }).catch(function (error) {
      console.warn('Inventory feed render failed.', error);
      const target = document.getElementById('inventoryFeed');
      if (target && !readCachedInventoryFeed()) {
        setInventoryFeedHtml(target, '<div class="makerspace-empty">Unable to load inventory updates right now.</div>');
      }
    }).finally(function () {
      inventoryFeedInFlight = null;
      if (inventoryFeedRefreshQueued) {
        inventoryFeedRefreshQueued = false;
        renderInventoryFeed();
      }
    });
  }

  function escapeHtml(str) {
    return (str || '').replace(/[&<>\"]/g, function (s) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[s];
    });
  }

  function buildRequestMarkup(item, options) {
    const opts = options || {};
    const status = item.status || 'Pending';
    const statusClass = status.toLowerCase();
    const colorLabel = item.color
      ? inventoryDisplayName(item.color, item.material)
      : (item.dimensions || 'See uploaded file');
    return `
      <article class="request-item${opts.history ? ' is-history' : ''}" data-request-id="${item.id}">
        <div class="request-item-header">
          <h3>${escapeHtml(item.projectName || 'Unnamed request')}</h3>
          <span class="makerspace-badge ${statusClass}">${escapeHtml(requestStatusLabel(status))}</span>
        </div>
        <div class="request-meta">
          <span>By: ${escapeHtml(item.name || '')}</span>
          <span>Material: ${escapeHtml(item.material || '')}</span>
          <span>Color: ${escapeHtml(colorLabel)}</span>
        </div>
        <p>${escapeHtml(item.description || 'No description provided.')}</p>
        <div class="request-meta">
          <span>Upload: ${escapeHtml(item.fileName || 'No file uploaded')}</span>
          <span>Needed by: ${escapeHtml(item.deadline || 'Flexible')}</span>
        </div>
        ${requestDecisionNoteHtml(status)}
      </article>
    `;
  }

  // Students see the admin's yes/no as Accepted / Declined.
  function requestStatusLabel(status) {
    const normalized = normalizeStatus(status);
    if (normalized === 'approved') return 'Accepted';
    if (normalized === 'rejected') return 'Declined';
    return status;
  }

  function requestDecisionNoteHtml(status) {
    const normalized = normalizeStatus(status);
    if (normalized === 'rejected') {
      return `<p class="request-decision-note is-declined">${escapeHtml(DECLINED_MESSAGE)}</p>`;
    }
    if (normalized === 'approved') {
      return '<p class="request-decision-note is-accepted">Your request was accepted. We’ll print it soon.</p>';
    }
    return '<p class="request-decision-note">Waiting for an admin to accept or decline.</p>';
  }

  function renderAdminRequests() {
    const container = document.getElementById('adminRequestList');
    if (!container) return;

    const state = readState();
    const openJobs = state.requests.filter((item) => isActiveStatus(item.status));

    if (!openJobs.length) {
      container.innerHTML = '<div class="makerspace-empty">There are no open print jobs right now.</div>';
      return;
    }

    container.innerHTML = openJobs.map((item) => {
      const status = item.status || 'Pending';
      const statusClass = status.toLowerCase();
      const normalized = normalizeStatus(status);
      const actionsHtml = normalized === 'pending'
        ? `<button type="button" class="approve" data-action="accept" data-request-id="${item.id}">Accept</button>
            <button type="button" class="reject" data-action="reject" data-request-id="${item.id}">Decline</button>`
        : `<button type="button" class="complete" data-action="complete" data-request-id="${item.id}">Complete request</button>`;
      return `
        <article class="admin-item" data-request-card data-request-id="${item.id}">
          <div class="admin-item-header">
            <h3>${escapeHtml(item.projectName || 'Unnamed request')}</h3>
            <span class="makerspace-badge ${statusClass}">${escapeHtml(requestStatusLabel(status))}</span>
          </div>
          <div class="admin-meta">
            <span>${escapeHtml(item.name || '')}</span>
            <span>${escapeHtml(item.email || '')}</span>
            <span>${escapeHtml(item.material || '')}</span>
            <span>${escapeHtml(item.color || item.dimensions || '')}</span>
          </div>
          <p>${escapeHtml(item.description || 'No description provided.')}</p>
          <div class="admin-actions">
            ${actionsHtml}
            <button type="button" class="makerspace-link-button model-preview-button" data-model-preview data-request-id="${item.id}">Preview model</button>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderRequestLists() {
    const listEl = document.getElementById('requestList');
    if (!listEl) return;

    const historyEl = document.getElementById('printHistory');
    const emptyEl = document.getElementById('requestsEmpty');
    const state = readState();
    const user = currentUser();

    if (!user) {
      listEl.innerHTML = '';
      if (historyEl) historyEl.innerHTML = '';
      if (emptyEl) {
        emptyEl.hidden = false;
        emptyEl.textContent = 'Sign in with your school email to view and submit print requests.';
      }
      return;
    }

    if (emptyEl) {
      emptyEl.hidden = true;
      emptyEl.textContent = '';
    }

    const visible = state.requests.filter((item) => canViewRequest(item, user));
    const active = visible.filter((item) => isActiveStatus(item.status));
    const history = visible.filter((item) => isHistoryStatus(item.status) || normalizeStatus(item.status) === 'rejected');

    listEl.innerHTML = active.length
      ? active.map((item) => buildRequestMarkup(item, { history: false })).join('')
      : '<div class="makerspace-empty">No active print requests.</div>';

    if (historyEl) {
      historyEl.innerHTML = history.length
        ? history.map((item) => buildRequestMarkup(item, { history: true })).join('')
        : '<div class="makerspace-empty">No print history yet.</div>';
    }
  }

  function updateSignedInState() {
    const user = currentUser();
    const isSignedIn = !!user;
    const isAdmin = !!(user && user.role === 'admin');

    document.querySelectorAll('[data-auth-area]').forEach((el) => {
      const role = el.dataset.authArea;
      const shouldShow = role === 'signed-in' ? isSignedIn : !isSignedIn;
      el.hidden = !shouldShow;
    });

    document.querySelectorAll('[data-role]').forEach((el) => {
      const requiredRole = el.dataset.role;
      const shouldShow = !!(user && user.role === requiredRole);
      el.hidden = !shouldShow;
    });

    document.querySelectorAll('[data-user-name]').forEach((el) => {
      if (user) el.textContent = user.name;
    });

    const requestLink = document.getElementById('requestLink');
    if (requestLink) requestLink.hidden = !isSignedIn;

    const adminLink = document.getElementById('adminLink');
    if (adminLink) adminLink.hidden = !isAdmin;

    const footerAdminLink = document.getElementById('footerAdminLink');
    if (footerAdminLink) footerAdminLink.hidden = !isAdmin;

    const nav = document.querySelector('.makerspace-nav');
    if (nav) {
      let pill = document.getElementById('signedInInfo');
      if (isSignedIn) {
        if (!pill) {
          pill = document.createElement('div');
          pill.id = 'signedInInfo';
          pill.className = 'signedin-pill';
          nav.appendChild(pill);
        }
        pill.innerHTML = `${escapeHtml(user.name)} <button class="makerspace-link-button" data-signout type="button">Sign out</button>`;
      } else if (pill) {
        pill.remove();
      }
    }
  }

  // Fade/slide [data-reveal] blocks in as they scroll into view. Skipped for
  // reduced-motion users and old browsers, where content simply shows.
  function attachScrollReveal() {
    const targets = document.querySelectorAll('[data-reveal]');
    if (!targets.length || !('IntersectionObserver' in window)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });

    targets.forEach(function (el) { observer.observe(el); });
    document.documentElement.classList.add('ms-reveal-ready');
  }

  function attachNavToggle() {
    const toggle = document.querySelector('[data-nav-toggle]');
    const nav = document.getElementById('makerspaceNav');
    if (!toggle || !nav) return;

    toggle.addEventListener('click', function () {
      const open = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    nav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', function () {
        nav.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
      });
    });
  }

  function isValidStudentEmail(email) {
    return /^[^\s@]+@stu\.powayusd\.com$/i.test(email);
  }

  function isValidSchoolId(schoolId) {
    return /^19\d{5}$/.test(schoolId);
  }

  function handleApiError(error, alertSelector, fallbackMessage) {
    const raw = (error && error.message) || fallbackMessage || 'Something went wrong.';
    if (error && error.code === 'NO_API') {
      showAlert(alertSelector, 'Shared makerspace server is not configured for this page yet. Hard-refresh (Ctrl+Shift+R / Cmd+Shift+R) and try again.', 'error');
      return;
    }
    if (isServerDownError(error) || /failed to fetch|networkerror|load failed|cannot reach|offline|waking/i.test(raw)) {
      showAlert(alertSelector, serverDownMessage(''), 'error');
      if (API_BASE) setApiStatus('waking', SERVER_DOWN_MESSAGE);
      return;
    }
    showAlert(alertSelector, raw, 'error');
  }

  function attachSignup() {
    const form = document.getElementById('signupForm');
    if (!form) return;

    form.addEventListener('submit', async function (event) {
      event.preventDefault();

      const data = new FormData(form);
      const name = (data.get('name') || '').toString().trim();
      const email = (data.get('email') || '').toString().trim();
      const schoolId = (data.get('schoolId') || '').toString().trim();
      const password = (data.get('password') || '').toString();

      if (!name || !email || !schoolId || !password) {
        showAlert('#signupAlert', 'Please complete every required field.', 'error');
        return;
      }

      if (!isValidStudentEmail(email) && email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
        showAlert('#signupAlert', 'Use a valid Poway school email ending in @stu.powayusd.com.', 'error');
        return;
      }

      if (!isValidSchoolId(schoolId)) {
        showAlert('#signupAlert', 'School ID must be 7 digits and start with 19.', 'error');
        return;
      }

      if (password.length < 4) {
        showAlert('#signupAlert', 'Password must be at least 4 characters.', 'error');
        return;
      }

      if (!API_BASE) {
        // Offline/local fallback: previous browser-only behavior
        const state = readState();
        if (state.users.some((user) => user.email.toLowerCase() === email.toLowerCase())) {
          showAlert('#signupAlert', 'An account with that email already exists.', 'error');
          return;
        }
        if (state.users.some((user) => (user.schoolId || '').toLowerCase() === schoolId.toLowerCase())) {
          showAlert('#signupAlert', 'That school ID is already in use.', 'error');
          return;
        }
        const user = {
          id: `user-${Date.now()}`,
          name,
          email,
          schoolId,
          password,
          role: email.toLowerCase() === ADMIN_EMAIL.toLowerCase() ? 'admin' : 'member'
        };
        state.users.push(user);
        state.session = { email: user.email, role: user.role, name: user.name };
        writeState(state);
        showAlert('#signupAlert', 'Account created on this device only (shared server offline). Redirecting...', 'success');
        setTimeout(() => { goTo(msUrl('/requests')); }, 700);
        return;
      }

      try {
        const data2 = await apiFetch('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({ name, email, schoolId, password })
        });
        setSessionToken(data2.token);
        applyApiPayload(data2);
        showAlert('#signupAlert', 'Account created. Redirecting to your request dashboard...', 'success');
        setTimeout(() => { goTo(msUrl('/requests')); }, 700);
      } catch (error) {
        handleApiError(error, '#signupAlert', 'Unable to create account.');
      }
    });
  }

  function attachSignin() {
    const form = document.getElementById('signinForm');
    if (!form) return;

    form.addEventListener('submit', async function (event) {
      event.preventDefault();

      const data = new FormData(form);
      const email = (data.get('email') || '').toString().trim();
      const password = (data.get('password') || '').toString().trim();

      if (!email) {
        showAlert('#signinAlert', 'Enter your school email.', 'error');
        return;
      }
      if (!password) {
        showAlert('#signinAlert', 'Enter your password.', 'error');
        return;
      }

      if (!isValidStudentEmail(email) && email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
        showAlert('#signinAlert', 'Use your Poway school email (ending in @stu.powayusd.com).', 'error');
        return;
      }

      if (!API_BASE) {
        const state = readState();
        const user = state.users.find(
          (item) => item.email.toLowerCase() === email.toLowerCase() && item.password === password
        );
        if (!user) {
          showAlert('#signinAlert', 'Incorrect email or password.', 'error');
          return;
        }
        state.session = { email: user.email, role: user.role, name: user.name };
        writeState(state);
        updateSignedInState();
        initializeWelcome();
        showAlert('#signinAlert', 'Welcome back! Redirecting...', 'success');
        setTimeout(() => { goTo(msUrl('/requests')); }, 600);
        return;
      }

      try {
        const result = await apiFetchWithRetry('/api/auth/signin', {
          method: 'POST',
          body: JSON.stringify({ email, password })
        }, 1);
        setSessionToken(result.token);
        applyApiPayload(result);
        updateSignedInState();
        initializeWelcome();
        showAlert('#signinAlert', 'Welcome back! Redirecting...', 'success');
        setTimeout(() => { goTo(msUrl('/requests')); }, 600);
      } catch (error) {
        handleApiError(error, '#signinAlert', 'Unable to sign in.');
      }
    });
  }

  function outOfStockByMaterial(state) {
    const inventory = (state.inventory || []).filter((item) => item && item.name);
    // Stocked = present in state AND not flagged out of stock by an admin.
    const stocked = new Set(
      inventory
        .filter((item) => item.inStock !== false)
        .map(inventoryKey)
    );
    // Known colors = defaults ∪ admin-added items, so a flagged-out custom
    // color shows up here too (catalog-only matching would miss it).
    const known = new Map();
    defaultInventory().forEach((entry) => known.set(inventoryKey(entry), entry));
    inventory.forEach((entry) => known.set(inventoryKey(entry), entry));
    const byMaterial = new Map();

    known.forEach((entry, key) => {
      if (stocked.has(key)) return;
      if (!byMaterial.has(entry.material)) byMaterial.set(entry.material, []);
      byMaterial.get(entry.material).push(inventoryDisplayName(entry.name, entry.material));
    });

    ALLOWED_MATERIALS.forEach((material) => {
      const anyStocked = inventory.some(
        (item) => item.material === material && item.inStock !== false
      );
      if (anyStocked) return;
      const listed = byMaterial.get(material) || [];
      if (!listed.length) byMaterial.set(material, ['All colors']);
    });

    return byMaterial;
  }

  function renderOutOfStockColors() {
    const panel = document.getElementById('outOfStockPanel');
    const list = document.getElementById('outOfStockList');
    const note = document.getElementById('outOfStockNote');
    if (!panel || !list) return;

    const byMaterial = outOfStockByMaterial(readState());
    const groups = [...byMaterial.entries()].filter(([, names]) => names && names.length);

    if (!groups.length) {
      panel.hidden = true;
      list.innerHTML = '';
      return;
    }

    panel.hidden = false;
    if (note && !note.dataset.defaultText) {
      note.dataset.defaultText = note.textContent.trim();
    }
    if (note && note.dataset.defaultText) {
      note.textContent = note.dataset.defaultText;
    }

    list.innerHTML = groups.map(([material, names]) => `
      <div class="out-of-stock-group">
        <span class="out-of-stock-material">${escapeHtml(material || '')}</span>
        ${names.map((name) => `<span class="out-of-stock-chip">${escapeHtml(name)}</span>`).join('')}
      </div>
    `).join('');
  }

  function inventoryForMaterial(state, material) {
    // Items flagged out of stock stay in state (so admins can toggle them
    // back) but disappear from the student color dropdown.
    return (state.inventory || []).filter(
      (item) => item && item.material === material && item.inStock !== false
    );
  }

  function populateColorOptions(material, selectedValue) {
    const select = document.getElementById('requestColor');
    const hint = document.getElementById('requestColorHint');
    if (!select) return;

    const state = readState();
    const items = inventoryForMaterial(state, material || select.dataset.material || '');
    const current = selectedValue != null ? selectedValue : select.value;

    select.innerHTML = '';
    if (!items.length) {
      const empty = document.createElement('option');
      empty.value = '';
      empty.textContent = 'No colors in stock for this material';
      select.appendChild(empty);
      select.disabled = true;
      if (hint) {
        hint.textContent = 'Staff haven’t added any inventory for this material yet. Ask a Makerspace admin.';
      }
      return;
    }

    select.disabled = false;
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choose a color in stock';
    select.appendChild(placeholder);

    items.forEach((item) => {
      const option = document.createElement('option');
      option.value = item.name;
      option.textContent = inventoryDisplayName(item.name, item.material);
      select.appendChild(option);
    });

    const stillValid = current && items.some((item) => item.name === current);
    select.value = stillValid ? current : '';
    if (hint) {
      hint.textContent = `Showing ${items.length} color${items.length === 1 ? '' : 's'} currently stocked for ${material || 'this material'}.`;
    }
  }

  function renderInventoryList() {
    const container = document.getElementById('inventoryList');
    if (!container) return;

    const state = readState();
    const allItems = state.inventory || [];
    const query = ((document.getElementById('inventorySearch') || {}).value || '').trim();
    const items = allItems.filter((item) => inventoryMatchesQuery(item, query));
    setListCount('inventoryCount', items.length, allItems.length, 'item');
    if (!allItems.length) {
      container.innerHTML = '<div class="makerspace-empty">No inventory yet. Add colors we stock so students can choose them.</div>';
      return;
    }
    if (!items.length) {
      container.innerHTML = '<div class="makerspace-empty">No inventory matches that search.</div>';
      return;
    }

    container.innerHTML = items.map((item) => {
      const inStock = item.inStock !== false;
      const label = escapeHtml(inventoryDisplayName(item.name, item.material) || 'Unnamed');
      return `
      <div class="inventory-item${inStock ? '' : ' is-out-of-stock'}">
        <div class="inventory-item-main">
          <strong>${label}</strong>
          <span class="makerspace-badge">${escapeHtml(item.material || '')}</span>
        </div>
        <label class="inventory-stock-toggle">
          <input type="checkbox" data-inventory-stock="${escapeHtml(item.id || '')}" ${inStock ? 'checked' : ''} aria-label="${label} stock status">
          <span class="inventory-stock-slider" aria-hidden="true"></span>
          <span class="inventory-stock-label">${inStock ? 'In stock' : 'Out of stock'}</span>
        </label>
      </div>`;
    }).join('');
  }

  function inventoryMatchesQuery(item, query) {
    if (!query) return true;
    const q = query.toLowerCase();
    const stockWords = item.inStock === false ? 'out of stock' : 'in stock';
    return [item.name, inventoryDisplayName(item.name, item.material), item.material, stockWords]
      .some((value) => (value || '').toString().toLowerCase().includes(q));
  }

  // "12 items" or "3 of 12 items" under a list's search box.
  function setListCount(elementId, shown, total, noun) {
    const el = document.getElementById(elementId);
    if (!el) return;
    const plural = total === 1 ? noun : `${noun}s`;
    el.textContent = shown === total ? `${total} ${plural}` : `${shown} of ${total} ${plural}`;
  }

  function memberMatchesQuery(user, query) {
    if (!query) return true;
    const q = query.toLowerCase();
    const fields = [
      user.name,
      user.email,
      user.schoolId,
      user.role
    ];
    return fields.some((value) => (value || '').toString().toLowerCase().includes(q));
  }

  let openMemberEmail = '';

  function isAdminActor() {
    const user = currentUser();
    return !!(user && user.role === 'admin');
  }

  function memberRequestHistory(state, email) {
    // Rejected requests are hidden everywhere, including member detail.
    return (state.requests || [])
      .filter((item) => item.email === email)
      .filter((item) => normalizeStatus(item.status) !== 'rejected');
  }

  function renderMemberRequestHistory(state, email) {
    const items = memberRequestHistory(state, email);
    if (!items.length) {
      return '<div class="makerspace-empty">No print requests on file for this member.</div>';
    }
    return `
      <div class="member-history">
        ${items.map((item) => {
          const status = item.status || 'Pending';
          return `
            <div class="member-history-item">
              <div class="member-history-main">
                <strong>${escapeHtml(item.projectName || 'Unnamed request')}</strong>
                <span class="makerspace-badge ${status.toLowerCase()}">${escapeHtml(status)}</span>
              </div>
              <div class="member-history-meta">
                <span>${escapeHtml(item.material || '')}</span>
                <span>${escapeHtml(item.color || item.dimensions || '')}</span>
                <span>${escapeHtml(item.fileName || '')}</span>
                <span>${escapeHtml(item.deadline || 'Flexible')}</span>
              </div>
              <p>${escapeHtml(item.description || 'No description provided.')}</p>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function memberSortRank(user, me) {
    if (me && user.email === me.email) return 0;
    return user.role === 'admin' ? 1 : 2;
  }

  function renderMemberList(query) {
    const container = document.getElementById('memberList');
    if (!container) return;

    if (!isAdminActor()) {
      container.innerHTML = '';
      return;
    }

    const state = readState();
    const me = currentUser();
    const queryText = (query || '').trim();
    // Everyone is listed (the box scrolls); search narrows it. Your own
    // account stays first, then admins, then members A–Z.
    const allUsers = state.users || [];
    const users = allUsers
      .filter((item) => memberMatchesQuery(item, queryText))
      .sort((a, b) => memberSortRank(a, me) - memberSortRank(b, me)
        || (a.name || '').localeCompare(b.name || ''));
    setListCount('memberCount', users.length, allUsers.length, 'member');

    if (!users.length) {
      container.innerHTML = queryText
        ? '<div class="makerspace-empty">No members match that search.</div>'
        : '<div class="makerspace-empty">No accounts yet.</div>';
      return;
    }

    const openForm = openMemberEmail
      ? document.querySelector(`[data-member-edit="${CSS.escape(openMemberEmail)}"]`)
      : null;
    const editSnapshot = openForm ? {
      email: (openForm.querySelector('[name="email"]') || {}).value || '',
      schoolId: (openForm.querySelector('[name="schoolId"]') || {}).value || '',
      password: (openForm.querySelector('[name="password"]') || {}).value || '',
      role: (openForm.querySelector('[name="role"]') || {}).value || 'member'
    } : null;

    container.innerHTML = users.map((item) => {
      const email = item.email || '';
      const isOpen = openMemberEmail && openMemberEmail.toLowerCase() === email.toLowerCase();
      const requestCount = memberRequestHistory(state, email).length;
      const emailVal = isOpen && editSnapshot ? editSnapshot.email : email;
      const schoolVal = isOpen && editSnapshot ? editSnapshot.schoolId : (item.schoolId || '');
      const passVal = isOpen && editSnapshot ? editSnapshot.password : (item.password || '');
      const roleVal = isOpen && editSnapshot ? editSnapshot.role : (item.role || 'member');
      return `
        <article class="member-card${isOpen ? ' is-open' : ''}" data-member-email="${escapeHtml(email)}">
          <div class="member-card-header">
            <h4>${escapeHtml(item.name || 'Unnamed')}</h4>
            <span class="makerspace-badge ${item.role === 'admin' ? 'approved' : ''}">${escapeHtml(item.role || 'member')}</span>
          </div>
          <dl class="member-details">
            <div>
              <dt>School ID</dt>
              <dd>${escapeHtml(item.schoolId || '—')}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>${escapeHtml(email || '—')}</dd>
            </div>
            <div>
              <dt>Password</dt>
              <dd>${item.password ? escapeHtml(item.password) : '••••••••'}</dd>
            </div>
            <div>
              <dt>Requests</dt>
              <dd>${requestCount}</dd>
            </div>
          </dl>
          <div class="member-card-actions">
            <button type="button" class="makerspace-link-button" data-member-toggle="${escapeHtml(email)}">
              ${isOpen ? 'Hide details' : 'View history & edit'}
            </button>
          </div>
          <div class="member-panel" ${isOpen ? '' : 'hidden'}>
            <h5>Print history</h5>
            ${renderMemberRequestHistory(state, email)}

            <h5>Edit account</h5>
            <form class="member-edit-form" data-member-edit="${escapeHtml(email)}">
              <div class="form-grid">
                <label class="field">
                  Email
                  <input type="email" name="email" value="${escapeHtml(emailVal)}" required pattern="^[^@\\s]+@stu\\.powayusd\\.com$" title="Use a Poway school email ending in @stu.powayusd.com">
                </label>
                <label class="field">
                  School ID
                  <input type="text" name="schoolId" value="${escapeHtml(schoolVal)}" required pattern="^19\\d{5}$" title="Enter a 7-digit ID starting with 19">
                </label>
                <label class="field">
                  Password
                  <input type="text" name="password" value="${escapeHtml(passVal)}" minlength="4" placeholder="Leave blank to keep current password">
                </label>
                <label class="field">
                  Role
                  <select name="role" required>
                    <option value="member" ${roleVal === 'member' ? 'selected' : ''}>Member</option>
                    <option value="admin" ${roleVal === 'admin' ? 'selected' : ''}>Admin</option>
                  </select>
                  <span class="field-hint">Admins can review requests, manage inventory, and edit members.</span>
                </label>
              </div>
              <div class="member-panel-alert alert" aria-live="polite"></div>
              <div class="form-actions">
                <button type="submit" class="makerspace-action-button">Save changes</button>
              </div>
            </form>

            <div class="member-danger">
              <p>Deleting removes this account from the site. Their old requests stay in admin history unless you remove them separately.</p>
              <button type="button" class="inventory-delete" data-member-delete="${escapeHtml(email)}">Delete account</button>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  function refreshMemberListFromSearch() {
    const input = document.getElementById('memberSearch');
    renderMemberList(input ? input.value.trim() : '');
  }

  function memberPanelAlert(deleteBtn, message, type) {
    const panel = deleteBtn.closest('.member-panel');
    const alertEl = panel ? panel.querySelector('.member-panel-alert') : null;
    if (!alertEl) return;
    alertEl.textContent = message;
    alertEl.className = `member-panel-alert alert show ${type || 'error'}`;
  }

  function attachMemberSearch() {
    const input = document.getElementById('memberSearch');
    if (!input) return;

    input.addEventListener('input', function () {
      renderMemberList(input.value.trim());
    });

    listenOnDocumentOnce('attachMemberSearch:click:1', 'click', async function (event) {
      if (!isAdminActor()) return;

      const toggle = event.target.closest('[data-member-toggle]');
      if (toggle) {
        const email = toggle.dataset.memberToggle || '';
        openMemberEmail = openMemberEmail.toLowerCase() === email.toLowerCase() ? '' : email;
        refreshMemberListFromSearch();
        return;
      }

      const deleteBtn = event.target.closest('[data-member-delete]');
      if (deleteBtn) {
        const email = (deleteBtn.dataset.memberDelete || '').toLowerCase();
        if (!email) return;

        if (email === ADMIN_EMAIL.toLowerCase()) {
          memberPanelAlert(deleteBtn, 'The primary admin account cannot be deleted.', 'error');
          return;
        }

        if (!window.confirm(`Delete account ${email}? This cannot be undone.`)) return;

        if (!API_BASE) {
          const state = readState();
          state.users = state.users.filter((item) => (item.email || '').toLowerCase() !== email);
          if (state.session && (state.session.email || '').toLowerCase() === email) {
            state.session = null;
          }
          if (openMemberEmail.toLowerCase() === email) openMemberEmail = '';
          writeState(state);
          updateSignedInState();
          refreshMemberListFromSearch();
          renderRequestLists();
          renderAdminRequests();
          return;
        }

        try {
          const result = await apiFetch(`/api/members/${encodeURIComponent(email)}`, { method: 'DELETE' });
          applyApiPayload(result);
          if (openMemberEmail.toLowerCase() === email) openMemberEmail = '';
          updateSignedInState();
          refreshMemberListFromSearch();
          renderRequestLists();
          renderAdminRequests();
        } catch (error) {
          memberPanelAlert(deleteBtn, (error && error.message) || 'Unable to delete account.', 'error');
        }
        return;
      }
    });

    listenOnDocumentOnce('attachMemberSearch:submit:1', 'submit', async function (event) {
      const form = event.target.closest('[data-member-edit]');
      if (!form) return;
      event.preventDefault();

      if (!isAdminActor()) return;

      const originalEmail = (form.dataset.memberEdit || '').toLowerCase();
      const data = new FormData(form);
      const email = (data.get('email') || '').toString().trim();
      const schoolId = (data.get('schoolId') || '').toString().trim();
      const password = (data.get('password') || '').toString();
      const role = (data.get('role') || '').toString().trim() === 'admin' ? 'admin' : 'member';

      const alertEl = form.querySelector('.member-panel-alert');
      const fail = (message) => {
        if (!alertEl) return;
        alertEl.textContent = message;
        alertEl.className = 'member-panel-alert alert show error';
      };
      const ok = (message) => {
        if (!alertEl) return;
        alertEl.textContent = message;
        alertEl.className = 'member-panel-alert alert show success';
      };

      if (!email || !schoolId) {
        fail('Email and school ID are required.');
        return;
      }
      // Empty password keeps the existing one (server ignores blank password).
      if (password && password.length < 4) {
        fail('Password must be at least 4 characters, or leave it blank to keep the current password.');
        return;
      }
      if (!isValidStudentEmail(email) && email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
        fail('Use a valid Poway school email ending in @stu.powayusd.com.');
        return;
      }
      if (!isValidSchoolId(schoolId)) {
        fail('School ID must be 7 digits and start with 19.');
        return;
      }

      if (!API_BASE) {
        const state = readState();
        const target = state.users.find((item) => (item.email || '').toLowerCase() === originalEmail);
        if (!target) {
          fail('Account not found. It may have been deleted.');
          return;
        }
        const emailTaken = state.users.some((item) => {
          const other = (item.email || '').toLowerCase();
          return other === email.toLowerCase() && other !== originalEmail;
        });
        if (emailTaken) {
          fail('Another account already uses that email.');
          return;
        }
        const idTaken = state.users.some((item) => {
          const otherId = (item.schoolId || '').toLowerCase();
          return otherId === schoolId.toLowerCase() && (item.email || '').toLowerCase() !== originalEmail;
        });
        if (idTaken) {
          fail('That school ID is already in use.');
          return;
        }
        target.email = email;
        target.schoolId = schoolId;
        if (password) target.password = password;
        target.role = originalEmail === ADMIN_EMAIL.toLowerCase() ? 'admin' : role;
        if (state.session && (state.session.email || '').toLowerCase() === originalEmail) {
          state.session.email = email;
          state.session.role = target.role;
        }
        state.requests = (state.requests || []).map((item) => {
          if ((item.email || '').toLowerCase() === originalEmail) return { ...item, email };
          return item;
        });
        state.chats = (state.chats || []).map((chat) => {
          const participants = (chat.participants || []).map((p) => {
            if ((p || '').toLowerCase() === originalEmail) return email;
            return p;
          });
          return {
            ...chat,
            participants: Array.from(new Set([...participants, email, ADMIN_EMAIL]))
          };
        });
        writeState(state);
        openMemberEmail = email;
        updateSignedInState();
        refreshMemberListFromSearch();
        renderRequestLists();
        renderAdminRequests();
        const roleNote = target.role === 'admin' ? ' Role updated to admin.' : ' Role updated to member.';
        ok(`Saved changes for ${email}.${roleNote}`);
        return;
      }

      try {
        const result = await apiFetch(`/api/members/${encodeURIComponent(originalEmail)}`, {
          method: 'PATCH',
          body: JSON.stringify({ email, schoolId, password, role })
        });
        applyApiPayload(result);
        openMemberEmail = email;
        updateSignedInState();
        refreshMemberListFromSearch();
        renderRequestLists();
        renderAdminRequests();
        const nextRole = result.user && result.user.role === 'admin' ? 'admin' : 'member';
        const roleNote = nextRole === role
          ? ''
          : role === 'admin'
            ? ' Role updated to admin.'
            : ' Role updated to member.';
        ok(`Saved changes for ${email}.${roleNote}`);
      } catch (error) {
        const message = (error && error.message) || 'Unable to save member changes.';
        if (error && (error.status === 404 || /account not found/i.test(message))) {
          // Stale browser cache or shared-server reset — resync from the API.
          await hydrateFromApi();
          refreshMemberListFromSearch();
          fail('Account not found on the shared server. The list was refreshed — pick an account that still exists.');
          return;
        }
        if (isServerDownError(error)) {
          await hydrateFromApi().catch(function () {});
          refreshMemberListFromSearch();
          fail(serverDownMessage('Member changes'));
          setApiStatus('waking', SERVER_DOWN_MESSAGE);
          return;
        }
        fail(message);
      }
    });
  }

  function refreshColorOptionsFromForm() {
    const materialSelect = document.getElementById('requestMaterial');
    populateColorOptions((materialSelect || {}).value || 'PLA');
    renderOutOfStockColors();
  }

  function attachInventorySearch() {
    const input = document.getElementById('inventorySearch');
    if (!input) return;
    input.addEventListener('input', renderInventoryList);
  }

  function attachInventoryForm() {
    const form = document.getElementById('inventoryForm');
    if (form) {
      form.addEventListener('submit', async function (event) {
        event.preventDefault();

        const actor = currentUser();
        if (!actor || actor.role !== 'admin') {
          showAlert('#inventoryAlert', 'Only admin accounts can update inventory.', 'error');
          return;
        }

        const data = new FormData(form);
        const material = (data.get('material') || '').toString().trim();
        const name = inventoryDisplayName((data.get('name') || '').toString(), material);

        if (!name || !material) {
          showAlert('#inventoryAlert', 'Enter a color/stock name and choose a material.', 'error');
          return;
        }

        if (!ALLOWED_MATERIALS.includes(material)) {
          showAlert('#inventoryAlert', 'Material must be PLA, PETG, or SILK+.', 'error');
          return;
        }

        // "PETG black" and a PETG "Black" are the same color.
        const newKey = inventoryKey({ name, material });
        if ((readState().inventory || []).some((item) => inventoryKey(item) === newKey)) {
          showAlert('#inventoryAlert', 'That color is already listed for this material.', 'error');
          return;
        }

        if (!API_BASE) {
          const state = readState();
          state.inventory = state.inventory || [];
          state.inventory.push({
            id: `inv-${Date.now()}`,
            name,
            material,
            createdBy: actor.email,
            createdAt: Date.now()
          });
          writeState(state);
          form.reset();
          renderInventoryList();
          refreshColorOptionsFromForm();
          const announce = await announceInventoryChange('added', { name, material }, actor);
          renderInventoryFeed();
          showAlert('#inventoryAlert', `Added ${name} to ${material} inventory on this device only (shared server offline). ${inventoryAnnounceLabel(announce)}`, announce && announce.ok ? 'success' : 'error');
          return;
        }

        try {
          const result = await apiFetch('/api/inventory', {
            method: 'POST',
            body: JSON.stringify({ name, material })
          });
          applyApiPayload(result);
          form.reset();
          renderInventoryList();
          refreshColorOptionsFromForm();
          const announce = await announceInventoryChange('added', { name, material }, actor);
          renderInventoryFeed();
          showAlert('#inventoryAlert', `Added ${name} to ${material} inventory. ${inventoryAnnounceLabel(announce)}`, announce && announce.ok ? 'success' : 'error');
        } catch (error) {
          handleApiError(error, '#inventoryAlert', 'Unable to add inventory.');
        }
      });
    }

    listenOnDocumentOnce('attachInventoryForm:change:1', 'change', async function (event) {
      const input = event.target.closest('[data-inventory-stock]');
      if (!input) return;

      const actor = currentUser();
      if (!actor || actor.role !== 'admin') {
        renderInventoryList();
        return;
      }

      const id = input.dataset.inventoryStock;
      if (!id) return;

      const inStock = input.checked;
      const action = inStock ? 'in' : 'out';
      const item = (readState().inventory || []).find((entry) => entry.id === id) || null;
      if (!item) {
        renderInventoryList();
        return;
      }

      if (!API_BASE) {
        item.inStock = inStock;
        writeState(readState());
        renderInventoryList();
        refreshColorOptionsFromForm();
        const announce = await announceInventoryChange(action, { name: item.name, material: item.material }, actor);
        renderInventoryFeed();
        showAlert('#inventoryAlert', `${inventoryDisplayName(item.name, item.material)} marked ${inStock ? 'in stock' : 'out of stock'} on this device only (shared server offline). ${inventoryAnnounceLabel(announce)}`, announce && announce.ok ? 'success' : 'error');
        return;
      }

      try {
        const result = await apiFetch(`/api/inventory/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ inStock })
        });
        applyApiPayload(result);
        renderInventoryList();
        refreshColorOptionsFromForm();
        const announce = await announceInventoryChange(action, { name: item.name, material: item.material }, actor);
        renderInventoryFeed();
        showAlert('#inventoryAlert', `${inventoryDisplayName(item.name, item.material)} marked ${inStock ? 'in stock' : 'out of stock'}. ${inventoryAnnounceLabel(announce)}`, announce && announce.ok ? 'success' : 'error');
      } catch (error) {
        // Rebuild from last-known state so the slider snaps back.
        renderInventoryList();
        handleApiError(error, '#inventoryAlert', 'Unable to update stock status.');
      }
    });
  }

  function isValidModelFile(fileName) {
    return /\.stl$/i.test(fileName) || /\.3mf$/i.test(fileName);
  }

  function attachRequestForm() {
    const form = document.getElementById('requestForm');
    if (!form) return;

    const materialSelect = document.getElementById('requestMaterial');
    if (materialSelect) {
      materialSelect.addEventListener('change', function () {
        populateColorOptions(materialSelect.value);
      });
    }

    form.addEventListener('submit', async function (event) {
      event.preventDefault();

      const user = currentUser();
      if (!user) {
        showAlert('#requestAlert', 'Please sign in before submitting a request.', 'error');
        return;
      }

      const data = new FormData(form);
      const file = data.get('file');
      const fileName = file && typeof file.name === 'string' ? file.name : '';
      const projectName = (data.get('projectName') || '').toString().trim();
      const material = (data.get('material') || '').toString().trim();
      const color = (data.get('color') || '').toString().trim();
      const description = (data.get('description') || '').toString().trim();
      const deadline = (data.get('deadline') || '').toString().trim();

      if (!projectName) {
        showAlert('#requestAlert', 'Please enter a project name.', 'error');
        return;
      }

      if (!ALLOWED_MATERIALS.includes(material)) {
        showAlert('#requestAlert', 'Choose PLA, PETG, or SILK+ — those are the only materials we stock.', 'error');
        return;
      }

      const state = readState();
      const stocked = inventoryForMaterial(state, material);
      if (!stocked.length) {
        showAlert('#requestAlert', `We don’t have ${material} inventory stocked right now. Pick another material or ask staff.`, 'error');
        return;
      }

      if (!color || !stocked.some((item) => item.name === color)) {
        showAlert('#requestAlert', 'Choose a color from the list stocked for your selected material.', 'error');
        return;
      }

      if (!description) {
        showAlert('#requestAlert', 'Please describe the part. Include dimensions here only if they aren’t clear from the model file.', 'error');
        return;
      }

      if (!file || !fileName) {
        showAlert('#requestAlert', 'Please upload your 3D model file (STL or 3MF).', 'error');
        return;
      }
      if (!isValidModelFile(fileName)) {
        showAlert('#requestAlert', 'File must be an STL (.stl) or 3MF (.3mf).', 'error');
        return;
      }
      if (file.size > MAX_MODEL_BYTES) {
        showAlert('#requestAlert', 'Model files must be 20 MB or smaller.', 'error');
        return;
      }

      if (!API_BASE) {
        const request = {
          id: `request-${Date.now()}`,
          name: user.name,
          email: user.email,
          projectName,
          material,
          color,
          dimensions: 'See uploaded file',
          description,
          deadline: deadline || 'Flexible',
          fileName,
          status: 'Pending',
          createdAt: Date.now()
        };
        state.requests.unshift(request);
        writeState(state);
        form.reset();
        refreshColorOptionsFromForm();
        renderRequestLists();
        renderAdminRequests();
        showAlert('#requestAlert', 'Request saved on this device only (shared server offline). Start the makerspace API to sync across computers.', 'success');
        return;
      }

      try {
        const result = await apiFetch('/api/requests', {
          method: 'POST',
          body: JSON.stringify({
            projectName,
            material,
            color,
            description,
            deadline: deadline || 'Flexible',
            fileName
          })
        });
        applyApiPayload(result);
        const requestId = result.request && result.request.id;
        showAlert('#requestAlert', 'Uploading your model file…', 'success');
        const upload = requestId ? await uploadModelFile(requestId, file) : { ok: false, error: 'Missing request id.' };
        form.reset();
        refreshColorOptionsFromForm();
        renderRequestLists();
        renderAdminRequests();
        if (upload.ok) {
          showAlert('#requestAlert', 'Your request has been submitted. An admin will accept or decline it — check the Requests page.', 'success');
        } else {
          // The request row exists; only the file is missing, so say exactly that.
          showAlert('#requestAlert', `Your request was submitted, but the model file didn’t upload (${upload.error}). Bring the file to the makerspace or submit again.`, 'error');
        }
      } catch (error) {
        handleApiError(error, '#requestAlert', 'Unable to submit print request.');
      }
    });
  }

  function attachSignout() {
    listenOnDocumentOnce('attachSignout:click:1', 'click', async function (event) {
      const button = event.target.closest('[data-signout]');
      if (!button) return;
      event.preventDefault();
      await clearSession();
      goTo(msUrl('/signout'));
    });
  }

  function isUserTyping() {
    const el = document.activeElement;
    if (!el || el === document.body) return false;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    if (el.isContentEditable) return true;
    return false;
  }

  // ---------- Model file upload + admin preview ----------

  async function uploadModelFile(requestId, file) {
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, MODEL_UPLOAD_TIMEOUT_MS);
    try {
      const res = await fetch(`${API_BASE}/api/requests/${encodeURIComponent(requestId)}/file`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${sessionToken()}`,
          'Content-Type': 'application/octet-stream',
          'X-File-Name': encodeURIComponent(file.name)
        },
        body: file,
        signal: controller.signal
      });
      if (res.ok) return { ok: true };
      const data = await res.json().catch(function () { return {}; });
      return { ok: false, error: data.error || `server returned ${res.status}` };
    } catch (error) {
      console.warn('Model file upload failed.', error);
      return { ok: false, error: 'network error' };
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchModelFile(requestId) {
    let res;
    try {
      res = await fetch(`${API_BASE}/api/requests/${encodeURIComponent(requestId)}/file`, {
        headers: { Authorization: `Bearer ${sessionToken()}` }
      });
    } catch (error) {
      throw new Error(SERVER_DOWN_MESSAGE);
    }
    if (!res.ok) {
      const data = await res.json().catch(function () { return {}; });
      throw new Error(data.error || `Could not load the file (status ${res.status}).`);
    }
    return res.arrayBuffer();
  }

  // One <dialog> outside the request lists, so the 10s list rebuild never
  // tears down an open viewer.
  let modelDialog = null;
  let modelViewer = null;
  let modelDownloadUrl = '';

  function ensureModelDialog() {
    if (modelDialog) return modelDialog;
    modelDialog = document.createElement('dialog');
    modelDialog.className = 'model-preview-dialog';
    modelDialog.innerHTML = `
      <div class="model-preview-header">
        <div>
          <h3 class="model-preview-title"></h3>
          <span class="model-preview-meta"></span>
        </div>
        <div class="model-preview-tools">
          <a class="makerspace-link-button model-preview-download" hidden>Download</a>
          <button type="button" class="makerspace-action-button" data-model-preview-close>Close</button>
        </div>
      </div>
      <div class="model-preview-stage"></div>
      <p class="model-preview-status" aria-live="polite"></p>
      <p class="request-hint">Drag to rotate · scroll to zoom · right-drag to pan</p>
    `;
    document.body.appendChild(modelDialog);
    modelDialog.addEventListener('close', resetModelDialog);
    modelDialog.addEventListener('click', function (event) {
      if (event.target.closest('[data-model-preview-close]') || event.target === modelDialog) {
        modelDialog.close();
      }
    });
    return modelDialog;
  }

  function resetModelDialog() {
    if (modelViewer) modelViewer.dispose();
    modelViewer = null;
    if (modelDownloadUrl) URL.revokeObjectURL(modelDownloadUrl);
    modelDownloadUrl = '';
  }

  async function openModelPreview(requestId) {
    const request = (readState().requests || []).find((item) => item.id === requestId);
    if (!request) return;
    const dialog = ensureModelDialog();
    resetModelDialog();
    const stage = dialog.querySelector('.model-preview-stage');
    const status = dialog.querySelector('.model-preview-status');
    const download = dialog.querySelector('.model-preview-download');
    const meta = dialog.querySelector('.model-preview-meta');
    const fileName = request.fileName || 'model.stl';
    dialog.querySelector('.model-preview-title').textContent = request.projectName || 'Print request';
    meta.textContent = fileName;
    stage.innerHTML = '';
    download.hidden = true;
    status.textContent = 'Loading model…';
    status.classList.remove('is-error');
    if (!dialog.open) dialog.showModal();

    try {
      if (!window.MakerspaceModelPreview) throw new Error(`Viewer script missing — hard-refresh (?v=${CACHE_BUST}).`);
      const buffer = await fetchModelFile(requestId);
      modelDownloadUrl = URL.createObjectURL(new Blob([buffer]));
      download.href = modelDownloadUrl;
      download.download = fileName;
      download.hidden = false;
      const viewer = await window.MakerspaceModelPreview.render(stage, buffer, fileName);
      // The admin may have closed the dialog while the model loaded.
      if (!dialog.open) {
        viewer.dispose();
        return;
      }
      modelViewer = viewer;
      meta.textContent = `${fileName} · ${viewer.sizeLabel}`;
      status.textContent = '';
    } catch (error) {
      status.textContent = (error && error.message) || 'Unable to preview this file.';
      status.classList.add('is-error');
    }
  }

  function attachModelPreview() {
    listenOnDocumentOnce('attachModelPreview:click:1', 'click', function (event) {
      const button = event.target.closest('[data-model-preview]');
      if (!button) return;
      const user = currentUser();
      if (!user || user.role !== 'admin') return;
      openModelPreview(button.dataset.requestId);
    });
  }

  function attachAdminActions() {
    listenOnDocumentOnce('attachAdminActions:click:1', 'click', async function (event) {
      const target = event.target.closest('[data-action]');
      if (!target) return;

      const action = target.dataset.action;
      const requestId = target.dataset.requestId;
      if (!requestId) return;

      const user = currentUser();
      if (!user || user.role !== 'admin') return;

      if (!API_BASE) {
        const state = readState();
        const request = state.requests.find((item) => item.id === requestId);
        if (!request) return;

        const normalized = normalizeStatus(request.status);

        if (action === 'accept' || action === 'approve') {
          if (normalized !== 'pending') return;
          request.status = 'Approved';
        } else if (action === 'complete') {
          // Merged action: finishes the request from either open state.
          if (normalized !== 'pending' && normalized !== 'approved') return;
          request.status = 'Completed';
        } else if (action === 'close') {
          if (normalized !== 'pending' && normalized !== 'approved') return;
          request.status = 'Closed';
        } else if (action === 'reject') {
          if (normalized !== 'pending' && normalized !== 'approved') return;
          request.status = 'Rejected';
        } else {
          return;
        }

        writeState(state);
        renderAdminRequests();
        renderRequestLists();
        return;
      }

      try {
        const result = await apiFetch(`/api/requests/${encodeURIComponent(requestId)}/status`, {
          method: 'POST',
          body: JSON.stringify({ action })
        });
        applyApiPayload(result);
        renderAdminRequests();
        renderRequestLists();
      } catch (error) {
        console.warn('Status update failed', error);
        const msg = isServerDownError(error)
          ? serverDownMessage('Request status change')
          : ((error && error.message) || 'Unable to update request status.');
        showAlert('#requestAlert', msg, 'error');
        if (isServerDownError(error)) setApiStatus('waking', SERVER_DOWN_MESSAGE);
        await hydrateFromApi().catch(function () {});
        renderAdminRequests();
        renderRequestLists();
      }
    });
  }

  function attachAdminCreateForm() {
    const form = document.getElementById('adminCreateForm');
    if (!form) return;

    form.addEventListener('submit', async function (event) {
      event.preventDefault();

      const actor = currentUser();
      if (!actor || actor.role !== 'admin') {
        showAlert('#adminCreateAlert', 'Only admin accounts can create other admins.', 'error');
        return;
      }

      const data = new FormData(form);
      const name = (data.get('name') || '').toString().trim();
      const email = (data.get('email') || '').toString().trim();
      const schoolId = (data.get('schoolId') || '').toString().trim();
      const password = (data.get('password') || '').toString();

      if (!name || !email || !schoolId || !password) {
        showAlert('#adminCreateAlert', 'Please complete every required field.', 'error');
        return;
      }

      if (!isValidStudentEmail(email) && email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
        showAlert('#adminCreateAlert', 'Use a valid Poway school email ending in @stu.powayusd.com.', 'error');
        return;
      }

      if (!isValidSchoolId(schoolId)) {
        showAlert('#adminCreateAlert', 'School ID must be 7 digits and start with 19.', 'error');
        return;
      }

      if (password.length < 4) {
        showAlert('#adminCreateAlert', 'Password must be at least 4 characters.', 'error');
        return;
      }

      if (!API_BASE) {
        const state = readState();
        if (state.users.some((user) => user.email.toLowerCase() === email.toLowerCase())) {
          showAlert('#adminCreateAlert', 'An account with that email already exists.', 'error');
          return;
        }
        if (state.users.some((user) => (user.schoolId || '').toLowerCase() === schoolId.toLowerCase())) {
          showAlert('#adminCreateAlert', 'That school ID is already in use.', 'error');
          return;
        }
        const newAdmin = {
          id: `admin-${Date.now()}`,
          name,
          email,
          schoolId,
          password,
          role: 'admin',
          createdBy: actor.email
        };
        state.users.push(newAdmin);
        writeState(state);
        form.reset();
        showAlert('#adminCreateAlert', `Admin account created on this device only (shared server offline) for ${name}.`, 'success');
        renderMemberList((document.getElementById('memberSearch') || {}).value || '');
        return;
      }

      try {
        const result = await apiFetch('/api/members', {
          method: 'POST',
          body: JSON.stringify({ name, email, schoolId, password })
        });
        applyApiPayload(result);
        form.reset();
        showAlert('#adminCreateAlert', `Admin account created for ${name}. They can sign in with ${email}.`, 'success');
        renderMemberList((document.getElementById('memberSearch') || {}).value || '');
      } catch (error) {
        handleApiError(error, '#adminCreateAlert', 'Unable to create admin account.');
      }
    });
  }

  function initializeWelcome() {
    const user = currentUser();
    const welcome = document.getElementById('welcomeUser');
    if (!welcome) return;
    welcome.textContent = user ? `Welcome back, ${user.name}` : 'Sign in to start printing';
  }

  // renderAll rebuilds lists/forms, so never run it mid-keystroke. When a
  // hydrate lands while the user is typing, remember the render and do it as
  // soon as they stop (focusout or the next recovery tick).
  let owesRender = false;

  function safeRenderAll() {
    if (isUserTyping()) {
      owesRender = true;
      return;
    }
    owesRender = false;
    renderAll();
  }

  function renderAll() {
    updateSignedInState();
    initializeWelcome();
    renderRequestLists();
    renderAdminRequests();
    renderInventoryList();
    renderMemberList((document.getElementById('memberSearch') || {}).value || '');
    populateColorOptions('PLA');
    renderOutOfStockColors();
    renderInventoryFeed();
  }

  // Wires up whatever is on the current page. Runs on first load and again
  // after each client-side page swap; document listeners register once.
  function attachPageHandlers() {
    attachScrollReveal();
    attachSignup();
    attachSignin();
    attachRequestForm();
    attachSignout();
    attachAdminActions();
    attachModelPreview();
    attachAdminCreateForm();
    attachInventoryForm();
    attachMemberSearch();
    attachInventorySearch();
    attachApiStatusHandlers();
  }

  async function init() {
    attachNavToggle();
    attachPageHandlers();
    window.addEventListener('makerspace:page-swapped', function () {
      attachPageHandlers();
      renderAll();
    });

    // Paint immediately from cache, then hydrate makerspace API state.
    renderAll();

    // Arm recovery BEFORE the first hydrate: a cold Render start takes
    // 30-60s (longer than API_TIMEOUT_MS), so the first attempt may still be
    // in flight — or already failed — and Home/Sign in must self-heal too.
    recoverApiState();
    setInterval(recoverApiState, 15000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      recoverApiState();
      // Tab back → pull fresh state right away (stock/out-of-stock may have
      // changed while hidden). recoverApiState no-ops while healthy, so
      // hydrate explicitly here.
      if (apiHealthy) {
        hydrateFromApi().then(function (ok) { if (ok) safeRenderAll(); });
      }
    });

    // Optimistic wake banner: if the first hydrate hasn't resolved quickly,
    // tell students the server is waking instead of showing a silent page.
    // hydrateFromApi replaces it with the real outcome (ok/blocked) when done.
    const wakeTimer = setTimeout(function () {
      if (!apiHealthy && !apiStatusKind) {
        setApiStatus('waking', `${SERVER_DOWN_MESSAGE} ${SERVER_DOWN_HINT}`);
      }
    }, 4000);

    await hydrateFromApi();
    clearTimeout(wakeTimer);
    safeRenderAll();

    // A render deferred by typing (hydrate landed mid-keystroke) runs when
    // the user leaves a field.
    document.addEventListener('focusout', function () {
      if (!owesRender) return;
      setTimeout(function () {
        if (owesRender && !isUserTyping()) safeRenderAll();
      }, 150);
    });

    // Light poll for makerspace API state + stock feed.
    // Checks the current page each tick: client-side swaps change it.
    if (API_BASE || microblogChat()) {
      setInterval(async function () {
        const hasRequestUi = !!(document.getElementById('requestList') || document.getElementById('adminRequestList'));
        const hasInventoryFeed = !!document.getElementById('inventoryFeed');
        if (!hasRequestUi && !hasInventoryFeed) return;
        // Fetch state even while the user is typing (only DOM rebuilds wait —
        // otherwise a student focused in an input blocked retries forever).
        if (API_BASE) {
          const ok = await hydrateFromApi();
          if (ok) safeRenderAll();
        }
        if (hasInventoryFeed && !isUserTyping()) renderInventoryFeed();
      }, 10000);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
