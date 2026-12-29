(() => {
  'use strict';

  const SFX_KEY = 'ak_akash_sfx_enabled';
  let sfxCtx = null;
  let noiseBuf = null;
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
    if (!noiseBuf) {
      const len = Math.floor(sfxCtx.sampleRate * 0.45);
      noiseBuf = sfxCtx.createBuffer(1, len, sfxCtx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 0.35);
      }
    }
    return sfxCtx;
  }

  // Fiery filtered whoosh burst
  function fireWhoosh(ctx, startFreq, endFreq, duration, peak = 0.08, delay = 0) {
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(startFreq, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, endFreq), t0 + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + duration * 0.22);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  // Punchy ember sub/snap impact
  function emberHit(ctx, startFreq, endFreq, duration, type = 'sawtooth', peak = 0.06, delay = 0) {
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(38, endFreq), t0 + duration);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(4800, startFreq * 4), t0);
    filter.frequency.exponentialRampToValueAtTime(320, t0 + duration);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  // Crisp crackle pop
  function sparkCrackle(ctx, delay = 0, freq = 2600, peak = 0.038) {
    fireWhoosh(ctx, freq, freq * 0.45, 0.045, peak, delay);
  }

  function playSound(kind = 'tap') {
    const ctx = getCtx();
    if (!ctx) return;

    try {
      switch (kind) {
        case 'play':
          // Ignition flame whoosh + warm punch
          emberHit(ctx, 180, 62, 0.14, 'triangle', 0.09);
          fireWhoosh(ctx, 420, 2400, 0.18, 0.085);
          sparkCrackle(ctx, 0.04, 3400, 0.04);
          break;
        case 'pause':
          // Soft ember exhale
          fireWhoosh(ctx, 1800, 320, 0.15, 0.065);
          emberHit(ctx, 140, 58, 0.1, 'sine', 0.05);
          break;
        case 'next':
          // Whip-flame slash upward
          fireWhoosh(ctx, 700, 3600, 0.11, 0.07);
          emberHit(ctx, 260, 520, 0.08, 'triangle', 0.045);
          break;
        case 'prev':
          // Whip-flame slash downward
          fireWhoosh(ctx, 3200, 560, 0.11, 0.07);
          emberHit(ctx, 460, 210, 0.08, 'triangle', 0.045);
          break;
        case 'like':
          // Bright golden flare shimmer
          emberHit(ctx, 520, 1040, 0.14, 'triangle', 0.055);
          fireWhoosh(ctx, 1600, 4600, 0.18, 0.06, 0.02);
          sparkCrackle(ctx, 0.06, 4200, 0.035);
          break;
        case 'unlike':
          fireWhoosh(ctx, 1200, 280, 0.1, 0.045);
          break;
        case 'theme':
          // Fiery chromatic sweep
          fireWhoosh(ctx, 320, 2800, 0.24, 0.075);
          emberHit(ctx, 220, 440, 0.18, 'sawtooth', 0.04, 0.02);
          sparkCrackle(ctx, 0.09, 3600, 0.035);
          break;
        case 'studio':
          // Jet-flare launch ignition
          emberHit(ctx, 110, 55, 0.22, 'triangle', 0.1);
          fireWhoosh(ctx, 260, 3800, 0.28, 0.095, 0.01);
          sparkCrackle(ctx, 0.12, 4200, 0.045);
          sparkCrackle(ctx, 0.19, 3000, 0.035);
          break;
        case 'record':
          // Sharp blaze countdown lock
          emberHit(ctx, 240, 90, 0.1, 'triangle', 0.08);
          fireWhoosh(ctx, 900, 3200, 0.13, 0.075, 0.01);
          emberHit(ctx, 880, 1174, 0.1, 'sine', 0.045, 0.07);
          break;
        case 'stop':
          // Heavy ember extinguish
          emberHit(ctx, 160, 50, 0.16, 'triangle', 0.075);
          fireWhoosh(ctx, 2200, 220, 0.2, 0.07);
          break;
        case 'shuffle':
          // Rapid twin-spark flick
          sparkCrackle(ctx, 0, 2400, 0.055);
          sparkCrackle(ctx, 0.055, 3400, 0.055);
          fireWhoosh(ctx, 800, 2800, 0.12, 0.055, 0.07);
          break;
        case 'add':
          emberHit(ctx, 320, 640, 0.09, 'triangle', 0.05);
          sparkCrackle(ctx, 0.02, 3100, 0.04);
          break;
        case 'timer':
          emberHit(ctx, 420, 180, 0.06, 'triangle', 0.045);
          sparkCrackle(ctx, 0.01, 2600, 0.035);
          break;
        case 'toggle-on':
          fireWhoosh(ctx, 700, 2800, 0.09, 0.058);
          emberHit(ctx, 260, 480, 0.06, 'triangle', 0.04);
          break;
        case 'toggle-off':
          fireWhoosh(ctx, 2200, 480, 0.09, 0.05);
          break;
        case 'close':
          fireWhoosh(ctx, 1400, 240, 0.11, 0.05);
          break;
        case 'success':
          // Phoenix burst finale
          emberHit(ctx, 140, 58, 0.2, 'triangle', 0.095);
          fireWhoosh(ctx, 340, 4200, 0.34, 0.09, 0.01);
          emberHit(ctx, 523.25, 1046.5, 0.24, 'triangle', 0.04, 0.08);
          sparkCrackle(ctx, 0.14, 4400, 0.04);
          sparkCrackle(ctx, 0.22, 3200, 0.03);
          break;
        case 'gift':
          // Grand blazing intro fanfare
          emberHit(ctx, 110, 48, 0.28, 'triangle', 0.11);
          fireWhoosh(ctx, 240, 4200, 0.42, 0.1, 0.02);
          emberHit(ctx, 392, 784, 0.28, 'sawtooth', 0.032, 0.08);
          sparkCrackle(ctx, 0.16, 4600, 0.042);
          sparkCrackle(ctx, 0.24, 3400, 0.036);
          break;
        case 'nav':
          sparkCrackle(ctx, 0, 2000, 0.042);
          emberHit(ctx, 220, 110, 0.055, 'triangle', 0.036);
          break;
        default:
          // Crisp fiery ember tap
          sparkCrackle(ctx, 0, 2400, 0.04);
          emberHit(ctx, 200, 95, 0.05, 'triangle', 0.035);
          break;
      }
    } catch {}
  }

  // Fiery flare shockwave ring + shooting ember sparks (zero cheesy emojis)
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
    }, 460);
  }

  function spawnEmbers(clientX, clientY, count = 8) {
    if (reducedMotion()) return;
    const x = clientX || window.innerWidth / 2;
    const y = clientY || window.innerHeight / 2;
    const colors = ['#fff7ed', '#fde047', '#fb923c', '#f97316', '#ef4444'];
    for (let i = 0; i < count; i++) {
      const spark = document.createElement('span');
      spark.className = 'fx-ember';
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const dist = 24 + Math.random() * 44;
      const sz = 3 + Math.random() * 4;
      spark.style.left = `${x}px`;
      spark.style.top = `${y}px`;
      spark.style.width = `${sz}px`;
      spark.style.height = `${sz}px`;
      spark.style.background = colors[i % colors.length];
      spark.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      spark.style.setProperty('--dy', `${Math.sin(angle) * dist - 14}px`);
      document.body.appendChild(spark);
      setTimeout(() => spark.remove(), 540);
    }
  }

  function classifyButton(btn) {
    const id = btn.id || '';
    const cls = btn.className || '';
    if (id === 'btn-enter-studio' || id === 'btn-replay-intro') return { sound: 'gift', intensity: 'blazing', embers: 14 };
    if (id.includes('like') || cls.includes('btn-card-like')) {
      const alreadyLiked = btn.textContent && btn.textContent.includes('💙');
      return alreadyLiked ? { sound: 'unlike', intensity: 'soft', embers: 0 } : { sound: 'like', intensity: 'blazing', embers: 10 };
    }
    if (id === 'btn-play-pause' || id === 'btn-mini-play' || id === 'btn-zen-play' || id === 'btn-play-all') {
      const isPause = btn.textContent && btn.textContent.includes('⏸');
      return isPause ? { sound: 'pause', intensity: 'soft', embers: 0 } : { sound: 'play', intensity: 'blazing', embers: 10 };
    }
    if (id.includes('next')) return { sound: 'next', intensity: 'normal', embers: 5 };
    if (id.includes('prev')) return { sound: 'prev', intensity: 'normal', embers: 5 };
    if (id === 'btn-shuffle' || id === 'btn-zen-shuffle' || id === 'btn-surprise') return { sound: 'shuffle', intensity: 'blazing', embers: 9 };
    if (id === 'btn-open-vocal-studio' || id === 'btn-launch-vocal-modal' || id === 'btn-hero-ace') return { sound: 'studio', intensity: 'blazing', embers: 12 };
    if (id === 'btn-start-rec') return { sound: 'record', intensity: 'blazing', embers: 12 };
    if (id === 'btn-stop-rec') return { sound: 'stop', intensity: 'soft', embers: 4 };
    if (id === 'btn-pause-rec') return { sound: 'pause', intensity: 'soft', embers: 0 };
    if (id === 'btn-generate-song' || id === 'btn-save-lrc' || id === 'btn-download-song' || id === 'btn-download-voice' || id === 'btn-export-stats' || id === 'btn-save-scorecard') {
      return { sound: 'success', intensity: 'blazing', embers: 12 };
    }
    if (cls.includes('theme-dot') || btn.hasAttribute('data-stage-theme')) return { sound: 'theme', intensity: 'normal', embers: 8 };
    if (cls.includes('btn-card-queue') || id === 'btn-add-current-to-pl' || id === 'btn-new-playlist') return { sound: 'add', intensity: 'normal', embers: 4 };
    if (btn.hasAttribute('data-sleep') || id === 'btn-sleep-custom' || id === 'btn-pomo-start' || id === 'btn-pomo-reset' || id === 'btn-auto-latency') return { sound: 'timer', intensity: 'normal', embers: 4 };
    if (id.includes('close') || id === 'btn-clear-search' || id === 'btn-clear-queue' || id === 'btn-loop-clear' || id === 'btn-reset-take') return { sound: 'close', intensity: 'soft', embers: 0 };
    if (cls.includes('nav-item') || cls.includes('studio-tab') || cls.includes('mobile-nav-btn') || btn.hasAttribute('data-cat')) return { sound: 'nav', intensity: 'normal', embers: 3 };
    if (cls.includes('fx-btn') || cls.includes('ambient-toggle') || btn.hasAttribute('data-viz') || id.includes('tanglish') || id.includes('karaoke') || id.includes('monitor') || id.includes('countdown') || id.includes('beat') || id === 'btn-repeat' || id === 'btn-zen-repeat') {
      return { sound: btn.classList.contains('active') ? 'toggle-off' : 'toggle-on', intensity: 'normal', embers: 4 };
    }
    if (cls.includes('track-main-btn')) return { sound: 'play', intensity: 'normal', embers: 6 };
    return { sound: 'tap', intensity: 'normal', embers: 3 };
  }

  function handleGlobalClick(e) {
    const btn = e.target.closest('button, a.back-btn, a.btn-download');
    if (!btn || btn.disabled) return;
    if (btn.id === 'btn-sfx-toggle' || btn.id === 'btn-studio-sfx') return;

    const info = classifyButton(btn);
    playSound(info.sound);
    if (!btn.classList.contains('lyric-line')) {
      spawnFlare(btn, e.clientX, e.clientY, info.intensity);
      if (info.embers > 0) spawnEmbers(e.clientX, e.clientY, info.embers);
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
    spawnEmbers
  };
})();
