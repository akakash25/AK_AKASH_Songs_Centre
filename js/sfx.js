(() => {
  'use strict';

  const SFX_KEY = 'ak_akash_sfx_enabled';
  let sfxCtx = null;
  let enabled = true;
  let mutedForRecording = false;

  try {
    const saved = localStorage.getItem(SFX_KEY);
    if (saved !== null) enabled = saved !== 'false';
  } catch {}

  const reducedMotion = () =>
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function getCtx() {
    if (!enabled || mutedForRecording) return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!sfxCtx) sfxCtx = new Ctx();
    if (sfxCtx.state === 'suspended') sfxCtx.resume().catch(() => {});
    return sfxCtx;
  }

  // Sleek PS5 / iOS / Studio-grade FM pluck & glass haptic synthesis
  function glassPluck(ctx, freq, startOffset = 0, duration = 0.14, peak = 0.06, endFreq = null) {
    const t0 = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(60, endFreq), t0 + duration);
    }

    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 2.0, t0);
    modGain.gain.setValueAtTime(freq * 0.45, t0);
    modGain.gain.exponentialRampToValueAtTime(0.01, t0 + duration * 0.45);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    mod.connect(modGain);
    modGain.connect(osc.frequency);
    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(t0);
    mod.start(t0);
    osc.stop(t0 + duration + 0.02);
    mod.stop(t0 + duration + 0.02);
  }

  // Soft velvet haptic thump (ultra-cool UI click feel)
  function velvetTick(ctx, startFreq = 260, endFreq = 95, duration = 0.045, peak = 0.075, delay = 0) {
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + duration);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.01);
  }

  function playSound(kind = 'tap') {
    const ctx = getCtx();
    if (!ctx) return;

    try {
      switch (kind) {
        case 'play':
          // Sleek velvet bass pulse + warm glass chord
          velvetTick(ctx, 180, 68, 0.07, 0.08);
          glassPluck(ctx, 329.63, 0.0, 0.22, 0.045);
          glassPluck(ctx, 493.88, 0.04, 0.24, 0.042);
          glassPluck(ctx, 659.25, 0.08, 0.26, 0.036);
          break;
        case 'pause':
          velvetTick(ctx, 210, 82, 0.055, 0.065);
          glassPluck(ctx, 440, 0.0, 0.14, 0.038, 329.63);
          break;
        case 'next':
          glassPluck(ctx, 392, 0, 0.08, 0.042, 659.25);
          velvetTick(ctx, 340, 180, 0.035, 0.045, 0.02);
          break;
        case 'prev':
          glassPluck(ctx, 587.33, 0, 0.08, 0.042, 329.63);
          velvetTick(ctx, 280, 130, 0.035, 0.045, 0.02);
          break;
        case 'like':
          // Crystalline droplet chord
          glassPluck(ctx, 739.99, 0, 0.16, 0.048);
          glassPluck(ctx, 987.77, 0.045, 0.2, 0.044);
          glassPluck(ctx, 1479.98, 0.09, 0.26, 0.034);
          break;
        case 'unlike':
          glassPluck(ctx, 440, 0, 0.09, 0.035, 293.66);
          break;
        case 'theme':
          // Smooth ambient synth shimmer
          glassPluck(ctx, 293.66, 0, 0.28, 0.04);
          glassPluck(ctx, 440, 0.04, 0.3, 0.04);
          glassPluck(ctx, 587.33, 0.08, 0.34, 0.035);
          break;
        case 'studio':
          // PS5-style sleek launch chord
          velvetTick(ctx, 150, 58, 0.1, 0.09);
          glassPluck(ctx, 261.63, 0.01, 0.34, 0.045);
          glassPluck(ctx, 392.0, 0.055, 0.36, 0.045);
          glassPluck(ctx, 523.25, 0.1, 0.4, 0.042);
          glassPluck(ctx, 783.99, 0.145, 0.42, 0.035);
          break;
        case 'record':
          velvetTick(ctx, 240, 110, 0.06, 0.075);
          glassPluck(ctx, 587.33, 0.02, 0.12, 0.05);
          glassPluck(ctx, 880, 0.1, 0.18, 0.05);
          break;
        case 'stop':
          velvetTick(ctx, 190, 68, 0.08, 0.07);
          glassPluck(ctx, 493.88, 0.01, 0.16, 0.04, 293.66);
          break;
        case 'shuffle':
          glassPluck(ctx, 523.25, 0, 0.07, 0.04);
          glassPluck(ctx, 698.46, 0.04, 0.07, 0.04);
          glassPluck(ctx, 987.77, 0.08, 0.11, 0.04);
          break;
        case 'add':
          velvetTick(ctx, 320, 160, 0.03, 0.05);
          glassPluck(ctx, 659.25, 0.015, 0.12, 0.042);
          break;
        case 'timer':
          velvetTick(ctx, 520, 260, 0.03, 0.05);
          glassPluck(ctx, 1046.5, 0.01, 0.09, 0.03);
          break;
        case 'toggle-on':
          velvetTick(ctx, 280, 440, 0.04, 0.055);
          glassPluck(ctx, 783.99, 0.015, 0.08, 0.032);
          break;
        case 'toggle-off':
          velvetTick(ctx, 420, 210, 0.04, 0.05);
          break;
        case 'close':
          velvetTick(ctx, 300, 110, 0.05, 0.05);
          break;
        case 'success':
          velvetTick(ctx, 160, 64, 0.08, 0.08);
          glassPluck(ctx, 392, 0.01, 0.24, 0.045);
          glassPluck(ctx, 523.25, 0.06, 0.26, 0.045);
          glassPluck(ctx, 659.25, 0.11, 0.32, 0.045);
          glassPluck(ctx, 1046.5, 0.16, 0.38, 0.038);
          break;
        case 'gift':
          velvetTick(ctx, 130, 52, 0.12, 0.095);
          glassPluck(ctx, 261.63, 0.02, 0.36, 0.042);
          glassPluck(ctx, 329.63, 0.06, 0.38, 0.042);
          glassPluck(ctx, 392.0, 0.1, 0.4, 0.042);
          glassPluck(ctx, 523.25, 0.14, 0.44, 0.04);
          glassPluck(ctx, 659.25, 0.18, 0.48, 0.035);
          break;
        case 'nav':
          // Ultra-clean luxury dial tick
          velvetTick(ctx, 340, 145, 0.032, 0.055);
          break;
        default:
          velvetTick(ctx, 410, 175, 0.028, 0.05);
          break;
      }
    } catch {}
  }

  function spawnFlare(el, clientX, clientY, intensity = 'normal') {
    if (!el || reducedMotion()) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const ripple = document.createElement('span');
    ripple.className = `fx-flare fx-flare-${intensity}`;
    const size = Math.max(rect.width, rect.height) * 1.15;
    const x = clientX ? clientX - rect.left : rect.width / 2;
    const y = clientY ? clientY - rect.top : rect.height / 2;
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;

    el.appendChild(ripple);
    el.classList.remove('fx-strike');
    void el.offsetWidth;
    el.classList.add('fx-strike');

    setTimeout(() => {
      ripple.remove();
      el.classList.remove('fx-strike');
    }, 440);
  }

  function spawnSparks(clientX, clientY, count = 6) {
    if (reducedMotion()) return;
    const x = clientX || window.innerWidth / 2;
    const y = clientY || window.innerHeight / 2;
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#38bdf8';
    const colors = ['#ffffff', accent, '#e0f2fe', accent];
    for (let i = 0; i < count; i++) {
      const spark = document.createElement('span');
      spark.className = 'fx-ember';
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const dist = 20 + Math.random() * 34;
      const sz = 3 + Math.random() * 3;
      spark.style.left = `${x}px`;
      spark.style.top = `${y}px`;
      spark.style.width = `${sz}px`;
      spark.style.height = `${sz}px`;
      spark.style.background = colors[i % colors.length];
      spark.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      spark.style.setProperty('--dy', `${Math.sin(angle) * dist - 10}px`);
      document.body.appendChild(spark);
      setTimeout(() => spark.remove(), 500);
    }
  }

  function classifyButton(btn) {
    const id = btn.id || '';
    const cls = btn.className || '';
    if (id === 'btn-enter-studio' || id === 'btn-replay-intro') return { sound: 'gift', intensity: 'blazing', sparks: 10 };
    if (id.includes('like') || cls.includes('btn-card-like')) {
      const alreadyLiked = btn.textContent && btn.textContent.includes('💙');
      return alreadyLiked ? { sound: 'unlike', intensity: 'soft', sparks: 0 } : { sound: 'like', intensity: 'blazing', sparks: 8 };
    }
    if (id === 'btn-play-pause' || id === 'btn-mini-play' || id === 'btn-zen-play' || id === 'btn-play-all') {
      const isPause = btn.textContent && btn.textContent.includes('⏸');
      return isPause ? { sound: 'pause', intensity: 'soft', sparks: 0 } : { sound: 'play', intensity: 'blazing', sparks: 7 };
    }
    if (id.includes('next')) return { sound: 'next', intensity: 'normal', sparks: 4 };
    if (id.includes('prev')) return { sound: 'prev', intensity: 'normal', sparks: 4 };
    if (id === 'btn-shuffle' || id === 'btn-zen-shuffle' || id === 'btn-surprise') return { sound: 'shuffle', intensity: 'blazing', sparks: 6 };
    if (id === 'btn-open-vocal-studio' || id === 'btn-launch-vocal-modal' || id === 'btn-hero-ace') return { sound: 'studio', intensity: 'blazing', sparks: 9 };
    if (id === 'btn-start-rec') return { sound: 'record', intensity: 'blazing', sparks: 8 };
    if (id === 'btn-stop-rec') return { sound: 'stop', intensity: 'soft', sparks: 0 };
    if (id === 'btn-pause-rec') return { sound: 'pause', intensity: 'soft', sparks: 0 };
    if (id === 'btn-generate-song' || id === 'btn-save-lrc' || id === 'btn-download-song' || id === 'btn-download-voice' || id === 'btn-export-stats' || id === 'btn-save-scorecard') {
      return { sound: 'success', intensity: 'blazing', sparks: 9 };
    }
    if (cls.includes('theme-dot') || btn.hasAttribute('data-stage-theme')) return { sound: 'theme', intensity: 'normal', sparks: 6 };
    if (cls.includes('btn-card-queue') || id === 'btn-add-current-to-pl' || id === 'btn-new-playlist') return { sound: 'add', intensity: 'normal', sparks: 3 };
    if (btn.hasAttribute('data-sleep') || id === 'btn-sleep-custom' || id === 'btn-pomo-start' || id === 'btn-pomo-reset' || id === 'btn-auto-latency') return { sound: 'timer', intensity: 'normal', sparks: 3 };
    if (id.includes('close') || id === 'btn-clear-search' || id === 'btn-clear-queue' || id === 'btn-loop-clear' || id === 'btn-reset-take') return { sound: 'close', intensity: 'soft', sparks: 0 };
    if (cls.includes('nav-item') || cls.includes('studio-tab') || cls.includes('mobile-nav-btn') || btn.hasAttribute('data-cat')) return { sound: 'nav', intensity: 'normal', sparks: 0 };
    if (cls.includes('fx-btn') || cls.includes('ambient-toggle') || btn.hasAttribute('data-viz') || id.includes('tanglish') || id.includes('karaoke') || id.includes('monitor') || id.includes('countdown') || id.includes('beat') || id === 'btn-repeat' || id === 'btn-zen-repeat') {
      return { sound: btn.classList.contains('active') ? 'toggle-off' : 'toggle-on', intensity: 'normal', sparks: 3 };
    }
    if (cls.includes('track-main-btn')) return { sound: 'play', intensity: 'normal', sparks: 4 };
    return { sound: 'tap', intensity: 'normal', sparks: 0 };
  }

  function handleGlobalClick(e) {
    const btn = e.target.closest('button, a.back-btn, a.btn-download');
    if (!btn || btn.disabled) return;
    if (btn.id === 'btn-sfx-toggle' || btn.id === 'btn-studio-sfx') return;

    const info = classifyButton(btn);
    playSound(info.sound);
    if (!btn.classList.contains('lyric-line')) {
      spawnFlare(btn, e.clientX, e.clientY, info.intensity);
      if (info.sparks > 0) spawnSparks(e.clientX, e.clientY, info.sparks);
    }
  }

  function setEnabled(val) {
    enabled = Boolean(val);
    try { localStorage.setItem(SFX_KEY, String(enabled)); } catch {}
    if (enabled) playSound('toggle-on');
  }

  function setMutedForRecording(val) {
    mutedForRecording = Boolean(val);
  }

  document.addEventListener('click', handleGlobalClick, true);

  window.AK_SFX = {
    play: playSound,
    isEnabled: () => enabled,
    setEnabled,
    setMutedForRecording,
    spawnEmbers: spawnSparks
  };
})();
