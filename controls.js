function createFiringControls({ request, isReady, onAuthExpired, onBusy = () => {} }) {
    const byId = (id) => document.getElementById(id);
    const mode = byId('input-mode');
    const slider = byId('power');
    const handle = byId('handle');
    const meterButton = byId('meter-button');
    const meterTrack = byId('meter-track');
    const fire = byId('fire');
    const roll = byId('roll');
    const calibrate = byId('calibrate');
    const queueMode = byId('queue-mode');
    const list = byId('queue-list');
    const resume = byId('resume-queue');
    const stop = byId('stop-queue');
    const clear = byId('clear-queue');
    const status = byId('status');
    const handleRest = 20;
    const sweep = 110 - handleRest;
    const meterHalfCycle = 1100; // milliseconds from 0% to 100%
    const queue = [];
    let limits = null;
    let handleTurn = 0;
    let drag = null;
    let meterPower = 0;
    let meterHold = null;
    let meterFrame = null;
    let busy = false;
    let running = false;
    let stopRequested = false;
    let cleared = false;
    let sliderHold = null;
    let randomPower = null;

    function report(message, state = '') {
        status.textContent = message;
        status.dataset.state = state;
    }

    function canSubmit() {
        return isReady() && !stopRequested && (!busy || (running && queueMode.checked && !sliderHold));
    }

    function render() {
        const handleMode = mode.value === 'handle';
        const meterMode = mode.value === 'meter';
        const handlePower = Math.round(100 * handleTurn / sweep);
        const randomMode = mode.value === 'random';
        const powers = { random: randomPower, handle: handlePower, meter: meterPower, slider: Number(slider.value) };
        const power = powers[mode.value];
        if (!isReady()) sliderHold = null;
        const inputDisabled = !canSubmit();
        byId('slider-panel').hidden = mode.value !== 'slider';
        roll.hidden = !randomMode;
        roll.disabled = inputDisabled;
        roll.textContent = queueMode.checked ? 'Roll and queue · 55–100%' : 'Roll and fire · 55–100%';
        byId('power-reading').hidden = power === null;
        byId('handle-panel').hidden = !handleMode;
        byId('meter-panel').hidden = !meterMode;
        byId('value').textContent = power;
        slider.style.setProperty('--fill', `${slider.value}%`);
        handle.style.setProperty('--turn', `${handleRest + handleTurn}deg`);
        handle.setAttribute('aria-valuenow', handlePower);
        meterTrack.style.setProperty('--meter-power', `${meterPower}%`);
        meterTrack.setAttribute('aria-valuenow', meterPower);
        meterButton.textContent = meterHold ? (queueMode.checked ? 'Release to add shot' : 'Release to fire') : 'Hold to set power';
        if (limits && power !== null) {
            const angle = limits.min_angle + (limits.max_angle - limits.min_angle) * power / 100;
            byId('angle').textContent = `${Number(angle.toFixed(2))}° stroke`;
        }
        slider.disabled = inputDisabled;
        handle.disabled = inputDisabled;
        fire.disabled = inputDisabled && !sliderHold;
        meterButton.disabled = inputDisabled;
        fire.textContent = sliderHold ? 'Release to stop' : 'Hold to fire';
        calibrate.hidden = randomMode;
        byId('shot-queue').hidden = randomMode && !running && !queue.length;
        calibrate.disabled = busy || !isReady();
        mode.disabled = busy && (!running || !queueMode.checked || Boolean(sliderHold));
        queueMode.disabled = busy;
        resume.hidden = busy || !queue.length;
        resume.disabled = !isReady();
        clear.disabled = cleared || (!running && !queue.length);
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
            sliderHold = null;
            running = stopRequested = cleared = busy = false;
            onBusy(false);
            renderQueue();
        }
    }

    function submit(power) {
        if (!canSubmit()) return;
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

    roll.addEventListener('click', () => {
        if (!canSubmit()) return;
        randomPower = 55 + Math.floor(Math.random() * 46);
        render();
        submit(randomPower);
    });

    function startSlider(input) {
        if (sliderHold || !canSubmit()) return;
        sliderHold = input;
        if (!queueMode.checked) {
            drainQueue();
            return;
        }
        queue.push(Number(slider.value));
        if (!busy && queue.length === 1) drainQueue();
        else renderQueue();
    }

    function releaseSlider() {
        if (!sliderHold) return;
        sliderHold = null;
        render();
    }

    fire.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0 || fire.disabled) return;
        fire.setPointerCapture(event.pointerId);
        startSlider({ pointerId: event.pointerId });
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        fire.addEventListener(name, event => {
            if (sliderHold?.pointerId === event.pointerId) releaseSlider();
        });
    }
    fire.addEventListener('keydown', event => {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        if (!event.repeat) startSlider({ key: event.key });
    });
    fire.addEventListener('keyup', event => {
        if (sliderHold?.key === event.key) {
            event.preventDefault();
            releaseSlider();
        }
    });
    fire.addEventListener('click', event => {
        if (event.detail === 0 && !sliderHold) submit(Number(slider.value));
    });
    fire.addEventListener('blur', releaseSlider);
    window.addEventListener('blur', releaseSlider);
    window.addEventListener('pagehide', releaseSlider);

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

    function animateMeter(now) {
        if (!meterHold) return;
        if (meterButton.disabled || mode.value !== 'meter') {
            cancelMeter();
            return;
        }
        const phase = Math.max(0, now - meterHold.start) % (2 * meterHalfCycle) / meterHalfCycle;
        meterPower = Math.round(100 * (1 - Math.abs(phase - 1)));
        render();
        meterFrame = requestAnimationFrame(animateMeter);
    }

    function startMeter(input) {
        if (meterHold || meterButton.disabled) return;
        meterHold = { ...input, start: performance.now() };
        meterPower = 0;
        render();
        meterFrame = requestAnimationFrame(animateMeter);
    }

    function endMeter(fireShot) {
        if (!meterHold) return;
        cancelAnimationFrame(meterFrame);
        meterHold = null;
        meterFrame = null;
        if (!fireShot) meterPower = 0;
        render();
        if (fireShot) submit(meterPower);
    }

    function cancelMeter() {
        endMeter(false);
    }

    meterButton.addEventListener('pointerdown', (event) => {
        if (!event.isPrimary || event.button !== 0 || meterHold || meterButton.disabled) return;
        meterButton.setPointerCapture(event.pointerId);
        startMeter({ pointerId: event.pointerId });
    });
    meterButton.addEventListener('pointerup', (event) => {
        if (meterHold?.pointerId === event.pointerId) endMeter(!meterButton.disabled);
    });
    for (const eventName of ['pointercancel', 'lostpointercapture']) {
        meterButton.addEventListener(eventName, (event) => {
            if (meterHold?.pointerId === event.pointerId) cancelMeter();
        });
    }
    meterButton.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') cancelMeter();
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        if (!event.repeat) startMeter({ key: event.key });
    });
    meterButton.addEventListener('keyup', (event) => {
        if (meterHold?.key === event.key) {
            event.preventDefault();
            endMeter(!meterButton.disabled);
        }
    });
    meterButton.addEventListener('blur', cancelMeter);
    window.addEventListener('blur', cancelMeter);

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

    function resetInput() {
        sliderHold = null;
        randomPower = null;
        cancelMeter();
        meterPower = 0;
        resetHandle();
    }

    mode.addEventListener('change', resetInput);
    queueMode.addEventListener('change', resetInput);
    slider.addEventListener('input', render);
    calibrate.addEventListener('click', () => perform(async () => {
        report('Referencing mechanical stop…', 'busy');
        const result = await request('calibrate', {});
        report(`Calibration complete · ${result.duration.toFixed(2)} s`, 'success');
    }));
    clear.addEventListener('click', () => {
        if (clear.disabled) return;
        cleared = stopRequested = running;
        queue.length = 0;
        resetInput();
        renderQueue();
        report(running ? 'Queue cleared · Finishing current shot…' : 'Queue cleared.', running ? 'busy' : 'success');
    });
    stop.addEventListener('click', () => {
        stopRequested = true;
        sliderHold = null;
        render();
        report('Stopping after the current shot…', 'busy');
    });
    function drainQueue() {
        return perform(async () => {
            running = true;
            const useQueue = queueMode.checked || !sliderHold;
            let completed = 0;
            while ((sliderHold || (useQueue && queue.length)) && !stopRequested && isReady()) {
                const queued = useQueue && queue.length > 0;
                const power = queued ? queue.shift() : Number(slider.value);
                renderQueue();
                report(`Firing at ${power}% power…`, 'busy');
                try {
                    await request('fire', { power });
                } catch (error) {
                    if ([400, 401, 403, 409].includes(error.status)) {
                        if (queued && !cleared) queue.unshift(power);
                    } else {
                        error.message = `Shot ${completed + 1} could not be confirmed. Check the arm before resuming.`;
                    }
                    throw error;
                }
                completed++;
            }
            if (cleared) report('Queue cleared · Current shot finished.', 'success');
            else if (useQueue && queue.length) report(`Queue paused · ${queue.length} remaining`);
            else report(`Firing complete · ${completed} ${completed === 1 ? 'shot' : 'shots'}`, 'success');
        });
    }

    resume.addEventListener('click', drainQueue);

    renderQueue();
    return { render, report, setLimits(value) { limits = value; render(); } };
}
