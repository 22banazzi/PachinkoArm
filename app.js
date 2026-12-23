const config = window.pachinkoConfig;
const loginPanel = document.getElementById('login-panel');
const controlPanel = document.getElementById('control-panel');
const loginForm = document.getElementById('login-form');
const loginStatus = document.getElementById('login-status');
const signIn = document.getElementById('sign-in');
const signOut = document.getElementById('sign-out');
const slider = document.getElementById('power');
const fire = document.getElementById('fire');
const calibrate = document.getElementById('calibrate');
const status = document.getElementById('status');
const connection = document.getElementById('connection');
const publishedAddress = 'https://raw.githubusercontent.com/22banazzi/PachinkoArm/main/controller.json';
let token = null;
let limits = null;
let busy = false;
let connected = false;
let signingIn = false;

function showStatus(element, text, state) {
    element.textContent = text;
    element.dataset.state = state;
}

function updatePower() {
    const power = Number(slider.value);
    slider.style.setProperty('--fill', `${power}%`);
    document.getElementById('value').textContent = power;
    if (limits) {
        const angle = limits.min_angle + (limits.max_angle - limits.min_angle) * power / 100;
        document.getElementById('angle').textContent = `${Number(angle.toFixed(2))}° stroke`;
    }
    slider.setAttribute('aria-valuetext', `${power} percent`);
    fire.disabled = busy || !token || !connected;
    calibrate.disabled = busy || !token || !connected;
    signIn.disabled = signingIn || !config.apiBase;
}

async function checkConnection() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
        if (!connected) {
            try {
                const update = await fetch(`${publishedAddress}?t=${Math.floor(Date.now() / 10000)}`, {
                    cache: 'no-store', signal: controller.signal
                });
                if (update.ok) {
                    const latest = new URL((await update.json()).apiBase);
                    if (latest.protocol === 'https:' && latest.hostname.endsWith('.trycloudflare.com') && latest.origin !== config.apiBase) {
                        const wasSignedIn = Boolean(token) || signingIn;
                        config.apiBase = latest.origin;
                        if (wasSignedIn) showLogin('Controller address changed. Please sign in again.');
                        else showStatus(loginStatus, '', '');
                    }
                }
            } catch {
                // Retain the last known address if the published address file is unavailable.
            }
        }
        if (!config.apiBase) throw new Error('No controller address');
        const url = new URL('/api/remote/status', config.apiBase);
        if (url.protocol !== 'https:') throw new Error('HTTPS required');
        const response = await fetch(url, { credentials: 'omit', cache: 'no-store', signal: controller.signal });
        const result = response.ok ? await response.json() : {};
        connected = result.connected === true;
    } catch {
        connected = false;
    } finally {
        clearTimeout(timeout);
        const text = connected ? 'Server connected' : 'Server disconnected';
        if (connection.textContent !== text) connection.textContent = text;
        connection.dataset.state = connected ? 'online' : 'offline';
        updatePower();
        setTimeout(checkConnection, 5000);
    }
}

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
    updatePower();
}

loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!config.apiBase || signingIn) return;
    const loginAddress = config.apiBase;
    signingIn = true;
    updatePower();
    showStatus(loginStatus, 'Connecting to the controller…', 'busy');
    try {
        const result = await api('login', { password: loginForm.password.value });
        if (loginAddress !== config.apiBase) {
            showLogin('Controller address changed. Please sign in again.');
            return;
        }
        token = result.token;
        limits = result;
        connected = true;
        connection.textContent = 'Server connected';
        connection.dataset.state = 'online';
        loginForm.reset();
        loginPanel.hidden = true;
        controlPanel.hidden = false;
        signOut.hidden = false;
        document.getElementById('control-note').hidden = false;
        updatePower();
        showStatus(status, 'Ready to fire', '');
    } catch (error) {
        const message = error instanceof TypeError || error.name === 'TimeoutError'
            ? 'Unable to connect. Start app.py and try again.' : error.message;
        showStatus(loginStatus, message, 'error');
    } finally {
        signingIn = false;
        updatePower();
    }
});

slider.addEventListener('input', updatePower);
async function runMotion(action, data, button, label) {
    if (busy || !token || !connected) return;
    busy = true;
    slider.disabled = true;
    signOut.disabled = true;
    button.textContent = action === 'fire' ? 'Firing…' : 'Calibrating…';
    updatePower();
    showStatus(status, action === 'fire' ? 'Movement in progress' : 'Referencing mechanical stop', 'busy');
    try {
        const result = await api(action, data);
        showStatus(status, `${label} complete · ${result.duration.toFixed(2)} s`, 'success');
    } catch (error) {
        if (error.status === 401) showLogin('Session expired. Please sign in again.');
        else showStatus(status, error.message, 'error');
    } finally {
        busy = false;
        slider.disabled = false;
        signOut.disabled = false;
        button.textContent = action === 'fire' ? 'Fire' : 'Calibrate';
        updatePower();
    }
}

fire.addEventListener('click', () => runMotion('fire', { power: Number(slider.value) }, fire, 'Cycle'));
calibrate.addEventListener('click', () => runMotion('calibrate', {}, calibrate, 'Calibration'));

signOut.addEventListener('click', async () => {
    if (busy) return;
    try { await api('logout', {}); } finally { showLogin(); }
});

if (!config.apiBase) {
    signIn.disabled = true;
    showStatus(loginStatus, 'The remote controller address has not been configured.', 'error');
}
updatePower();
checkConnection();
