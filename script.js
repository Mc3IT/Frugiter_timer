/* ============================================================================
   Frugiter timer — Logica applicativa (Timer, Pomodoro, Cronometro,
   Acquario ASCII interattivo, Fullscreen Zen e Dock Musicale)
   File: script.js
   ============================================================================ */
'use strict';

(() => {
  /* --------------------------------------------------------------------------
     Utilities
     -------------------------------------------------------------------------- */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const BASE_TITLE = 'Frugiter timer';

  const pad2 = (n) => String(Math.max(0, Math.floor(n))).padStart(2, '0');

  const formatDuration = (totalSec) => {
    const clamped = Math.max(0, Math.floor(totalSec));
    const h = Math.floor(clamped / 3600);
    const m = Math.floor((clamped % 3600) / 60);
    const s = clamped % 60;
    return h > 0 ? `${pad2(h)}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
  };

  const formatShortTime = (sec) => {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${pad2(s)}`;
  };

  const normalizeHMS = (hRaw, mRaw, sRaw) => {
    const h = Math.max(0, Math.floor(Number(hRaw) || 0));
    const m = Math.max(0, Math.floor(Number(mRaw) || 0));
    const s = Math.max(0, Math.floor(Number(sRaw) || 0));
    const total = Math.min(99 * 3600 + 59 * 60 + 59, h * 3600 + m * 60 + s);
    return {
      total,
      h: Math.floor(total / 3600),
      m: Math.floor((total % 3600) / 60),
      s: total % 60,
    };
  };

  let toastTimer = null;
  const showToast = (msg, duration = 2600) => {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-visible'), duration);
  };

  /* --------------------------------------------------------------------------
     1. Split-Flap FlipCard Controller (cancella animazioni in corso su reset)
     -------------------------------------------------------------------------- */
  class FlipCard {
    constructor(element, initialValue = '00') {
      this.el = element;
      this.topSpan = element.querySelector('.flap-top span');
      this.bottomSpan = element.querySelector('.flap-bottom span');
      this.leafTopSpan = element.querySelector('.flip-leaf-top span');
      this.leafBottomSpan = element.querySelector('.flip-leaf-bottom span');
      this.value = '';
      this.animTimer = null;
      this.setImmediate(initialValue);
    }

    cancelAnimation() {
      if (this.animTimer !== null) {
        clearTimeout(this.animTimer);
        this.animTimer = null;
      }
      this.el.classList.remove('is-flipping');
    }

    setImmediate(val) {
      const next = String(val).padStart(2, '0');
      this.cancelAnimation();
      this.topSpan.textContent = next;
      this.bottomSpan.textContent = next;
      this.leafTopSpan.textContent = next;
      this.leafBottomSpan.textContent = next;
      this.value = next;
    }

    setValue(val, immediate = false) {
      const next = String(val).padStart(2, '0');
      if (immediate) {
        this.setImmediate(next);
        return;
      }
      // Esce subito se la cifra non è cambiata (anche se l'animazione precedente è ancora in corso)
      if (next === this.value) return;

      const prev = this.value;
      this.cancelAnimation();

      this.topSpan.textContent = next;
      this.bottomSpan.textContent = prev;
      this.leafTopSpan.textContent = prev;
      this.leafBottomSpan.textContent = next;

      // Force reflow so rapid consecutive flips restart cleanly
      void this.el.offsetWidth;
      this.el.classList.add('is-flipping');
      this.value = next;

      this.animTimer = setTimeout(() => {
        this.el.classList.remove('is-flipping');
        this.topSpan.textContent = next;
        this.bottomSpan.textContent = next;
        this.leafTopSpan.textContent = next;
        this.leafBottomSpan.textContent = next;
        this.animTimer = null;
      }, 530);
    }
  }

  const clockWrap = $('#clockWrap');
  const hhCard = new FlipCard($('#hhCard'), '00');
  const mmCard = new FlipCard($('#mmCard'), '25');
  const ssCard = new FlipCard($('#ssCard'), '00');
  const centiBadge = $('#centiBadge');
  const progressShell = $('#progressShell');
  const progressFill = $('#progressFill');

  let lastClockKey = '';

  const renderClock = (totalSec, immediate = false) => {
    const safe = Math.max(0, Math.floor(totalSec));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    const clockKey = `${h}:${m}:${s}`;

    if (immediate || clockKey !== lastClockKey) {
      lastClockKey = clockKey;
      clockWrap.classList.toggle('has-hours', h > 0);
      hhCard.setValue(pad2(h), immediate);
      mmCard.setValue(pad2(m), immediate);
      ssCard.setValue(pad2(s), immediate);
    }

    const running =
      (state.mode === 'pomodoro' && state.pomo.running) ||
      (state.mode === 'timer' && state.timer.running) ||
      (state.mode === 'stopwatch' && state.sw.running);

    const nextTitle = running ? `${formatDuration(safe)} • ${BASE_TITLE}` : BASE_TITLE;
    if (document.title !== nextTitle) {
      document.title = nextTitle;
    }
  };

  /* --------------------------------------------------------------------------
     2. Chime audio notification (Web Audio API)
     -------------------------------------------------------------------------- */
  let chimeEnabled = true;
  let sharedAudioCtx = null;

  const getAudioCtx = () => {
    if (!sharedAudioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) sharedAudioCtx = new AC();
    }
    if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  };

  const playChime = () => {
    if (!chimeEnabled) return;
    const ctx = getAudioCtx();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // Aqua C-major chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.11 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.9);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.95);
    });
  };

  /* --------------------------------------------------------------------------
     3. Core App State: Pomodoro, Timer, Cronometro
     -------------------------------------------------------------------------- */
  const state = {
    mode: 'pomodoro',
    pomo: {
      phase: 'focus', // 'focus' | 'short' | 'long'
      running: false,
      endTime: 0,
      remainingSec: 25 * 60,
      totalSec: 25 * 60,
      cycles: 0,
      durations: { focus: 25 * 60, short: 5 * 60, long: 15 * 60 },
      intervalId: null,
    },
    timer: {
      running: false,
      endTime: 0,
      remainingSec: 10 * 60,
      totalSec: 10 * 60,
      intervalId: null,
    },
    sw: {
      running: false,
      startTime: 0,
      elapsedMs: 0,
      rafId: null,
      laps: [],
    },
  };

  const setTransportUI = (running) => {
    $('#playIcon').classList.toggle('is-hidden', running);
    $('#pauseIcon').classList.toggle('is-hidden', !running);
    $('#startPauseLabel').textContent = running ? 'Pausa' : 'Avvia';
    $('#statusBadge').textContent = running
      ? state.mode === 'pomodoro'
        ? state.pomo.phase === 'focus'
          ? 'Focus in corso'
          : 'Pausa in corso'
        : state.mode === 'timer'
        ? 'Timer attivo'
        : 'Cronometro attivo'
      : 'Pronto';
  };

  const updateProgress = (remaining, total) => {
    if (total <= 0) {
      progressFill.style.width = '0%';
      return;
    }
    const pct = Math.max(0, Math.min(100, ((total - remaining) / total) * 100));
    progressFill.style.width = `${pct.toFixed(2)}%`;
  };

  /* ---- Pomodoro ---- */
  const stopPomoLoop = () => {
    if (state.pomo.intervalId !== null) {
      clearInterval(state.pomo.intervalId);
      state.pomo.intervalId = null;
    }
    state.pomo.running = false;
  };

  const loadPomoPhase = (phase, autoStart = false, immediate = true) => {
    stopPomoLoop();
    state.pomo.phase = phase;
    document.body.dataset.phase = phase;

    $$('.phase-pill').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.phase === phase);
    });

    const dur = state.pomo.durations[phase];
    state.pomo.totalSec = dur;
    state.pomo.remainingSec = dur;

    if (state.mode === 'pomodoro') {
      renderClock(dur, immediate);
      updateProgress(dur, dur);
      setTransportUI(false);
    }

    if (autoStart) startPomo();
  };

  const startPomo = () => {
    if (state.pomo.running) return;
    if (state.pomo.remainingSec <= 0) {
      state.pomo.remainingSec = state.pomo.durations[state.pomo.phase];
      state.pomo.totalSec = state.pomo.remainingSec;
    }
    state.pomo.running = true;
    state.pomo.endTime = Date.now() + state.pomo.remainingSec * 1000;
    setTransportUI(true);

    const tick = () => {
      const rem = Math.max(0, Math.ceil((state.pomo.endTime - Date.now()) / 1000));
      state.pomo.remainingSec = rem;
      if (state.mode === 'pomodoro') {
        renderClock(rem, false);
        updateProgress(rem, state.pomo.totalSec);
      }
      if (rem <= 0) {
        stopPomoLoop();
        playChime();
        if (state.pomo.phase === 'focus') {
          state.pomo.cycles += 1;
          $('#cycleCounter').textContent = `Cicli: ${state.pomo.cycles}`;
          const nextPhase = state.pomo.cycles % 4 === 0 ? 'long' : 'short';
          showToast(nextPhase === 'long' ? 'Focus completato! Pausa lunga.' : 'Focus completato! Pausa breve.');
          loadPomoPhase(nextPhase, $('#pomoAutoNext').checked, false);
        } else {
          showToast('Pausa terminata! Pronti per il Focus.');
          loadPomoPhase('focus', $('#pomoAutoNext').checked, false);
        }
      }
    };

    tick();
    state.pomo.intervalId = setInterval(tick, 250);
  };

  const pausePomo = () => {
    if (!state.pomo.running) return;
    state.pomo.remainingSec = Math.max(0, Math.ceil((state.pomo.endTime - Date.now()) / 1000));
    stopPomoLoop();
    setTransportUI(false);
    document.title = BASE_TITLE;
  };

  const resetPomo = () => {
    loadPomoPhase(state.pomo.phase, false, true);
    document.title = BASE_TITLE;
  };

  const syncPomoDurations = () => {
    const f = Math.min(180, Math.max(1, Math.floor(Number($('#pomoFocusMin').value) || 25)));
    const s = Math.min(60, Math.max(1, Math.floor(Number($('#pomoShortMin').value) || 5)));
    const l = Math.min(90, Math.max(1, Math.floor(Number($('#pomoLongMin').value) || 15)));
    $('#pomoFocusMin').value = f;
    $('#pomoShortMin').value = s;
    $('#pomoLongMin').value = l;
    state.pomo.durations = { focus: f * 60, short: s * 60, long: l * 60 };
    if (!state.pomo.running && state.mode === 'pomodoro') {
      loadPomoPhase(state.pomo.phase, false, true);
    }
  };

  /* ---- Timer (con normalizzazione completa H:M:S e reset pulito oltre l'ora) ---- */
  const stopTimerLoop = () => {
    if (state.timer.intervalId !== null) {
      clearInterval(state.timer.intervalId);
      state.timer.intervalId = null;
    }
    state.timer.running = false;
  };

  const applyTimerFromInputs = (silent = false) => {
    const { total, h, m, s } = normalizeHMS(
      $('#timerHours').value,
      $('#timerMinutes').value,
      $('#timerSeconds').value
    );
    $('#timerHours').value = h;
    $('#timerMinutes').value = m;
    $('#timerSeconds').value = s;

    stopTimerLoop();
    state.timer.totalSec = total;
    state.timer.remainingSec = total;
    if (state.mode === 'timer') {
      renderClock(total, true);
      updateProgress(total, total);
      setTransportUI(false);
    }
    if (!silent && total > 0) {
      showToast(`Timer impostato su ${formatDuration(total)}`);
    }
  };

  const startTimer = () => {
    if (state.timer.running) return;

    if (state.timer.remainingSec <= 0) {
      applyTimerFromInputs(true);
    }
    if (state.timer.remainingSec <= 0) {
      showToast('Imposta una durata maggiore di 0 secondi.');
      return;
    }

    state.timer.running = true;
    state.timer.endTime = Date.now() + state.timer.remainingSec * 1000;
    setTransportUI(true);

    const tick = () => {
      const rem = Math.max(0, Math.ceil((state.timer.endTime - Date.now()) / 1000));
      state.timer.remainingSec = rem;
      if (state.mode === 'timer') {
        renderClock(rem, false);
        updateProgress(rem, state.timer.totalSec);
      }
      if (rem <= 0) {
        stopTimerLoop();
        playChime();
        setTransportUI(false);
        if (state.mode === 'timer') {
          renderClock(0, true);
          progressFill.style.width = '100%';
        }
        document.title = BASE_TITLE;
        showToast('Timer terminato!');
      }
    };

    tick();
    state.timer.intervalId = setInterval(tick, 250);
  };

  const pauseTimer = () => {
    if (!state.timer.running) return;
    state.timer.remainingSec = Math.max(0, Math.ceil((state.timer.endTime - Date.now()) / 1000));
    stopTimerLoop();
    setTransportUI(false);
    document.title = BASE_TITLE;
  };

  // Explicit full zeroing so resetting a timer >= 1 hour NEVER leaves stale HH digits
  const resetTimer = () => {
    stopTimerLoop();
    state.timer.endTime = 0;
    state.timer.remainingSec = 0;
    state.timer.totalSec = 0;

    $('#timerHours').value = 0;
    $('#timerMinutes').value = 0;
    $('#timerSeconds').value = 0;

    renderClock(0, true);
    progressFill.style.width = '0%';
    setTransportUI(false);
    document.title = BASE_TITLE;
    showToast('Timer azzerato.');
  };

  /* ---- Stopwatch (Cronometro) ---- */
  const stopStopwatchLoop = () => {
    if (state.sw.rafId !== null) {
      cancelAnimationFrame(state.sw.rafId);
      state.sw.rafId = null;
    }
    state.sw.running = false;
  };

  const renderStopwatch = (elapsedMs, immediate = false) => {
    const safeMs = Math.max(0, elapsedMs);
    const totalSec = Math.floor(safeMs / 1000);
    const centi = Math.floor((safeMs % 1000) / 10);
    renderClock(totalSec, immediate);
    centiBadge.textContent = `.${pad2(centi)}`;
  };

  const startStopwatch = () => {
    if (state.sw.running) return;
    state.sw.running = true;
    state.sw.startTime = performance.now() - state.sw.elapsedMs;
    setTransportUI(true);

    const frame = () => {
      if (!state.sw.running) return;
      state.sw.elapsedMs = performance.now() - state.sw.startTime;
      if (state.mode === 'stopwatch') {
        renderStopwatch(state.sw.elapsedMs, false);
      }
      state.sw.rafId = requestAnimationFrame(frame);
    };
    state.sw.rafId = requestAnimationFrame(frame);
  };

  const pauseStopwatch = () => {
    if (!state.sw.running) return;
    state.sw.elapsedMs = performance.now() - state.sw.startTime;
    stopStopwatchLoop();
    setTransportUI(false);
    document.title = BASE_TITLE;
  };

  const resetStopwatch = () => {
    stopStopwatchLoop();
    state.sw.startTime = 0;
    state.sw.elapsedMs = 0;
    state.sw.laps = [];
    $('#lapsList').innerHTML = '';
    $('#lapsCount').textContent = '0';

    renderClock(0, true);
    centiBadge.textContent = '.00';
    setTransportUI(false);
    document.title = BASE_TITLE;
  };

  const recordLap = () => {
    if (!state.sw.running && state.sw.elapsedMs <= 0) return;
    const ms = state.sw.running ? performance.now() - state.sw.startTime : state.sw.elapsedMs;
    const prevMs = state.sw.laps.length > 0 ? state.sw.laps[state.sw.laps.length - 1].totalMs : 0;
    const deltaMs = ms - prevMs;
    const idx = state.sw.laps.length + 1;
    state.sw.laps.push({ idx, totalMs: ms, deltaMs });

    const fmtFull = (val) => `${formatDuration(Math.floor(val / 1000))}.${pad2(Math.floor((val % 1000) / 10))}`;
    const li = document.createElement('li');
    li.innerHTML = `<span>#${idx}</span><span>+${fmtFull(deltaMs)}</span><span>${fmtFull(ms)}</span>`;
    $('#lapsList').prepend(li);
    $('#lapsCount').textContent = String(idx);
  };

  /* ---- Mode Switching ---- */
  const switchMode = (newMode) => {
    state.mode = newMode;
    document.body.dataset.mode = newMode;

    $$('.mode-tab').forEach((btn) => {
      const active = btn.dataset.mode === newMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    $('#pomodoroControls').classList.toggle('is-hidden', newMode !== 'pomodoro');
    $('#pomodoroSettings').classList.toggle('is-hidden', newMode !== 'pomodoro');
    $('#skipPhaseBtn').classList.toggle('is-hidden', newMode !== 'pomodoro');
    $('#timerSettings').classList.toggle('is-hidden', newMode !== 'timer');
    $('#stopwatchLapsPanel').classList.toggle('is-hidden', newMode !== 'stopwatch');
    $('#lapBtn').classList.toggle('is-hidden', newMode !== 'stopwatch');
    centiBadge.classList.toggle('is-hidden', newMode !== 'stopwatch');
    progressShell.classList.toggle('is-hidden', newMode === 'stopwatch');

    if (newMode === 'pomodoro') {
      document.body.dataset.phase = state.pomo.phase;
      const cur = state.pomo.running
        ? Math.max(0, Math.ceil((state.pomo.endTime - Date.now()) / 1000))
        : state.pomo.remainingSec;
      renderClock(cur, true);
      updateProgress(cur, state.pomo.totalSec);
      setTransportUI(state.pomo.running);
    } else if (newMode === 'timer') {
      const cur = state.timer.running
        ? Math.max(0, Math.ceil((state.timer.endTime - Date.now()) / 1000))
        : state.timer.remainingSec;
      renderClock(cur, true);
      updateProgress(cur, state.timer.totalSec);
      setTransportUI(state.timer.running);
    } else {
      const ms = state.sw.running ? performance.now() - state.sw.startTime : state.sw.elapsedMs;
      renderStopwatch(ms, true);
      setTransportUI(state.sw.running);
    }
  };

  const toggleStartPause = () => {
    if (state.mode === 'pomodoro') {
      state.pomo.running ? pausePomo() : startPomo();
    } else if (state.mode === 'timer') {
      state.timer.running ? pauseTimer() : startTimer();
    } else {
      state.sw.running ? pauseStopwatch() : startStopwatch();
    }
  };

  const handleReset = () => {
    if (state.mode === 'pomodoro') {
      resetPomo();
    } else if (state.mode === 'timer') {
      resetTimer();
    } else {
      resetStopwatch();
    }
  };

  /* --------------------------------------------------------------------------
     4. Fullscreen & Zen Mode Anti-Distrazione
     -------------------------------------------------------------------------- */
  let fsIdleTimer = null;

  const isFullscreen = () =>
    Boolean(document.fullscreenElement || document.webkitFullscreenElement);

  const syncFullscreenUI = () => {
    const active = isFullscreen();
    $('#fsEnterIcon').classList.toggle('is-hidden', active);
    $('#fsExitIcon').classList.toggle('is-hidden', !active);
    $('#fsLabel').textContent = active ? 'Esci' : 'Schermo intero';
    if (!active) {
      document.body.classList.remove('fullscreen-idle');
      clearTimeout(fsIdleTimer);
    } else {
      kickFullscreenIdle();
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (!isFullscreen()) {
        const el = document.documentElement;
        if (el.requestFullscreen) await el.requestFullscreen();
        else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      } else {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      }
    } catch {
      showToast('Fullscreen non disponibile in questo contesto browser.');
    }
  };

  const kickFullscreenIdle = () => {
    document.body.classList.remove('fullscreen-idle');
    clearTimeout(fsIdleTimer);
    if (isFullscreen()) {
      fsIdleTimer = setTimeout(() => {
        document.body.classList.add('fullscreen-idle');
      }, 4200);
    }
  };

  /* --------------------------------------------------------------------------
     5. ASCII Tropical Aquarium Canvas (vari pesci, coralli, alghe, bollicine)
     -------------------------------------------------------------------------- */
  const canvas = $('#aquariumCanvas');
  const ctx = canvas.getContext('2d');

  // Species definitions with colored ASCII sprites (facing right)
  const FISH_SPECIES = [
    {
      name: 'clown',
      weight: 3,
      speed: [34, 58],
      frames: [
        [
          '   __       ',
          ' ><_ \\___   ',
          ' >__ /o_ )> ',
          '    /___/   ',
        ],
        [
          '   __       ',
          ' >(_ \\___   ',
          ' >__ /o_ )> ',
          '    /___/   ',
        ],
      ],
      colorFn: (ch, col, row, len) => {
        if (ch === 'o') return '#111827';
        if (col >= 4 && col <= 5) return '#ffffff';
        if (col >= len - 4 && col <= len - 3 && row > 0 && row < 3) return '#ffffff';
        return '#ff7b1c';
      },
    },
    {
      name: 'blueTang',
      weight: 2.6,
      speed: [44, 72],
      frames: [
        [
          '    ____     ',
          ' >\\/__o_\\>   ',
          ' >/__===_\\)  ',
        ],
        [
          '    ____     ',
          ' >|/__o_\\>   ',
          ' >|/__==_\\)  ',
        ],
      ],
      colorFn: (ch, col) => {
        if (ch === 'o') return '#0f172a';
        if (col <= 2) return '#ffe347';
        if (ch === '=') return '#112a6b';
        return '#1b98ff';
      },
    },
    {
      name: 'yellowTang',
      weight: 2.5,
      speed: [38, 64],
      frames: [
        [
          '   _/\\_     ',
          ' ><|  o)>   ',
          '   \\__/     ',
        ],
        [
          '   _/\\_     ',
          ' >(|  o)>   ',
          '   \\__/     ',
        ],
      ],
      colorFn: (ch) => (ch === 'o' ? '#1e293b' : '#ffe84d'),
    },
    {
      name: 'angel',
      weight: 2,
      speed: [26, 42],
      frames: [
        [
          '     /|     ',
          '    / |\\    ',
          ' >=( | o)>  ',
          '    \\ |/    ',
          '     \\|     ',
        ],
        [
          '     /|     ',
          '    / |\\    ',
          ' >-( | o)>  ',
          '    \\ |/    ',
          '     \\|     ',
        ],
      ],
      colorFn: (ch, col, row) => {
        if (ch === 'o') return '#0f172a';
        if (col === 5 || col === 6) return '#fde047';
        if (row === 0 || row === 4) return '#a78bfa';
        return '#5eead4';
      },
    },
    {
      name: 'puffer',
      weight: 2,
      speed: [22, 36],
      frames: [
        [
          '   *---*    ',
          ' >(@  o )>  ',
          '   *---*    ',
        ],
        [
          '   *---*    ',
          ' >(@  o )=  ',
          '   *---*    ',
        ],
      ],
      colorFn: (ch) => {
        if (ch === 'o') return '#111827';
        if (ch === '*' || ch === '@') return '#fff1f2';
        return '#ff6fa5';
      },
    },
    {
      name: 'manta',
      weight: 1.2,
      speed: [24, 38],
      frames: [
        [
          '     __     ',
          ' ~~=/o \\==> ',
          '    \\__/    ',
        ],
        [
          '    _==_    ',
          ' --=/o \\==> ',
          '    \\__/    ',
        ],
      ],
      colorFn: (ch, col) => {
        if (ch === 'o') return '#0f172a';
        if (col <= 2) return '#c4f1ff';
        return '#38bdf8';
      },
    },
  ];

  const JELLY_FRAMES = [
    [
      '  .---.  ',
      ' ( o o ) ',
      '  ~|~|~  ',
      '  / | \\  ',
    ],
    [
      ' .-----. ',
      '(  o o  )',
      ' ~ ~|~ ~ ',
      '  \\ | /  ',
    ],
  ];

  const mirrorAsciiLine = (line) => {
    const map = {
      '<': '>',
      '>': '<',
      '/': '\\',
      '\\': '/',
      '(': ')',
      ')': '(',
      '[': ']',
      ']': '[',
    };
    return [...line].reverse().map((c) => map[c] || c).join('');
  };

  const rand = (min, max) => min + Math.random() * (max - min);
  const pickWeightedSpecies = () => {
    const sum = FISH_SPECIES.reduce((acc, s) => acc + s.weight, 0);
    let r = Math.random() * sum;
    for (const s of FISH_SPECIES) {
      r -= s.weight;
      if (r <= 0) return s;
    }
    return FISH_SPECIES[0];
  };

  let aqWidth = 0;
  let aqHeight = 0;
  let fontSize = 14;
  let charW = 8.4;
  let charH = 15.5;
  let fishList = [];
  let tetraList = [];
  let jellyList = [];
  let bubbles = [];
  let seaweeds = [];
  let corals = [];
  let lastAqTime = performance.now();

  const initAquariumEntities = () => {
    const count = Math.max(8, Math.min(18, Math.round((aqWidth * aqHeight) / 95000)));
    fishList = [];
    for (let i = 0; i < count; i++) {
      const sp = pickWeightedSpecies();
      const dir = Math.random() > 0.5 ? 1 : -1;
      fishList.push({
        species: sp,
        x: rand(-60, aqWidth + 60),
        y: rand(aqHeight * 0.14, aqHeight * 0.78),
        dir,
        speed: rand(sp.speed[0], sp.speed[1]),
        baseSpeed: 0,
        bobPhase: rand(0, Math.PI * 2),
        bobAmp: rand(6, 18),
        animOffset: rand(0, 10),
        fleeTimer: 0,
      });
      fishList[i].baseSpeed = fishList[i].speed;
    }

    // Schooling Neon Tetras
    tetraList = [];
    const schoolY = aqHeight * rand(0.28, 0.56);
    const schoolX = aqWidth * rand(0.15, 0.75);
    for (let i = 0; i < 7; i++) {
      tetraList.push({
        x: schoolX + rand(-70, 70),
        y: schoolY + rand(-28, 28),
        dir: 1,
        speed: rand(56, 68),
        phase: rand(0, Math.PI * 2),
      });
    }

    // Translucent ASCII Jellyfish
    jellyList = [];
    const jCount = aqWidth > 700 ? 3 : 2;
    for (let i = 0; i < jCount; i++) {
      jellyList.push({
        x: rand(aqWidth * 0.12, aqWidth * 0.88),
        y: rand(aqHeight * 0.22, aqHeight * 0.7),
        phase: rand(0, Math.PI * 2),
        color: i % 2 === 0 ? '#e0e7ff' : '#fbcfe8',
        driftX: rand(-6, 6),
      });
    }

    // Seaweeds rooted on seabed
    seaweeds = [];
    const wCount = Math.max(8, Math.floor(aqWidth / 120));
    for (let i = 0; i < wCount; i++) {
      seaweeds.push({
        x: (i + rand(0.15, 0.85)) * (aqWidth / wCount),
        height: Math.floor(rand(5, 11)),
        phase: rand(0, Math.PI * 2),
        color: i % 3 === 0 ? '#34d399' : i % 3 === 1 ? '#10b981' : '#2dd4bf',
      });
    }

    // Corals & seabed decorations
    corals = [];
    const cCount = Math.max(5, Math.floor(aqWidth / 180));
    const shapes = [
      ['  \\|/  ', '  \\|/  ', '   #   '],
      [' .o*o. ', 'o*O*O*o', '  ###  '],
      [' Y   Y ', '  \\Y/  ', '   |   '],
    ];
    const palette = ['#fb7185', '#f472b6', '#fbbf24', '#c084fc'];
    for (let i = 0; i < cCount; i++) {
      corals.push({
        x: (i + rand(0.2, 0.8)) * (aqWidth / cCount),
        art: shapes[i % shapes.length],
        color: palette[i % palette.length],
      });
    }

    // Ambient bubbles
    bubbles = [];
    for (let i = 0; i < 38; i++) {
      bubbles.push({
        x: rand(0, aqWidth),
        y: rand(0, aqHeight),
        speed: rand(18, 52),
        char: ['.', 'o', 'O', '*'][Math.floor(Math.random() * 4)],
        phase: rand(0, Math.PI * 2),
        interactive: false,
      });
    }
  };

  const resizeCanvas = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    aqWidth = window.innerWidth;
    aqHeight = window.innerHeight;
    canvas.width = Math.floor(aqWidth * dpr);
    canvas.height = Math.floor(aqHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    fontSize = aqWidth < 600 ? 11 : 14;
    ctx.font = `700 ${fontSize}px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace`;
    charW = ctx.measureText('M').width;
    charH = fontSize * 1.15;

    if (fishList.length === 0) initAquariumEntities();
  };

  const spawnBubbleBurst = (x, y) => {
    const chars = ['o', 'O', '.', 'o', '°'];
    for (let i = 0; i < 14; i++) {
      bubbles.push({
        x: x + rand(-24, 24),
        y: y + rand(-18, 18),
        speed: rand(44, 118),
        char: chars[i % chars.length] === '°' ? '*' : chars[i % chars.length],
        phase: rand(0, Math.PI * 2),
        interactive: true,
      });
    }
    if (bubbles.length > 140) {
      bubbles.splice(0, bubbles.length - 140);
    }
    // Gently scare nearby fish so they dart away
    for (const f of fishList) {
      const dist = Math.hypot(f.x - x, f.y - y);
      if (dist < 170) {
        f.dir = f.x >= x ? 1 : -1;
        f.speed = f.baseSpeed * 2.5;
        f.fleeTimer = 1.6;
      }
    }
  };

  canvas.addEventListener('click', (e) => {
    spawnBubbleBurst(e.clientX, e.clientY);
  });

  const drawAquarium = (now) => {
    const dt = Math.min(0.05, (now - lastAqTime) / 1000);
    lastAqTime = now;
    const t = now * 0.001;

    ctx.clearRect(0, 0, aqWidth, aqHeight);
    ctx.font = `700 ${fontSize}px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace`;
    ctx.textBaseline = 'top';

    // Top ASCII surface shimmer waves
    const waveChars = ['~', '-', '_', '~', '.', '`'];
    ctx.fillStyle = 'rgba(235, 253, 255, 0.56)';
    for (let col = 0; col * charW < aqWidth; col += 1) {
      const waveY = 8 + Math.sin(t * 2 + col * 0.35) * 4;
      const idx = Math.floor(col + t * 2) % waveChars.length;
      ctx.fillText(waveChars[Math.abs(idx)], col * charW, waveY);
    }

    // Seabed ASCII sand ridge
    const floorBase = aqHeight - charH * 2.4;
    for (let col = 0; col * charW < aqWidth; col += 1) {
      const x = col * charW;
      const ridge = Math.sin(col * 0.14) * 5;
      ctx.fillStyle = 'rgba(255, 236, 179, 0.48)';
      ctx.fillText(col % 4 === 0 ? '.' : col % 3 === 0 ? '~' : ':', x, floorBase + ridge);
      ctx.fillStyle = 'rgba(251, 191, 110, 0.34)';
      ctx.fillText(col % 2 === 0 ? ',' : '=', x, floorBase + ridge + charH);
    }

    // Corals
    ctx.shadowBlur = 4;
    ctx.shadowColor = 'rgba(0, 32, 64, 0.35)';
    for (const c of corals) {
      ctx.fillStyle = c.color;
      c.art.forEach((line, row) => {
        ctx.fillText(line, c.x, floorBase - (c.art.length - row) * charH + 3);
      });
    }

    // Swaying ASCII Seaweed
    for (const sw of seaweeds) {
      ctx.fillStyle = sw.color;
      for (let seg = 0; seg < sw.height; seg++) {
        const sway = Math.sin(t * 1.8 + sw.phase + seg * 0.55) * (seg * 0.9);
        const ch = (Math.floor(t * 2 + seg) % 2 === 0) ? '(' : ')';
        ctx.fillText(ch, sw.x + sway, floorBase - (seg + 1) * charH);
      }
    }

    // Rising ASCII Bubbles
    ctx.shadowBlur = 6;
    ctx.shadowColor = 'rgba(200, 250, 255, 0.65)';
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.y -= b.speed * dt;
      b.x += Math.sin(t * 2.4 + b.phase) * 14 * dt;
      ctx.fillStyle = b.interactive ? 'rgba(255, 255, 255, 0.95)' : 'rgba(225, 252, 255, 0.62)';
      ctx.fillText(b.char, b.x, b.y);
      if (b.y < 14) {
        if (b.interactive) {
          bubbles.splice(i, 1);
        } else {
          b.y = floorBase - rand(0, 20);
          b.x = rand(0, aqWidth);
        }
      }
    }

    // Translucent ASCII Jellyfish
    for (const j of jellyList) {
      const fy = j.y + Math.sin(t * 1.15 + j.phase) * 26;
      j.x += j.driftX * dt;
      if (j.x < -80) j.x = aqWidth + 60;
      if (j.x > aqWidth + 80) j.x = -60;
      const frame = JELLY_FRAMES[Math.floor(t * 1.8 + j.phase) % JELLY_FRAMES.length];
      ctx.fillStyle = j.color;
      ctx.shadowColor = j.color;
      ctx.shadowBlur = 10;
      frame.forEach((line, r) => ctx.fillText(line, j.x, fy + r * charH));
    }

    // School of Neon Tetras
    ctx.shadowBlur = 6;
    for (const nt of tetraList) {
      nt.x += nt.dir * nt.speed * dt;
      const wy = nt.y + Math.sin(t * 3 + nt.phase) * 7;
      if (nt.x > aqWidth + 60) {
        nt.x = -60;
        nt.y = rand(aqHeight * 0.2, aqHeight * 0.68);
      }
      ctx.shadowColor = '#00f5ff';
      ctx.fillStyle = '#00f5ff';
      ctx.fillText('><', nt.x, wy);
      ctx.shadowColor = '#ff3b6b';
      ctx.fillStyle = '#ff3b6b';
      ctx.fillText('=>', nt.x + charW * 2, wy);
    }

    // Main Tropical ASCII Fish Species
    ctx.shadowBlur = 5;
    ctx.shadowColor = 'rgba(0, 22, 52, 0.5)';
    for (const f of fishList) {
      if (f.fleeTimer > 0) {
        f.fleeTimer -= dt;
        if (f.fleeTimer <= 0) f.speed = f.baseSpeed;
      }

      f.x += f.dir * f.speed * dt;
      const fy = f.y + Math.sin(t * 1.6 + f.bobPhase) * f.bobAmp;

      const wrapPad = 140;
      if (f.dir === 1 && f.x > aqWidth + wrapPad) {
        f.x = -wrapPad;
        f.y = rand(aqHeight * 0.14, aqHeight * 0.78);
      } else if (f.dir === -1 && f.x < -wrapPad) {
        f.x = aqWidth + wrapPad;
        f.y = rand(aqHeight * 0.14, aqHeight * 0.78);
      }

      const frames = f.species.frames;
      const sprite = frames[Math.floor(t * 3.8 + f.animOffset) % frames.length];

      for (let r = 0; r < sprite.length; r++) {
        const rawLine = sprite[r];
        const drawLine = f.dir === 1 ? rawLine : mirrorAsciiLine(rawLine);
        const len = rawLine.length;

        for (let c = 0; c < len; c++) {
          const ch = drawLine[c];
          if (ch === ' ') continue;
          const origCol = f.dir === 1 ? c : len - 1 - c;
          ctx.fillStyle = f.species.colorFn(ch, origCol, r, len);
          ctx.fillText(ch, f.x + c * charW, fy + r * charH);
        }
      }
    }

    ctx.shadowBlur = 0;
    requestAnimationFrame(drawAquarium);
  };

  /* --------------------------------------------------------------------------
     6. Music Dock: Ambient Aqua + Spotify Embed/PKCE API + Local Files
     -------------------------------------------------------------------------- */
  const audioDock = {
    source: 'ambient', // 'ambient' | 'spotify' | 'local'
    expanded: false,
    volume: 0.55,
    ambient: {
      playing: false,
      scene: 'aqua',
      nodes: null,
      gainNode: null,
    },
    spotify: {
      clientId: localStorage.getItem('ft_spotify_client_id') || '',
      accessToken: sessionStorage.getItem('ft_sp_token') || '',
      expiresAt: Number(sessionStorage.getItem('ft_sp_expires') || 0),
      connected: false,
      isPlaying: false,
      trackLabel: 'Spotify',
    },
    local: {
      tracks: [], // { name, url }
      index: -1,
      playing: false,
    },
  };

  const updateDockStatus = () => {
    const titleEl = $('#dockTrackTitle');
    const subEl = $('#dockTrackSub');
    let playing = false;

    if (audioDock.source === 'ambient') {
      const names = { aqua: 'Acquario Zen', rain: 'Pioggia sul vetro', aero: 'Pad Frutiger Aero' };
      titleEl.textContent = `Ambient: ${names[audioDock.ambient.scene]}`;
      playing = audioDock.ambient.playing;
      subEl.textContent = playing ? 'In riproduzione (Web Audio)' : 'In pausa';
    } else if (audioDock.source === 'spotify') {
      titleEl.textContent = audioDock.spotify.trackLabel || 'Spotify Player';
      playing = audioDock.spotify.isPlaying;
      subEl.textContent = audioDock.spotify.connected
        ? playing
          ? 'In riproduzione via API'
          : 'Collegato (API pronta)'
        : 'Usa il player Spotify integrato o collega API';
    } else {
      const cur = audioDock.local.tracks[audioDock.local.index];
      titleEl.textContent = cur ? cur.name : 'Nessun file locale';
      playing = audioDock.local.playing;
      subEl.textContent = cur ? (playing ? 'In riproduzione offline' : 'In pausa') : 'Carica audio dal dispositivo';
    }

    $('#dockPlayIcon').classList.toggle('is-hidden', playing);
    $('#dockStopIcon').classList.toggle('is-hidden', !playing);
  };

  /* ---- Source 1: Web Audio Ambient Synthesizer ---- */
  const createNoiseBuffer = (ctx) => {
    const buf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (last + 0.03 * white) / 1.03; // Soft brown/pinkish noise
      last = data[i];
      data[i] *= 2.4;
    }
    return buf;
  };

  const stopAmbient = () => {
    if (audioDock.ambient.nodes) {
      audioDock.ambient.nodes.forEach((n) => {
        try {
          if (typeof n.stop === 'function') n.stop();
          n.disconnect();
        } catch {}
      });
      audioDock.ambient.nodes = null;
    }
    audioDock.ambient.gainNode = null;
    audioDock.ambient.playing = false;
    updateDockStatus();
  };

  const startAmbient = (scene = audioDock.ambient.scene) => {
    stopAmbient();
    const ctx = getAudioCtx();
    if (!ctx) {
      showToast('Web Audio API non supportata.');
      return;
    }
    const master = ctx.createGain();
    master.gain.setValueAtTime(audioDock.volume * 0.45, ctx.currentTime);
    master.connect(ctx.destination);
    const created = [master];

    if (scene === 'aqua' || scene === 'rain') {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx);
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = scene === 'aqua' ? 'lowpass' : 'bandpass';
      filter.frequency.value = scene === 'aqua' ? 420 : 1200;
      filter.Q.value = scene === 'aqua' ? 1.2 : 0.7;

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = scene === 'aqua' ? 0.14 : 0.08;
      lfoGain.gain.value = scene === 'aqua' ? 140 : 280;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      src.connect(filter);
      filter.connect(master);
      src.start();
      lfo.start();
      created.push(src, filter, lfo, lfoGain);
    } else {
      // Frutiger Aero dreamy glossy chord pad (Fmaj7/C)
      const freqs = [174.61, 220.0, 261.63, 329.63, 392.0];
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 680;
      lp.connect(master);
      created.push(lp);

      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = f;
        osc.detune.value = (idx - 2) * 5;
        og.gain.value = 0.12;
        osc.connect(og);
        og.connect(lp);
        osc.start();
        created.push(osc, og);
      });
    }

    audioDock.ambient.scene = scene;
    audioDock.ambient.nodes = created;
    audioDock.ambient.gainNode = master;
    audioDock.ambient.playing = true;
    updateDockStatus();
  };

  /* ---- Source 2: Spotify Embed + Optional OAuth 2.0 PKCE ---- */
  const redirectUri = `${window.location.origin}${window.location.pathname}`;
  $('#spotifyRedirectUri').textContent = redirectUri;
  if (audioDock.spotify.clientId) {
    $('#spotifyClientId').value = audioDock.spotify.clientId;
  }

  const parseSpotifyEmbedUrl = (input) => {
    const raw = input.trim();
    const uriMatch = raw.match(/^spotify:(track|album|playlist|episode|show):([a-zA-Z0-9]+)$/i);
    if (uriMatch) {
      return `https://open.spotify.com/embed/${uriMatch[1].toLowerCase()}/${uriMatch[2]}?utm_source=generator&theme=0`;
    }
    const urlMatch = raw.match(
      /open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(track|album|playlist|episode|show)\/([a-zA-Z0-9]+)/i
    );
    if (urlMatch) {
      return `https://open.spotify.com/embed/${urlMatch[1].toLowerCase()}/${urlMatch[2]}?utm_source=generator&theme=0`;
    }
    return null;
  };

  const generateRandomString = (len) => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const values = crypto.getRandomValues(new Uint8Array(len));
    return Array.from(values, (v) => chars[v % chars.length]).join('');
  };

  const sha256 = async (plain) => {
    const enc = new TextEncoder().encode(plain);
    return crypto.subtle.digest('SHA-256', enc);
  };

  const base64UrlEncode = (buffer) =>
    btoa(String.fromCharCode(...new Uint8Array(buffer)))
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

  const syncSpotifyApiUI = () => {
    const valid = Boolean(audioDock.spotify.accessToken && Date.now() < audioDock.spotify.expiresAt);
    audioDock.spotify.connected = valid;
    $('#spPrevBtn').disabled = !valid;
    $('#spPlayPauseBtn').disabled = !valid;
    $('#spNextBtn').disabled = !valid;
    $('#spotifyLogoutBtn').classList.toggle('is-hidden', !valid);
    $('#spotifyApiStatus').textContent = valid ? 'Collegato (OAuth PKCE)' : 'Non collegato';
    updateDockStatus();
  };

  const startSpotifyPkceAuth = async () => {
    const cid = $('#spotifyClientId').value.trim();
    if (!cid) {
      showToast('Inserisci prima il tuo Spotify Client ID.');
      return;
    }
    if (!window.crypto || !window.crypto.subtle) {
      showToast('OAuth PKCE richiede HTTPS o localhost.');
      return;
    }
    localStorage.setItem('ft_spotify_client_id', cid);
    audioDock.spotify.clientId = cid;

    const verifier = generateRandomString(64);
    const challenge = base64UrlEncode(await sha256(verifier));
    const oauthState = generateRandomString(16);
    sessionStorage.setItem('ft_pkce_verifier', verifier);
    sessionStorage.setItem('ft_pkce_state', oauthState);

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: cid,
      scope: 'user-modify-playback-state user-read-playback-state user-read-currently-playing',
      code_challenge_method: 'S256',
      code_challenge: challenge,
      redirect_uri: redirectUri,
      state: oauthState,
    });
    window.location.href = `https://accounts.spotify.com/authorize?${params.toString()}`;
  };

  const handleSpotifyCallback = async () => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const returnedState = params.get('state');
    if (!code) return;

    const savedState = sessionStorage.getItem('ft_pkce_state');
    const verifier = sessionStorage.getItem('ft_pkce_verifier');
    const cid = localStorage.getItem('ft_spotify_client_id') || '';

    window.history.replaceState({}, document.title, redirectUri);
    if (!verifier || !cid || returnedState !== savedState) {
      showToast('Verifica OAuth Spotify non valida.');
      return;
    }

    try {
      const resp = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: cid,
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        }),
      });
      if (!resp.ok) throw new Error('Token exchange failed');
      const data = await resp.json();
      audioDock.spotify.accessToken = data.access_token;
      audioDock.spotify.expiresAt = Date.now() + (data.expires_in - 30) * 1000;
      sessionStorage.setItem('ft_sp_token', data.access_token);
      sessionStorage.setItem('ft_sp_expires', String(audioDock.spotify.expiresAt));
      sessionStorage.removeItem('ft_pkce_verifier');
      sessionStorage.removeItem('ft_pkce_state');

      syncSpotifyApiUI();
      showToast('Spotify collegato con successo!');
      refreshSpotifyPlaybackState();
    } catch {
      showToast('Errore nel collegamento API Spotify.');
    }
  };

  const spotifyFetch = async (endpoint, method = 'GET') => {
    if (!audioDock.spotify.connected) return null;
    const resp = await fetch(`https://api.spotify.com/v1${endpoint}`, {
      method,
      headers: { Authorization: `Bearer ${audioDock.spotify.accessToken}` },
    });
    if (resp.status === 401) {
      audioDock.spotify.accessToken = '';
      sessionStorage.removeItem('ft_sp_token');
      syncSpotifyApiUI();
      showToast('Sessione Spotify scaduta: ricollega.');
      return null;
    }
    if (resp.status === 403) {
      showToast('Controllo remoto richiede Spotify Premium.');
      return null;
    }
    if (resp.status === 404) {
      showToast('Nessun dispositivo Spotify attivo. Apri Spotify!');
      return null;
    }
    return resp;
  };

  const refreshSpotifyPlaybackState = async () => {
    try {
      const resp = await spotifyFetch('/me/player');
      if (!resp || resp.status === 204) return;
      const data = await resp.json();
      audioDock.spotify.isPlaying = Boolean(data.is_playing);
      if (data.item && data.item.name) {
        const artist = data.item.artists?.[0]?.name || '';
        audioDock.spotify.trackLabel = artist ? `${data.item.name} — ${artist}` : data.item.name;
      }
      updateDockStatus();
    } catch {}
  };

  const spotifyTogglePlayPause = async () => {
    if (!audioDock.spotify.connected) {
      showToast('Usa il player embed oppure collega l\'API in "Avanzato".');
      return;
    }
    await refreshSpotifyPlaybackState();
    const ep = audioDock.spotify.isPlaying ? '/me/player/pause' : '/me/player/play';
    const resp = await spotifyFetch(ep, 'PUT');
    if (resp && (resp.ok || resp.status === 204)) {
      audioDock.spotify.isPlaying = !audioDock.spotify.isPlaying;
      updateDockStatus();
    }
  };

  /* ---- Source 3: Local Audio Files ---- */
  const localAudio = $('#localAudio');
  localAudio.volume = audioDock.volume;

  const renderLocalPlaylist = () => {
    const ul = $('#localPlaylist');
    ul.innerHTML = '';
    if (audioDock.local.tracks.length === 0) {
      ul.innerHTML = '<li class="empty-msg">Carica file MP3, WAV, OGG o M4A dal dispositivo per ascoltarli offline.</li>';
      return;
    }
    audioDock.local.tracks.forEach((tr, idx) => {
      const li = document.createElement('li');
      li.textContent = tr.name;
      if (idx === audioDock.local.index) li.classList.add('is-playing');
      li.addEventListener('click', () => playLocalIndex(idx));
      ul.appendChild(li);
    });
  };

  const playLocalIndex = (idx) => {
    if (audioDock.local.tracks.length === 0) return;
    const len = audioDock.local.tracks.length;
    audioDock.local.index = (idx + len) % len;
    const tr = audioDock.local.tracks[audioDock.local.index];
    localAudio.src = tr.url;
    localAudio.play().catch(() => showToast('Impossibile riprodurre il file audio.'));
    audioDock.local.playing = true;
    $('#localPlayPauseBtn').innerHTML = '&#10074;&#10074;';
    renderLocalPlaylist();
    updateDockStatus();
  };

  const toggleLocalPlay = () => {
    if (audioDock.local.tracks.length === 0) {
      showToast('Carica prima almeno un file audio.');
      return;
    }
    if (audioDock.local.index < 0) {
      playLocalIndex(0);
      return;
    }
    if (localAudio.paused) {
      localAudio.play().catch(() => {});
      audioDock.local.playing = true;
      $('#localPlayPauseBtn').innerHTML = '&#10074;&#10074;';
    } else {
      localAudio.pause();
      audioDock.local.playing = false;
      $('#localPlayPauseBtn').innerHTML = '&#9654;';
    }
    updateDockStatus();
  };

  const switchMusicSource = (src) => {
    audioDock.source = src;
    $$('.source-tab').forEach((b) => {
      const active = b.dataset.source === src;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    $('#panelAmbient').classList.toggle('is-hidden', src !== 'ambient');
    $('#panelSpotify').classList.toggle('is-hidden', src !== 'spotify');
    $('#panelLocal').classList.toggle('is-hidden', src !== 'local');
    updateDockStatus();
  };

  const toggleDockQuickPlay = () => {
    if (audioDock.source === 'ambient') {
      audioDock.ambient.playing ? stopAmbient() : startAmbient();
    } else if (audioDock.source === 'spotify') {
      if (audioDock.spotify.connected) {
        spotifyTogglePlayPause();
      } else {
        setDockExpanded(true);
        showToast('Premi Play nel riquadro Spotify qui sotto o collega l\'API.');
      }
    } else {
      toggleLocalPlay();
    }
  };

  const setDockExpanded = (expanded) => {
    audioDock.expanded = expanded;
    $('#dockBody').classList.toggle('is-hidden', !expanded);
    $('#dockExpandBtn').setAttribute('aria-expanded', String(expanded));
  };

  /* --------------------------------------------------------------------------
     7. Event Wiring & Keyboard Shortcuts
     -------------------------------------------------------------------------- */
  $$('.mode-tab').forEach((btn) =>
    btn.addEventListener('click', () => switchMode(btn.dataset.mode))
  );

  $$('.phase-pill').forEach((btn) =>
    btn.addEventListener('click', () => loadPomoPhase(btn.dataset.phase, false, true))
  );

  $('#startPauseBtn').addEventListener('click', toggleStartPause);
  $('#resetBtn').addEventListener('click', handleReset);
  $('#lapBtn').addEventListener('click', recordLap);
  $('#skipPhaseBtn').addEventListener('click', () => {
    if (state.pomo.phase === 'focus') {
      loadPomoPhase('short', false, true);
    } else {
      loadPomoPhase('focus', false, true);
    }
  });

  ['#pomoFocusMin', '#pomoShortMin', '#pomoLongMin'].forEach((id) =>
    $(id).addEventListener('change', syncPomoDurations)
  );

  $('#applyTimerBtn').addEventListener('click', () => applyTimerFromInputs(false));
  ['#timerHours', '#timerMinutes', '#timerSeconds'].forEach((id) => {
    $(id).addEventListener('change', () => applyTimerFromInputs(true));
  });

  $$('.preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const sec = Number(chip.dataset.sec) || 0;
      const { h, m, s } = normalizeHMS(0, 0, sec);
      $('#timerHours').value = h;
      $('#timerMinutes').value = m;
      $('#timerSeconds').value = s;
      applyTimerFromInputs(false);
    });
  });

  $('#chimeToggleBtn').addEventListener('click', () => {
    chimeEnabled = !chimeEnabled;
    $('#chimeToggleBtn').setAttribute('aria-pressed', String(chimeEnabled));
    showToast(chimeEnabled ? 'Suono notifica attivato.' : 'Suono notifica silenziato.');
  });

  $('#zenToggleBtn').addEventListener('click', () => {
    const hidden = document.body.classList.toggle('zen-hidden');
    $('#zenToggleBtn').setAttribute('aria-pressed', String(hidden));
    if (hidden) showToast('Modalità pulita attiva. Premi Z per riaprire.');
  });

  $('#fullscreenBtn').addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', syncFullscreenUI);
  document.addEventListener('webkitfullscreenchange', syncFullscreenUI);
  document.addEventListener('mousemove', kickFullscreenIdle);
  document.addEventListener('touchstart', kickFullscreenIdle, { passive: true });

  /* Music Dock Events */
  $('#dockExpandBtn').addEventListener('click', () => setDockExpanded(!audioDock.expanded));
  $('#dockQuickPlayBtn').addEventListener('click', toggleDockQuickPlay);

  $('#masterVolume').addEventListener('input', (e) => {
    audioDock.volume = Number(e.target.value);
    localAudio.volume = audioDock.volume;
    if (audioDock.ambient.gainNode && sharedAudioCtx) {
      audioDock.ambient.gainNode.gain.setTargetAtTime(
        audioDock.volume * 0.45,
        sharedAudioCtx.currentTime,
        0.04
      );
    }
  });

  $$('.source-tab').forEach((btn) =>
    btn.addEventListener('click', () => switchMusicSource(btn.dataset.source))
  );

  $$('.ambient-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      $$('.ambient-chip').forEach((c) => c.classList.toggle('is-active', c === chip));
      audioDock.ambient.scene = chip.dataset.scene;
      if (audioDock.ambient.playing) startAmbient(chip.dataset.scene);
      else updateDockStatus();
    });
  });

  $('#loadSpotifyEmbedBtn').addEventListener('click', () => {
    const rawVal = $('#spotifyUrlInput').value;
    if (!rawVal.trim()) {
      showToast('Incolla prima un link o URI Spotify.');
      return;
    }
    const embed = parseSpotifyEmbedUrl(rawVal);
    if (!embed) {
      showToast('Link o URI Spotify non riconosciuto.');
      return;
    }
    const iframe = $('#spotifyIframe');
    iframe.src = embed;
    iframe.classList.remove('is-hidden');
    const emptyMsg = $('#spotifyEmptyMsg');
    if (emptyMsg) emptyMsg.classList.add('is-hidden');
    showToast('Player Spotify aggiornato!');
  });

  $('#toggleClientIdBtn').addEventListener('click', () => {
    const inp = $('#spotifyClientId');
    const showing = inp.type === 'text';
    inp.type = showing ? 'password' : 'text';
    $('#toggleClientIdBtn').setAttribute('aria-pressed', String(!showing));
  });

  $('#spotifyConnectBtn').addEventListener('click', startSpotifyPkceAuth);
  $('#spotifyLogoutBtn').addEventListener('click', () => {
    audioDock.spotify.accessToken = '';
    audioDock.spotify.expiresAt = 0;
    audioDock.spotify.isPlaying = false;
    sessionStorage.removeItem('ft_sp_token');
    sessionStorage.removeItem('ft_sp_expires');
    syncSpotifyApiUI();
    showToast('Spotify disconnesso.');
  });

  $('#spPlayPauseBtn').addEventListener('click', spotifyTogglePlayPause);
  $('#spNextBtn').addEventListener('click', async () => {
    await spotifyFetch('/me/player/next', 'POST');
    setTimeout(refreshSpotifyPlaybackState, 400);
  });
  $('#spPrevBtn').addEventListener('click', async () => {
    await spotifyFetch('/me/player/previous', 'POST');
    setTimeout(refreshSpotifyPlaybackState, 400);
  });

  $('#localFileInput').addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    audioDock.local.tracks.forEach((tr) => URL.revokeObjectURL(tr.url));
    audioDock.local.tracks = files.map((f) => ({
      name: f.name.replace(/\.[^/.]+$/, ''),
      url: URL.createObjectURL(f),
    }));
    audioDock.local.index = -1;
    $('#localPrevBtn').disabled = false;
    $('#localPlayPauseBtn').disabled = false;
    $('#localNextBtn').disabled = false;
    $('#localSeek').disabled = false;
    renderLocalPlaylist();
    playLocalIndex(0);
  });

  $('#localPlayPauseBtn').addEventListener('click', toggleLocalPlay);
  $('#localPrevBtn').addEventListener('click', () => playLocalIndex(audioDock.local.index - 1));
  $('#localNextBtn').addEventListener('click', () => playLocalIndex(audioDock.local.index + 1));

  localAudio.addEventListener('timeupdate', () => {
    if (!Number.isFinite(localAudio.duration) || localAudio.duration <= 0) return;
    $('#localSeek').value = String((localAudio.currentTime / localAudio.duration) * 100);
    $('#localCurTime').textContent = formatShortTime(localAudio.currentTime);
    $('#localDurTime').textContent = formatShortTime(localAudio.duration);
  });

  $('#localSeek').addEventListener('input', (e) => {
    if (!Number.isFinite(localAudio.duration) || localAudio.duration <= 0) return;
    localAudio.currentTime = (Number(e.target.value) / 100) * localAudio.duration;
  });

  localAudio.addEventListener('ended', () => {
    if (audioDock.local.tracks.length === 0) return;
    const isLast = audioDock.local.index === audioDock.local.tracks.length - 1;
    if (!isLast || $('#localLoopToggle').checked) {
      playLocalIndex(audioDock.local.index + 1);
    } else {
      audioDock.local.playing = false;
      $('#localPlayPauseBtn').innerHTML = '&#9654;';
      updateDockStatus();
    }
  });

  /* Keyboard shortcuts (skip when typing inside inputs) */
  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.code === 'Space') {
      e.preventDefault();
      toggleStartPause();
    } else if (e.key === 'r' || e.key === 'R') {
      handleReset();
    } else if (e.key === 'f' || e.key === 'F') {
      toggleFullscreen();
    } else if (e.key === 'm' || e.key === 'M') {
      toggleDockQuickPlay();
    } else if (e.key === 'z' || e.key === 'Z') {
      const hidden = document.body.classList.toggle('zen-hidden');
      $('#zenToggleBtn').setAttribute('aria-pressed', String(hidden));
    }
  });

  /* --------------------------------------------------------------------------
     Bootstrap
     -------------------------------------------------------------------------- */
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
  requestAnimationFrame(drawAquarium);

  switchMode('pomodoro');
  syncSpotifyApiUI();
  handleSpotifyCallback();
  updateDockStatus();
})();
