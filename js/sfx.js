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
    if (sfxCtx.state === 'suspended') {
      sfxCtx.resume().catch(() => {});
    }
    return sfxCtx;
  }

  function tone(ctx, freq, startOffset, duration, type = 'sine', peak = 0.08, endFreq = null) {
    const t0 = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function playSound(kind = 'tap') {
    const ctx = getCtx();
    if (!ctx) return;

    try {
      switch (kind) {
        case 'play':
          tone(ctx, 523.25, 0, 0.14, 'triangle', 0.075);
          tone(ctx, 659.25, 0.055, 0.18, 'sine', 0.065);
          break;
        case 'pause':
          tone(ctx, 587.33, 0, 0.12, 'sine', 0.06);
          tone(ctx, 440.0, 0.05, 0.16, 'triangle', 0.055);
          break;
        case 'next':
          tone(ctx, 440, 0, 0.09, 'sine', 0.05, 784);
          tone(ctx, 784, 0.045, 0.1, 'triangle', 0.04);
          break;
        case 'prev':
          tone(ctx, 660, 0, 0.09, 'sine', 0.05, 392);
          tone(ctx, 392, 0.045, 0.1, 'triangle', 0.04);
          break;
        case 'like':
          tone(ctx, 784, 0, 0.12, 'sine', 0.06);
          tone(ctx, 987.77, 0.05, 0.14, 'sine', 0.055);
          tone(ctx, 1174.66, 0.1, 0.22, 'triangle', 0.05);
          break;
        case 'unlike':
          tone(ctx, 420, 0, 0.1, 'sine', 0.045, 290);
          break;
        case 'theme':
          tone(ctx, 523.25, 0, 0.26, 'sine', 0.05);
          tone(ctx, 659.25, 0.04, 0.28, 'sine', 0.045);
          tone(ctx, 783.99, 0.08, 0.3, 'triangle', 0.04);
          break;
        case 'studio':
          tone(ctx, 392, 0, 0.12, 'triangle', 0.06);
          tone(ctx, 523.25, 0.06, 0.14, 'triangle', 0.06);
          tone(ctx, 783.99, 0.12, 0.24, 'sine', 0.065, 1046.5);
          break;
        case 'record':
          tone(ctx, 880, 0, 0.09, 'sine', 0.07);
          tone(ctx, 1174.66, 0.095, 0.16, 'sine', 0.075);
          break;
        case 'stop':
          tone(ctx, 659.25, 0, 0.1, 'triangle', 0.065);
          tone(ctx, 392, 0.07, 0.18, 'sine', 0.06);
          break;
        case 'shuffle':
          tone(ctx, 493.88, 0, 0.07, 'triangle', 0.05);
          tone(ctx, 659.25, 0.045, 0.07, 'triangle', 0.05);
          tone(ctx, 987.77, 0.09, 0.12, 'sine', 0.055);
          break;
        case 'add':
          tone(ctx, 698.46, 0, 0.1, 'triangle', 0.055);
          tone(ctx, 880, 0.055, 0.15, 'sine', 0.055);
          break;
        case 'timer':
          tone(ctx, 1046.5, 0, 0.08, 'sine', 0.045, 960);
          break;
        case 'toggle-on':
          tone(ctx, 580, 0, 0.075, 'sine', 0.05, 860);
          break;
        case 'toggle-off':
          tone(ctx, 620, 0, 0.075, 'sine', 0.045, 420);
          break;
        case 'close':
          tone(ctx, 440, 0, 0.09, 'sine', 0.04, 260);
          break;
        case 'success':
          tone(ctx, 523.25, 0, 0.14, 'triangle', 0.06);
          tone(ctx, 659.25, 0.06, 0.16, 'triangle', 0.06);
          tone(ctx, 783.99, 0.12, 0.2, 'sine', 0.06);
          tone(ctx, 1046.5, 0.18, 0.34, 'sine', 0.065);
          break;
        case 'gift':
          tone(ctx, 392, 0, 0.2, 'triangle', 0.06);
          tone(ctx, 523.25, 0.06, 0.24, 'sine', 0.06);
          tone(ctx, 659.25, 0.12, 0.28, 'sine', 0.06);
          tone(ctx, 783.99, 0.18, 0.34, 'triangle', 0.055);
          tone(ctx, 1046.5, 0.24, 0.45, 'sine', 0.06);
          break;
        case 'nav':
          tone(ctx, 520, 0, 0.055, 'triangle', 0.038, 620);
          break;
        default:
          tone(ctx, 640, 0, 0.045, 'sine', 0.032, 540);
          break;
      }
    } catch {}
  }

  function spawnRipple(el, clientX, clientY, kind) {
    if (!el || reducedMotion()) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const ripple = document.createElement('span');
    ripple.className = `fx-ripple fx-ripple-${kind}`;
    const size = Math.max(rect.width, rect.height) * 1.15;
    const x = clientX ? clientX - rect.left : rect.width / 2;
    const y = clientY ? clientY - rect.top : rect.height / 2;
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;

    const prevPos = getComputedStyle(el).position;
    if (prevPos === 'static') el.classList.add('fx-host');
    el.appendChild(ripple);
    el.classList.remove('fx-pop');
    void el.offsetWidth;
    el.classList.add('fx-pop');

    setTimeout(() => {
      ripple.remove();
      el.classList.remove('fx-pop');
    }, 520);
  }

  function spawnParticles(clientX, clientY, glyphs, color) {
    if (reducedMotion()) return;
    const x = clientX || window.innerWidth / 2;
    const y = clientY || window.innerHeight / 2;
    const count = glyphs.length;
    for (let i = 0; i < count; i++) {
      const p = document.createElement('span');
      p.className = 'fx-particle';
      p.textContent = glyphs[i];
      const angle = (-Math.PI / 2) + ((i / Math.max(1, count - 1)) - 0.5) * 1.6;
      const dist = 34 + Math.random() * 28;
      p.style.left = `${x}px`;
      p.style.top = `${y}px`;
      p.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      p.style.setProperty('--dy', `${Math.sin(angle) * dist - 14}px`);
      if (color) p.style.color = color;
      document.body.appendChild(p);
      setTimeout(() => p.remove(), 680);
    }
  }

  function classifyButton(btn) {
    const id = btn.id || '';
    const cls = btn.className || '';
    if (id === 'btn-enter-studio' || id === 'btn-replay-intro') return { sound: 'gift', fx: 'spark', particles: ['✨', '💙', '🎵', '✨'] };
    if (id.includes('like') || cls.includes('btn-card-like')) {
      const alreadyLiked = btn.textContent && btn.textContent.includes('💙');
      return alreadyLiked
        ? { sound: 'unlike', fx: 'soft' }
        : { sound: 'like', fx: 'heart', particles: ['💙', '✨', '💙'] };
    }
    if (id === 'btn-play-pause' || id === 'btn-mini-play' || id === 'btn-zen-play' || id === 'btn-play-all') {
      const isPause = btn.textContent && btn.textContent.includes('⏸');
      return { sound: isPause ? 'pause' : 'play', fx: 'pulse', particles: isPause ? null : ['♪', '♫'] };
    }
    if (id.includes('next')) return { sound: 'next', fx: 'accent' };
    if (id.includes('prev')) return { sound: 'prev', fx: 'accent' };
    if (id === 'btn-shuffle' || id === 'btn-zen-shuffle' || id === 'btn-surprise') {
      return { sound: 'shuffle', fx: 'spark', particles: ['🎲', '🎵', '✨'] };
    }
    if (id === 'btn-open-vocal-studio' || id === 'btn-launch-vocal-modal') {
      return { sound: 'studio', fx: 'spark', particles: ['🎤', '✨', '♪'] };
    }
    if (id === 'btn-start-rec') return { sound: 'record', fx: 'record', particles: ['🔴', '🎤'] };
    if (id === 'btn-stop-rec') return { sound: 'stop', fx: 'soft' };
    if (id === 'btn-pause-rec') return { sound: 'pause', fx: 'soft' };
    if (id === 'btn-generate-song' || id === 'btn-save-lrc' || id === 'btn-download-song' || id === 'btn-export-stats' || id === 'btn-save-scorecard') {
      return { sound: 'success', fx: 'spark', particles: ['✨', '🎧', '✨'] };
    }
    if (cls.includes('theme-dot') || btn.hasAttribute('data-stage-theme')) {
      return { sound: 'theme', fx: 'spark', particles: ['✨', '🎨'] };
    }
    if (cls.includes('btn-card-queue') || id === 'btn-add-current-to-pl' || id === 'btn-new-playlist') {
      return { sound: 'add', fx: 'accent' };
    }
    if (btn.hasAttribute('data-sleep') || id === 'btn-sleep-custom' || id === 'btn-pomo-start' || id === 'btn-pomo-reset' || id === 'btn-auto-latency') {
      return { sound: 'timer', fx: 'accent' };
    }
    if (id.includes('close') || id === 'btn-clear-search' || id === 'btn-clear-queue' || id === 'btn-loop-clear' || id === 'btn-reset-take') {
      return { sound: 'close', fx: 'soft' };
    }
    if (cls.includes('nav-item') || cls.includes('studio-tab') || cls.includes('mobile-nav-btn') || btn.hasAttribute('data-cat')) {
      return { sound: 'nav', fx: 'accent' };
    }
    if (cls.includes('fx-btn') || cls.includes('ambient-toggle') || btn.hasAttribute('data-viz') || id.includes('tanglish') || id.includes('karaoke') || id.includes('monitor') || id.includes('countdown') || id.includes('beat') || id === 'btn-repeat' || id === 'btn-zen-repeat') {
      return { sound: btn.classList.contains('active') ? 'toggle-off' : 'toggle-on', fx: 'accent' };
    }
    if (cls.includes('track-main-btn')) return { sound: 'play', fx: 'pulse' };
    return { sound: 'tap', fx: 'accent' };
  }

  function handleGlobalClick(e) {
    const btn = e.target.closest('button, a.back-btn, a.btn-download');
    if (!btn || btn.disabled) return;
    if (btn.id === 'btn-sfx-toggle' || btn.id === 'btn-studio-sfx') return;

    const info = classifyButton(btn);
    playSound(info.sound);
    if (!btn.classList.contains('lyric-line')) {
      spawnRipple(btn, e.clientX, e.clientY, info.fx || 'accent');
    }
    if (info.particles) {
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
      spawnParticles(e.clientX, e.clientY, info.particles, accent);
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
    spawnParticles
  };
})();
