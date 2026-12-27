function createFiringControls({ request, isReady, onAuthExpired, onBusy = () => {} }) {
    const byId = (id) => document.getElementById(id);
    const mode = byId('input-mode');
    const slider = byId('power');
    const handle = byId('handle');
    const meterButton = byId('meter-button');
    const meterTrack = byId('meter-track');
    const fire = byId('fire');
    const calibrate = byId('calibrate');
    const status = byId('status');
    const handleRest = 20;
    const sweep = 110 - handleRest;
    const meterHalfCycle = 1100; // milliseconds from 0% to 100%
    let limits = null;
    let handleTurn = 0;
    let drag = null;
    let meterPower = 0;
    let meterHold = null;
    let meterFrame = null;
    let busy = false;
    let sliderHold = null;
    let randomPower = null;

    function report(message, state = '') {
        status.textContent = message;
        status.dataset.state = state;
    }

    function canSubmit() {
        return isReady() && !busy;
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
        const holdMode = randomMode || mode.value === 'slider';
        byId('slider-panel').hidden = !holdMode;
        slider.hidden = randomMode;
        byId('slider-panel').querySelector('.scale').hidden = randomMode;
        byId('power-reading').hidden = power === null;
        byId('handle-panel').hidden = !handleMode;
        byId('meter-panel').hidden = !meterMode;
        byId('value').textContent = power;
        slider.style.setProperty('--fill', `${slider.value}%`);
        handle.style.setProperty('--turn', `${handleRest + handleTurn}deg`);
        handle.setAttribute('aria-valuenow', handlePower);
        meterTrack.style.setProperty('--meter-power', `${meterPower}%`);
        meterTrack.setAttribute('aria-valuenow', meterPower);
        meterButton.textContent = meterHold ? 'Release to fire' : 'Hold to set power';
        if (limits && power !== null) {
            const angle = limits.min_angle + (limits.max_angle - limits.min_angle) * power / 100;
            byId('angle').textContent = `${Number(angle.toFixed(2))}° stroke`;
        }
        slider.disabled = inputDisabled;
        handle.disabled = inputDisabled;
        fire.disabled = inputDisabled && !sliderHold;
        meterButton.disabled = inputDisabled;
        fire.textContent = sliderHold ? 'Release to stop' : randomMode ? 'Hold to fire · 55–100%' : 'Hold to fire';
        calibrate.hidden = randomMode;
        calibrate.disabled = busy || !isReady();
        mode.disabled = busy;
    }

    async function perform(work) {
        if (busy || !isReady()) return;
        busy = true;
        onBusy(true);
        render();
        try {
            await work();
        } catch (error) {
            if (error.status === 401) onAuthExpired();
            report(error.message || 'Unable to reach the controller.', 'error');
        } finally {
            sliderHold = null;
            busy = false;
            onBusy(false);
            render();
        }
    }

    function submit(power) {
        if (!canSubmit()) return;
        perform(async () => {
            report(`Firing at ${power}% power…`, 'busy');
            const result = await request('fire', { power });
            report(`Cycle complete · ${result.duration.toFixed(2)} s`, 'success');
        });
    }

    function shotPower() {
        if (mode.value !== 'random') return Number(slider.value);
        randomPower = 55 + Math.floor(Math.random() * 46);
        return randomPower;
    }

    function startSlider(input) {
        if (sliderHold || !canSubmit()) return;
        sliderHold = input;
        perform(async () => {
            let completed = 0;
            while (sliderHold && isReady()) {
                const power = shotPower();
                render();
                report(`Firing at ${power}% power…`, 'busy');
                await request('fire', { power });
                completed++;
            }
            report(`Firing complete · ${completed} ${completed === 1 ? 'shot' : 'shots'}`, 'success');
        });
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
        if (event.detail === 0 && !sliderHold) submit(shotPower());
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

    mode.addEventListener('change', () => {
        resetInput();
        render();
    });
    slider.addEventListener('input', render);
    calibrate.addEventListener('click', () => perform(async () => {
        report('Referencing mechanical stop…', 'busy');
        const result = await request('calibrate', {});
        report(`Calibration complete · ${result.duration.toFixed(2)} s`, 'success');
    }));
    render();
    return { render, report, setLimits(value) { limits = value; render(); } };
}
