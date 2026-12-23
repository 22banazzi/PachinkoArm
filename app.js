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
let token = null;
let limits = null;
let busy = false;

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
    fire.disabled = busy || !token;
    calibrate.disabled = busy || !token;
}

async function api(path, data) {
    const url = new URL(config.apiBase);
    if (url.protocol !== 'https:') throw new Error('An HTTPS controller address is required.');
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(new URL(`/api/remote/${path}`, url), {
        method: 'POST', headers, body: JSON.stringify(data),
        credentials: 'omit', cache: 'no-store'
    });
    const result = await response.json();
    if (!response.ok) {
        const error = new Error(result.error || 'Controller request failed.');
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
    if (!config.apiBase) return;
    signIn.disabled = true;
    showStatus(loginStatus, 'Connecting to the controller…', 'busy');
    try {
        const result = await api('login', { password: loginForm.password.value });
        token = result.token;
        limits = result;
        loginForm.reset();
        loginPanel.hidden = true;
        controlPanel.hidden = false;
        signOut.hidden = false;
        document.getElementById('control-note').hidden = false;
        updatePower();
        showStatus(status, 'Ready to fire', '');
    } catch (error) {
        showStatus(loginStatus, error.message, 'error');
    } finally {
        signIn.disabled = false;
    }
});

slider.addEventListener('input', updatePower);
async function runMotion(action, data, button, label) {
    if (busy || !token) return;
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
