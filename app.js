const config = window.pachinkoConfig;
const loginPanel = document.getElementById('login-panel');
const controlPanel = document.getElementById('control-panel');
const loginForm = document.getElementById('login-form');
const loginStatus = document.getElementById('login-status');
const signIn = document.getElementById('sign-in');
const signOut = document.getElementById('sign-out');
const connection = document.getElementById('connection');
const publishedAddress = 'https://raw.githubusercontent.com/22banazzi/PachinkoArm/main/controller.json';
let token = null;
let busy = false;
let connected = false;
let signingIn = false;

function showStatus(element, text, state) {
    element.textContent = text;
    element.dataset.state = state;
}

const controls = createFiringControls({
    request: api,
    isReady: () => connected && Boolean(token),
    onAuthExpired: () => showLogin('Session expired. Please sign in again.'),
    onBusy: (active) => { busy = active; signOut.disabled = active; }
});

function updateControls() {
    controls.render();
    signIn.disabled = signingIn || !config.apiBase;
}

const retry = document.getElementById('retry-connection');
let checking = false;
let nextCheck;

async function fetchStatusJson(url) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
        const response = await fetch(url, {
            credentials: 'omit', cache: 'no-store', signal: controller.signal
        });
        if (!response.ok) throw new Error('Connection check failed.');
        return await response.json();
    } finally {
        clearTimeout(timeout);
    }
}

async function probe(address) {
    const url = new URL(address);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.trycloudflare.com')) {
        throw new Error('Invalid controller address.');
    }
    const result = await fetchStatusJson(new URL('/api/remote/status', url));
    if (result.connected !== true) throw new Error('Controller offline.');
    return url.origin;
}

async function discoverController() {
    const sources = [new URL('controller.json', document.baseURI), new URL(publishedAddress)];
    return Promise.any(sources.map(async source => {
        source.searchParams.set('t', Date.now());
        const { apiBase } = await fetchStatusJson(source);
        return probe(apiBase);
    }));
}

async function checkConnection() {
    if (checking) return;
    checking = true;
    clearTimeout(nextCheck);
    retry.disabled = true;
    try {
        // A working address needs no GitHub lookup. Only replace it with a verified one.
        const address = await probe(config.apiBase).catch(discoverController);
        if (address !== config.apiBase) {
            config.apiBase = address;
            if (token || signingIn) showLogin('Controller address changed. Please sign in again.');
        }
        connected = true;
    } catch {
        connected = false;
    } finally {
        checking = false;
        retry.disabled = false;
        retry.hidden = connected;
        const text = connected ? 'Server connected' : 'Server disconnected';
        if (connection.textContent !== text) connection.textContent = text;
        connection.dataset.state = connected ? 'online' : 'offline';
        updateControls();
        nextCheck = setTimeout(checkConnection, 5000);
    }
}

retry.addEventListener('click', checkConnection);

async function api(path, data) {
    const url = new URL(config.apiBase);
    if (url.protocol !== 'https:') throw new Error('An HTTPS controller address is required.');
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(new URL(`/api/remote/${path}`, url), {
        method: 'POST', headers, body: JSON.stringify(data),
        credentials: 'omit', cache: 'no-store',
        signal: path === 'login' ? AbortSignal.timeout(8000) : undefined
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(result.error || (response.status >= 500
            ? 'Controller server unavailable. Start app.py and try again.'
            : 'Controller request failed.'));
        error.status = response.status;
        throw error;
    }
    return result;
}

function showLogin(message = '') {
    token = null;
    loginPanel.hidden = false;
    controlPanel.hidden = true;
    signOut.hidden = true;
    document.getElementById('control-note').hidden = true;
    showStatus(loginStatus, message, message ? 'error' : '');
    updateControls();
}

loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!config.apiBase || signingIn) return;
    const loginAddress = config.apiBase;
    signingIn = true;
    updateControls();
    showStatus(loginStatus, 'Connecting to the controller…', 'busy');
    try {
        const result = await api('login', { password: loginForm.password.value });
        if (loginAddress !== config.apiBase) {
            showLogin('Controller address changed. Please sign in again.');
            return;
        }
        token = result.token;
        controls.setLimits(result);
        connected = true;
        connection.textContent = 'Server connected';
        connection.dataset.state = 'online';
        loginForm.reset();
        loginPanel.hidden = true;
        controlPanel.hidden = false;
        signOut.hidden = false;
        document.getElementById('control-note').hidden = false;
        updateControls();
        controls.report('Ready to fire');
    } catch (error) {
        const message = error instanceof TypeError || error.name === 'TimeoutError'
            ? 'Unable to connect. Start app.py and try again.' : error.message;
        showStatus(loginStatus, message, 'error');
    } finally {
        signingIn = false;
        updateControls();
    }
});

signOut.addEventListener('click', async () => {
    if (busy) return;
    try { await api('logout', {}); } finally { showLogin(); }
});

if (!config.apiBase) {
    signIn.disabled = true;
    showStatus(loginStatus, 'The remote controller address has not been configured.', 'error');
}
updateControls();
checkConnection();
