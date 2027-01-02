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
    request: async (path, data) => {
        const result = await api(path, data);
        if (result.remaining !== undefined && game) {
            game.remaining = result.remaining;
            renderGame();
        }
        return result;
    },
    isReady: () => connected && Boolean(token) && !updating && (!playing || game?.remaining > 0),
    onAuthExpired: () => showLogin('Session expired. Please sign in again.'),
    onBusy: (active) => { busy = active; signOut.disabled = active; free.disabled = challenge.disabled = active; }
});

function updateControls() {
    controls.render();
    signIn.disabled = signingIn || !connected;
}

const retry = document.getElementById('retry-connection');
let checking = false;
let initialCheck = true;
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
    const latest = new URL(publishedAddress);
    latest.searchParams.set('t', Date.now());
    try {
        const { apiBase } = await fetchStatusJson(latest);
        return await probe(apiBase);
    } catch {
        const fallback = new URL('controller.json', document.baseURI);
        fallback.searchParams.set('t', Date.now());
        const { apiBase } = await fetchStatusJson(fallback);
        return probe(apiBase);
    }
}

async function checkConnection() {
    if (checking) return;
    checking = true;
    clearTimeout(nextCheck);
    retry.disabled = true;
    try {
        // Refresh the published address on startup and after a failed probe.
        const address = initialCheck
            ? await discoverController().catch(() => probe(config.apiBase))
            : await probe(config.apiBase).catch(discoverController);
        initialCheck = false;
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
    game = null;
    playing = false;
    renderGame();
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
        boards.forEach(board => board.replaceChildren());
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

const free = document.getElementById('free');
const challenge = document.getElementById('challenge');
const start = document.getElementById('start-game');
const score = document.getElementById('score-game');
const remaining = document.getElementById('remaining');
const boards = document.querySelectorAll('#leaders ol');
let playing = false;
let updating = false;
let game = null;
let player = '';

function renderGame() {
    free.setAttribute('aria-pressed', !playing);
    challenge.setAttribute('aria-pressed', playing);
    document.getElementById('game').hidden = !playing;
    start.hidden = Boolean(game);
    score.hidden = game?.remaining !== 0;
    if (game) remaining.textContent = (game.mode === 'random' ? 'Random' : 'Regular') + ' · ' + game.initials + ' · ' + game.remaining + ' balls remaining';
    controlPanel.classList.toggle('challenge', playing);
    controlPanel.classList.toggle('waiting', playing && !game?.remaining);
    controls.render();
}

async function updateGame(data) {
    if (updating || busy) return;
    updating = true;
    free.disabled = challenge.disabled = signOut.disabled = true;
    try {
        const result = await api('challenge', data);
        game = result.game;
        if (game) {
            player = game.initials;
            const mode = document.getElementById('input-mode');
            mode.value = game.mode === 'random' ? 'random' : 'slider';
            mode.dispatchEvent(new Event('change'));
        }
        playing = true;
        if (data.score !== undefined) {
            remaining.textContent = player + ' · ' + data.score + ' jackpots';
            score.reset();
        } else if (!game) {
            remaining.textContent = 'Score as many jackpots as you can with 20 balls.';
        }
        for (const mode of ['regular', 'random']) {
            const board = document.getElementById(mode + '-leaders');
            board.replaceChildren(...result.leaders[mode].map(([name, points]) => {
                const entry = document.createElement('li');
                entry.textContent = name + ' · ' + points;
                return entry;
            }));
        }
    } catch (error) {
        if (error.status === 401) showLogin(error.message);
        else controls.report(error.message, 'error');
    } finally {
        updating = false;
        free.disabled = challenge.disabled = signOut.disabled = false;
        renderGame();
    }
}

challenge.onclick = () => updateGame({});
free.onclick = () => {
    if (game) {
        controls.report('Finish your challenge first.', 'error');
        return;
    }
    playing = false;
    renderGame();
};
start.onsubmit = event => {
    event.preventDefault();
    updateGame({ initials: start.initials.value, mode: start["shooting-mode"].value });
};
score.onsubmit = event => {
    event.preventDefault();
    updateGame({ score: score.jackpots.valueAsNumber });
};

if (!config.apiBase) {
    signIn.disabled = true;
    showStatus(loginStatus, 'The remote controller address has not been configured.', 'error');
}
updateControls();
checkConnection();
