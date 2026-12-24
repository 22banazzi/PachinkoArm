function createFiringControls({ request, isReady, onAuthExpired, onBusy = () => {} }) {
    const byId = (id) => document.getElementById(id);
    const mode = byId('input-mode');
    const slider = byId('power');
    const handle = byId('handle');
    const fire = byId('fire');
    const calibrate = byId('calibrate');
    const queueMode = byId('queue-mode');
    const list = byId('queue-list');
    const resume = byId('resume-queue');
    const stop = byId('stop-queue');
    const clear = byId('clear-queue');
    const status = byId('status');
    const sweep = 110;
    const queue = [];
    let limits = null;
    let handleTurn = 0;
    let drag = null;
    let busy = false;
    let running = false;
    let stopRequested = false;

    function report(message, state = '') {
        status.textContent = message;
        status.dataset.state = state;
    }

    function render() {
        const handleMode = mode.value === 'handle';
        const power = handleMode ? Math.round(100 * handleTurn / sweep) : Number(slider.value);
        const inputDisabled = !isReady() || (busy && !(running && queueMode.checked));
        byId('slider-panel').hidden = handleMode;
        byId('handle-panel').hidden = !handleMode;
        byId('value').textContent = power;
        slider.style.setProperty('--fill', `${slider.value}%`);
        handle.style.setProperty('--turn', `${handleTurn}deg`);
        handle.setAttribute('aria-valuenow', power);
        if (limits) {
            const angle = limits.min_angle + (limits.max_angle - limits.min_angle) * power / 100;
            byId('angle').textContent = `${Number(angle.toFixed(2))}° stroke`;
        }
        slider.disabled = inputDisabled;
        handle.disabled = inputDisabled;
        fire.disabled = inputDisabled;
        fire.textContent = queueMode.checked ? 'Add shot' : 'Fire';
        calibrate.disabled = busy || !isReady();
        mode.disabled = busy && !running;
        queueMode.disabled = busy;
        resume.hidden = busy || !queue.length;
        resume.disabled = !isReady();
        clear.disabled = busy || !queue.length;
        stop.hidden = !running;
        stop.disabled = stopRequested;
    }

    function renderQueue() {
        list.replaceChildren();
        queue.forEach((power, index) => {
            const item = document.createElement('li');
            const label = document.createElement('span');
            label.textContent = `${power}% power`;
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'small-button';
            remove.textContent = 'Remove';
            remove.setAttribute('aria-label', `Remove shot ${index + 1} at ${power}% power`);
            remove.disabled = busy;
            remove.addEventListener('click', () => {
                if (busy) return;
                queue.splice(index, 1);
                renderQueue();
            });
            item.append(label, remove);
            list.append(item);
        });
        byId('queue-empty').hidden = queue.length > 0;
        render();
    }

    async function perform(work) {
        if (busy || !isReady()) return;
        busy = true;
        onBusy(true);
        renderQueue();
        try {
            await work();
        } catch (error) {
            if (error.status === 401) onAuthExpired();
            report(error.message || 'Unable to reach the controller.', 'error');
        } finally {
            running = stopRequested = busy = false;
            onBusy(false);
            renderQueue();
        }
    }

    function submit(power) {
        if (!isReady() || (busy && !(running && queueMode.checked))) return;
        if (queueMode.checked) {
            const start = !busy && queue.length === 0;
            queue.push(power);
            renderQueue();
            if (start) drainQueue();
            else if (!running) report(`Queue paused · ${queue.length} pending`);
        } else {
            perform(async () => {
                report(`Firing at ${power}% power…`, 'busy');
                const result = await request('fire', { power });
                report(`Cycle complete · ${result.duration.toFixed(2)} s`, 'success');
            });
        }
    }

    function resetHandle() {
        drag = null;
        handleTurn = 0;
        handle.classList.remove('dragging');
        render();
    }

    function pointerAngle(event) {
        const bounds = handle.getBoundingClientRect();
        const x = event.clientX - bounds.left - bounds.width / 2;
        const y = event.clientY - bounds.top - bounds.height / 2;
        return Math.hypot(x, y) < 12 ? null : Math.atan2(y, x) * 180 / Math.PI;
    }

    handle.addEventListener('pointerdown', (event) => {
        if (handle.disabled || !event.isPrimary || event.button !== 0) return;
        drag = { id: event.pointerId, angle: pointerAngle(event) };
        handle.setPointerCapture(event.pointerId);
        handle.classList.add('dragging');
    });
    handle.addEventListener('pointermove', (event) => {
        if (!drag || drag.id !== event.pointerId) return;
        const angle = pointerAngle(event);
        if (angle === null) return;
        if (drag.angle !== null) {
            const delta = (angle - drag.angle + 540) % 360 - 180;
            handleTurn = Math.max(0, Math.min(sweep, handleTurn + delta));
        }
        drag.angle = angle;
        render();
    });
    handle.addEventListener('pointerup', (event) => {
        if (!drag || drag.id !== event.pointerId) return;
        const power = Math.round(100 * handleTurn / sweep);
        resetHandle();
        if (power > 0) submit(power);
    });
    for (const eventName of ['pointercancel', 'lostpointercapture']) {
        handle.addEventListener(eventName, (event) => {
            if (drag?.id === event.pointerId) resetHandle();
        });
    }
    handle.addEventListener('keydown', (event) => {
        const adjustments = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 };
        if (event.key in adjustments) {
            event.preventDefault();
            handleTurn = Math.max(0, Math.min(sweep, handleTurn + adjustments[event.key] * sweep / 100));
            render();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            resetHandle();
        } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (event.repeat) return;
            const power = Math.round(100 * handleTurn / sweep);
            resetHandle();
            if (power > 0) submit(power);
        }
    });

    mode.addEventListener('change', resetHandle);
    queueMode.addEventListener('change', resetHandle);
    slider.addEventListener('input', render);
    fire.addEventListener('click', () => submit(Number(slider.value)));
    calibrate.addEventListener('click', () => perform(async () => {
        report('Referencing mechanical stop…', 'busy');
        const result = await request('calibrate', {});
        report(`Calibration complete · ${result.duration.toFixed(2)} s`, 'success');
    }));
    clear.addEventListener('click', () => {
        queue.length = 0;
        renderQueue();
    });
    stop.addEventListener('click', () => {
        stopRequested = true;
        stop.disabled = true;
        report('Stopping after the current shot…', 'busy');
    });
    function drainQueue() {
        return perform(async () => {
            running = true;
            let completed = 0;
            while (queue.length && !stopRequested && isReady()) {
                const power = queue.shift();
                renderQueue();
                report(`Firing queued shot at ${power}% power…`, 'busy');
                try {
                    await request('fire', { power });
                } catch (error) {
                    if ([400, 401, 403, 409].includes(error.status)) queue.unshift(power);
                    else error.message = `Shot ${completed + 1} could not be confirmed. Check the arm before resuming.`;
                    throw error;
                }
                completed++;
            }
            report(queue.length ? `Queue paused · ${queue.length} remaining` : `Queue complete · ${completed} shots`, 'success');
        });
    }

    resume.addEventListener('click', drainQueue);

    renderQueue();
    return { render, report, setLimits(value) { limits = value; render(); } };
}
