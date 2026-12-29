(() => {
  'use strict';

  const SONGS = window.SONGS_DATA || [];
  const THEME_VERSION = 2;
  const DEFAULT_THEME = 'azure';
  const THEME_COLORS = {
    azure: '#38bdf8',
    blossom: '#f472b6',
    lavender: '#a78bfa',
    sunset: '#fb923c',
    mint: '#34d399',
    velvet: '#facc15'
  };
  const STORAGE_KEYS = {
    theme: 'ak_akash_theme',
    themeVersion: 'ak_akash_theme_version',
    liked: 'ak_akash_liked',
    recent: 'ak_akash_recent',
    playlists: 'ak_akash_playlists',
    stats: 'ak_akash_stats',
    customLyrics: 'ak_akash_custom_lyrics',
    tanglish: 'ak_akash_tanglish'
  };

  const EQ_PRESETS = {
    flat: [0, 0, 0, 0, 0],
    bass: [6, 4, 0, -1, 1],
    vocal: [-2, 1, 5, 4, 1],
    pop: [2, 3, 1, 3, 4],
    acoustic: [3, 2, 1, 2, 3],
    night: [3, 2, -1, -2, -3]
  };
  const EQ_FREQS = [60, 230, 910, 3600, 14000];

  // State
  const state = {
    currentIndex: -1,
    isPlaying: false,
    isBuffering: false,
    shuffle: false,
    repeat: 'off', // 'off' | 'all' | 'one'
    view: 'home', // 'home' | 'search' | 'liked' | 'playlists' | 'recent'
    activeCategory: 'All',
    activePlaylistId: null,
    sortBy: 'default',
    searchQuery: '',
    liked: new Set(loadJSON(STORAGE_KEYS.liked, [])),
    recent: loadJSON(STORAGE_KEYS.recent, []),
    playlists: loadJSON(STORAGE_KEYS.playlists, []),
    queue: [],
    stats: loadJSON(STORAGE_KEYS.stats, { plays: 0, seconds: 0, trackCounts: {} }),
    customLyrics: loadJSON(STORAGE_KEYS.customLyrics, {}),
    tanglish: loadJSON(STORAGE_KEYS.tanglish, true),
    vizMode: 'bars',
    loopA: null,
    loopB: null,
    parsedLyrics: [],
    activeLyricIdx: -1,
    pomoSeconds: 25 * 60,
    pomoTimer: null,
    sleepTimer: null,
    sleepMinutes: 0,
    savedVolume: 0.9,
    deferredInstallPrompt: null,
    audioCtx: null,
    analyser: null,
    eqFilters: [],
    sourceNode: null,
    webAudioBypassed: false,
    ambientNodes: {},
    retryCount: 0,
    statsDirty: false,
    offlineMode: false,
    offlineManual: false,
    downloadedMap: new Map(), // id -> { id, title, size, savedAt }
    downloadingIds: new Set(),
    dlAbortCtrl: null,
    dlRunning: false
  };

  const $ = (id) => document.getElementById(id);
  const audio = $('audio-engine');

  // =========================================================
  // Smart 512KB HTTP Range Prewarm Cache (<1s Instant Play)
  // =========================================================
  const prewarmedUrls = new Set();
  const prewarmControllers = new Map();
  let stallWatchdog = null;
  let lastProgressAt = 0;
  let hoverTimer = null;

  function abortBackgroundPrewarms(exceptSrc = null) {
    for (const [url, ctrl] of prewarmControllers.entries()) {
      if (url === exceptSrc) continue;
      try { ctrl.abort(); } catch {}
      prewarmControllers.delete(url);
    }
  }

  function prewarm(src) {
    if (!src || location.protocol === 'file:' || typeof fetch !== 'function') return;
    if (prewarmedUrls.has(src) || prewarmControllers.has(src)) return;

    // Limit concurrent background range primers to 2 so bandwidth stays snappy
    if (prewarmControllers.size >= 2) {
      const oldestKey = prewarmControllers.keys().next().value;
      const oldCtrl = prewarmControllers.get(oldestKey);
      if (oldCtrl) try { oldCtrl.abort(); } catch {}
      prewarmControllers.delete(oldestKey);
    }

    const ctrl = new AbortController();
    prewarmControllers.set(src, ctrl);
    fetch(src, {
      headers: { Range: 'bytes=0-524287' },
      signal: ctrl.signal
    })
      .then((res) => {
        if (res.ok || res.status === 206) {
          return res.arrayBuffer().then(() => {
            prewarmedUrls.add(src);
            if (prewarmedUrls.size > 12) {
              const first = prewarmedUrls.values().next().value;
              prewarmedUrls.delete(first);
            }
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        prewarmControllers.delete(src);
      });
  }

  function preloadNextSong() {
    if (!SONGS.length) return;
    const nextIdx = getNextIndex(false);
    if (nextIdx >= 0 && SONGS[nextIdx]) {
      prewarm(SONGS[nextIdx].src);
    }
  }

  // =========================================================
  // Utilities
  // =========================================================
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function highlightMatch(title, query) {
    const q = (query || '').trim();
    if (!q) return escapeHTML(title);
    const lower = title.toLowerCase();
    const idx = lower.indexOf(q.toLowerCase());
    if (idx === -1) return escapeHTML(title);
    return (
      escapeHTML(title.slice(0, idx)) +
      '<mark>' +
      escapeHTML(title.slice(idx, idx + q.length)) +
      '</mark>' +
      escapeHTML(title.slice(idx + q.length))
    );
  }

  // =========================================================
  // Tamil Unicode -> Tanglish Transliteration
  // =========================================================
  const TAMIL_VOWELS = {
    'அ': 'a', 'ஆ': 'aa', 'இ': 'i', 'ஈ': 'ee', 'உ': 'u', 'ஊ': 'oo',
    'எ': 'e', 'ஏ': 'ae', 'ஐ': 'ai', 'ஒ': 'o', 'ஓ': 'oo', 'ஔ': 'au'
  };
  const TAMIL_CONSONANTS = {
    'க': 'k', 'ங': 'ng', 'ச': 'ch', 'ஞ': 'nj', 'ட': 'd', 'ண': 'n',
    'த': 'th', 'ந': 'n', 'ப': 'p', 'ம': 'm', 'ய': 'y', 'ர': 'r',
    'ல': 'l', 'வ': 'v', 'ழ': 'zh', 'ள': 'l', 'ற': 'r', 'ன': 'n',
    'ஜ': 'j', 'ஷ': 'sh', 'ஸ': 's', 'ஹ': 'h'
  };
  const TAMIL_VOWEL_SIGNS = {
    'ா': 'aa', 'ி': 'i', 'ீ': 'ee', 'ு': 'u', 'ூ': 'oo',
    'ெ': 'e', 'ே': 'ae', 'ை': 'ai', 'ொ': 'o', 'ோ': 'oo', 'ௌ': 'au',
    '்': ''
  };

  function tamilToTanglish(text) {
    if (!text || !/[\u0B80-\u0BFF]/.test(text)) return text;
    let out = '';
    const chars = Array.from(text);
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (TAMIL_VOWELS[ch]) {
        out += TAMIL_VOWELS[ch];
      } else if (TAMIL_CONSONANTS[ch]) {
        const next = chars[i + 1];
        if (next && TAMIL_VOWEL_SIGNS[next] !== undefined) {
          out += TAMIL_CONSONANTS[ch] + TAMIL_VOWEL_SIGNS[next];
          i++;
        } else {
          out += TAMIL_CONSONANTS[ch] + 'a';
        }
      } else if (ch === 'ஃ') {
        out += 'k';
      } else {
        out += ch;
      }
    }
    return out;
  }

  // =========================================================
  // Theme & Hero Greeting
  // =========================================================
  function initTheme() {
    const savedVer = Number(localStorage.getItem(STORAGE_KEYS.themeVersion) || 0);
    let theme = localStorage.getItem(STORAGE_KEYS.theme);
    if (savedVer < THEME_VERSION || !theme || !THEME_COLORS[theme]) {
      theme = DEFAULT_THEME;
      localStorage.setItem(STORAGE_KEYS.theme, theme);
      localStorage.setItem(STORAGE_KEYS.themeVersion, String(THEME_VERSION));
    }
    applyTheme(theme);
  }

  function applyTheme(theme) {
    if (!THEME_COLORS[theme]) theme = DEFAULT_THEME;
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(STORAGE_KEYS.theme, theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', THEME_COLORS[theme]);
    document.querySelectorAll('.theme-dot').forEach((dot) => {
      const active = dot.dataset.themeChoice === theme;
      dot.classList.toggle('active', active);
      dot.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function updateGreeting() {
    const hour = new Date().getHours();
    let prefix = 'Good Evening';
    if (hour < 12) prefix = 'Good Morning';
    else if (hour < 17) prefix = 'Good Afternoon';
    $('hero-greeting').textContent = `${prefix}, AK AKASH`;
  }

  // =========================================================
  // Intro Gate & Confetti (Inert background for WCAG focus)
  // =========================================================
  function setBackgroundInert(isInert) {
    ['app-shell', 'player-bar', 'mini-player', 'mobile-nav'].forEach((id) => {
      const el = $(id);
      if (el) el.inert = isInert;
    });
  }

  function launchConfetti() {
    const canvas = $('confetti-canvas');
    if (!canvas) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#38bdf8';
    const colors = [accent, '#f472b6', '#a78bfa', '#34d399', '#facc15', '#ffffff'];
    const pieces = Array.from({ length: 90 }, () => ({
      x: canvas.width / 2 + (Math.random() - 0.5) * 140,
      y: canvas.height / 2,
      vx: (Math.random() - 0.5) * 14,
      vy: (Math.random() - 1.15) * 14,
      size: 5 + Math.random() * 6,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.25,
      life: 1
    }));

    function step() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.35;
        p.rot += p.vr;
        p.life -= 0.014;
        if (p.life > 0) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
          ctx.restore();
        }
      }
      if (alive) requestAnimationFrame(step);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    requestAnimationFrame(step);
  }

  function initIntroGate() {
    const gate = $('intro-gate');
    setBackgroundInert(true);
    setTimeout(() => $('btn-enter-studio')?.focus(), 50);

    $('btn-enter-studio').addEventListener('click', () => {
      launchConfetti();
      if (SONGS[0]) prewarm(SONGS[0].src);
      if (SONGS[1]) prewarm(SONGS[1].src);
      setTimeout(() => {
        gate.classList.add('closing');
        setBackgroundInert(false);
        $('search-input')?.focus();
      }, 240);
    });

    $('btn-replay-intro').addEventListener('click', () => {
      gate.classList.remove('closing');
      setBackgroundInert(true);
      $('btn-enter-studio')?.focus();
    });
  }

  // =========================================================
  // Web Audio Engine (Safe for file:// & Cross-Origin APK)
  // =========================================================
  function isCrossOriginOrFile(src) {
    if (location.protocol === 'file:') return true;
    if (!src) return true;
    try {
      const u = new URL(src, location.href);
      return u.origin !== location.origin;
    } catch {
      return true;
    }
  }

  function ensureAudioContext(srcToCheck) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) {
      state.webAudioBypassed = true;
      return;
    }
    if (!state.audioCtx) state.audioCtx = new Ctx();
    if (state.audioCtx.state === 'suspended') {
      state.audioCtx.resume().catch(() => {});
    }

    const src = srcToCheck || audio.currentSrc || audio.getAttribute('src') || '';
    if (!src || isCrossOriginOrFile(src)) {
      state.webAudioBypassed = true;
      return;
    }

    if (!state.sourceNode) {
      try {
        state.sourceNode = state.audioCtx.createMediaElementSource(audio);
        state.analyser = state.audioCtx.createAnalyser();
        state.analyser.fftSize = 128;

        state.eqFilters = EQ_FREQS.map((freq, idx) => {
          const filter = state.audioCtx.createBiquadFilter();
          filter.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
          filter.frequency.value = freq;
          filter.gain.value = 0;
          return filter;
        });

        let node = state.sourceNode;
        for (const f of state.eqFilters) {
          node.connect(f);
          node = f;
        }
        node.connect(state.analyser);
        state.analyser.connect(state.audioCtx.destination);
        state.webAudioBypassed = false;
      } catch {
        state.webAudioBypassed = true;
      }
    }
  }

  // =========================================================
  // HiDPI Visualizer Loop (Real Analyser + Smooth Fallback)
  // =========================================================
  function resizeCanvasHiDPI(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { w: canvas.width, h: canvas.height };
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    return { w: canvas.width, h: canvas.height };
  }

  function startVisualizerLoop() {
    const canvas = $('visualizer-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const bins = new Uint8Array(64);
    let phase = 0;

    function draw() {
      requestAnimationFrame(draw);
      const { w, h } = resizeCanvasHiDPI(canvas);
      ctx.clearRect(0, 0, w, h);

      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#38bdf8';

      if (state.analyser && !state.webAudioBypassed && state.isPlaying) {
        state.analyser.getByteFrequencyData(bins);
      } else {
        phase += state.isPlaying ? 0.08 : 0.015;
        for (let i = 0; i < bins.length; i++) {
          const base = state.isPlaying
            ? 85 + Math.sin(phase + i * 0.35) * 55 + Math.cos(phase * 1.4 - i * 0.2) * 35
            : 18 + Math.sin(phase + i * 0.3) * 8;
          bins[i] = Math.max(8, Math.min(240, base));
        }
      }

      if (state.vizMode === 'bars') {
        const count = 32;
        const gap = Math.max(2, w * 0.01);
        const barW = (w - gap * (count + 1)) / count;
        for (let i = 0; i < count; i++) {
          const val = bins[i] / 255;
          const bh = Math.max(4, val * (h - 14));
          ctx.fillStyle = accent;
          ctx.globalAlpha = 0.45 + val * 0.55;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(gap + i * (barW + gap), h - bh, barW, bh, 3);
          else ctx.rect(gap + i * (barW + gap), h - bh, barW, bh);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      } else if (state.vizMode === 'wave') {
        ctx.beginPath();
        ctx.strokeStyle = accent;
        ctx.lineWidth = Math.max(2, w * 0.008);
        const slice = w / (bins.length - 1);
        for (let i = 0; i < bins.length; i++) {
          const val = (bins[i] / 255) - 0.5;
          const y = h / 2 + val * (h * 0.72);
          if (i === 0) ctx.moveTo(0, y);
          else ctx.lineTo(i * slice, y);
        }
        ctx.stroke();
      } else {
        const avg = bins.reduce((a, b) => a + b, 0) / bins.length / 255;
        const radius = Math.min(w, h) * (0.18 + avg * 0.28);
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, radius, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.28 + avg * 0.45;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = accent;
        ctx.stroke();
      }
    }
    requestAnimationFrame(draw);
  }

  // =========================================================
  // Playback Controls (<1s start, non-destructive watchdog)
  // =========================================================
  function setBuffering(val) {
    state.isBuffering = val;
    $('btn-play-pause')?.classList.toggle('is-buffering', val);
    $('btn-mini-play')?.classList.toggle('is-buffering', val);
    $('btn-zen-play')?.classList.toggle('is-buffering', val);
  }

  function updatePlayingCardInPlace() {
    const currentSong = SONGS[state.currentIndex];
    document.querySelectorAll('.track-card').forEach((card) => {
      const id = Number(card.dataset.id);
      const isCurrent = currentSong && id === currentSong.id;
      card.classList.toggle('playing', Boolean(isCurrent));
      const art = card.querySelector('.track-art');
      if (art) {
        if (isCurrent && state.isPlaying) {
          art.innerHTML = '<span class="eq-mini" aria-hidden="true"><span></span><span></span><span></span></span>';
        } else {
          const song = SONGS.find((s) => s.id === id);
          art.textContent = song ? song.title.slice(0, 2).toUpperCase() : '♪';
        }
      }
      const likeBtn = card.querySelector('.btn-card-like');
      if (likeBtn) {
        const liked = state.liked.has(id);
        likeBtn.textContent = liked ? '💙' : '🤍';
        likeBtn.setAttribute('aria-pressed', liked ? 'true' : 'false');
      }
    });
  }

  async function playTrackByIndex(index) {
    if (index < 0 || index >= SONGS.length) return;
    const song = SONGS[index];
    const isDownloaded = state.downloadedMap.has(song.id);

    // Block streaming un-downloaded tracks when Offline Mode is active
    if (state.offlineMode && !isDownloaded) {
      showToast('Not downloaded — exit Offline Mode while online to save it');
      return;
    }

    // Prefer IndexedDB offline blob URL (instant 0ms playback, zero internet!)
    let targetSrc = song.src;
    let usingOfflineBlob = false;
    if (window.AK_OFFLINE && isDownloaded) {
      try {
        const localUrl = await window.AK_OFFLINE.getPlayableUrl(song.id);
        if (localUrl) {
          targetSrc = localUrl;
          usingOfflineBlob = true;
        }
      } catch {}
    }

    const resolvedTarget = usingOfflineBlob ? targetSrc : new URL(targetSrc, location.href).href;
    state.currentIndex = index;
    state.retryCount = 0;
    state.loopA = null;
    state.loopB = null;
    lastProgressAt = Date.now();
    updateABStatus();
    if (!usingOfflineBlob) abortBackgroundPrewarms(song.src);
    clearTimeout(stallWatchdog);

    ensureAudioContext(usingOfflineBlob ? location.href : song.src);
    audio.muted = false;
    audio.volume = state.savedVolume;
    audio.preload = 'auto';
    if (audio.src !== resolvedTarget) {
      audio.src = targetSrc;
    } else {
      audio.currentTime = 0;
    }
    audio.playbackRate = Number($('speed-select').value || 1);
    setBuffering(!usingOfflineBlob);

    if (!usingOfflineBlob) {
      stallWatchdog = setTimeout(() => {
        const noProgress = Date.now() - lastProgressAt >= 4800;
        if (state.currentIndex === index && !audio.paused && audio.readyState < 2 && audio.networkState !== 2 && noProgress) {
          const resumeAt = audio.currentTime || 0;
          audio.src = song.src;
          if (resumeAt > 0) audio.currentTime = resumeAt;
          audio.play().catch(() => {});
        }
      }, 5000);
    }

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          clearTimeout(stallWatchdog);
          setBuffering(false);
          state.isPlaying = true;
          updatePlayerUI();
          updatePlayingCardInPlace();
          preloadNextSong();
        })
        .catch((err) => {
          clearTimeout(stallWatchdog);
          setBuffering(false);
          if (err && err.name === 'AbortError') return;
          state.isPlaying = false;
          updatePlayerUI();
          updatePlayingCardInPlace();
        });
    }

    state.recent = [song.id, ...state.recent.filter((id) => id !== song.id)].slice(0, 25);
    saveJSON(STORAGE_KEYS.recent, state.recent);
    state.stats.plays += 1;
    state.stats.trackCounts[song.id] = (state.stats.trackCounts[song.id] || 0) + 1;
    saveJSON(STORAGE_KEYS.stats, state.stats);

    updatePlayerUI();
    updatePlayingCardInPlace();
    renderStats();
    updateMediaSession(song);
    loadLyricsForSong(song);
  }

  function togglePlayPause() {
    if (state.currentIndex === -1) {
      if (SONGS.length) playTrackByIndex(0);
      return;
    }
    if (audio.paused) {
      ensureAudioContext(audio.src);
      audio.muted = false;
      audio.volume = state.savedVolume;
      updateMuteUI();
      audio.play().catch((err) => {
        if (err && err.name !== 'AbortError') showToast('Tap a track to play');
      });
    } else {
      audio.pause();
    }
  }

  function getNextIndex(fromEnd = false) {
    if (!SONGS.length) return -1;
    if (fromEnd && state.repeat === 'one') return state.currentIndex;
    if (state.queue.length > 0 && fromEnd) {
      const nextId = state.queue[0];
      const qIdx = SONGS.findIndex((s) => s.id === nextId);
      if (qIdx !== -1) return qIdx;
    }
    if (state.shuffle) {
      if (SONGS.length === 1) return 0;
      let rand;
      do {
        rand = Math.floor(Math.random() * SONGS.length);
      } while (rand === state.currentIndex);
      return rand;
    }
    const next = state.currentIndex + 1;
    if (next >= SONGS.length) return state.repeat === 'all' || !fromEnd ? 0 : -1;
    return next;
  }

  function playNext(fromEnd = false) {
    if (state.queue.length > 0) {
      const nextId = state.queue.shift();
      renderQueue();
      const qIdx = SONGS.findIndex((s) => s.id === nextId);
      if (qIdx !== -1) {
        playTrackByIndex(qIdx);
        return;
      }
    }
    const nextIdx = getNextIndex(fromEnd);
    if (nextIdx !== -1) playTrackByIndex(nextIdx);
  }

  function playPrev() {
    if (audio.currentTime > 4) {
      audio.currentTime = 0;
      return;
    }
    if (!SONGS.length) return;
    const prevIdx = (state.currentIndex - 1 + SONGS.length) % SONGS.length;
    playTrackByIndex(prevIdx);
  }

  function toggleLike(songId) {
    if (state.liked.has(songId)) state.liked.delete(songId);
    else state.liked.add(songId);
    saveJSON(STORAGE_KEYS.liked, Array.from(state.liked));
    $('liked-count-badge').textContent = String(state.liked.size);
    updatePlayerUI();
    if (state.view === 'liked') renderTracklist();
    else updatePlayingCardInPlace();
    renderStats();
  }

  function updateMuteUI() {
    const muted = audio.muted || audio.volume === 0;
    const btn = $('btn-mute');
    if (btn) {
      btn.textContent = muted ? '🔇' : audio.volume < 0.45 ? '🔉' : '🔊';
      btn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      btn.setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
    }
  }

  function updateMediaSession(song) {
    if (!('mediaSession' in navigator) || !song) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: song.title,
      artist: song.singer,
      album: song.movie,
      artwork: [{ src: 'assets/logo.png', sizes: '512x512', type: 'image/png' }]
    });
    navigator.mediaSession.setActionHandler('play', togglePlayPause);
    navigator.mediaSession.setActionHandler('pause', togglePlayPause);
    navigator.mediaSession.setActionHandler('previoustrack', playPrev);
    navigator.mediaSession.setActionHandler('nexttrack', () => playNext(false));
  }

  // =========================================================
  // UI Rendering (4-Tier Search Ranking + Sort + Non-nested HTML)
  // =========================================================
  function getFilteredTracks() {
    let list = SONGS.slice();

    if (state.offlineMode || state.view === 'offline') {
      list = list.filter((s) => state.downloadedMap.has(s.id));
    } else if (state.view === 'liked') {
      list = list.filter((s) => state.liked.has(s.id));
    } else if (state.view === 'recent') {
      list = state.recent.map((id) => SONGS.find((s) => s.id === id)).filter(Boolean);
    } else if (state.view === 'playlists' && state.activePlaylistId) {
      const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
      list = pl ? pl.trackIds.map((id) => SONGS.find((s) => s.id === id)).filter(Boolean) : [];
    }

    if (state.activeCategory === 'AK AKASH Special') {
      list = list.filter((s) => s.special);
    } else if (state.activeCategory !== 'All') {
      const cat = state.activeCategory.toLowerCase();
      list = list.filter((s) => s.singer.toLowerCase().includes(cat) || s.mood.toLowerCase() === cat);
    }

    if (state.searchQuery.trim()) {
      const q = state.searchQuery.trim().toLowerCase();
      const getRank = (s) => {
        const title = s.title.toLowerCase();
        if (title.startsWith(q)) return 0;
        if (title.split(/\s+/).some((w) => w.startsWith(q))) return 1;
        if (title.includes(q)) return 2;
        if (s.movie.toLowerCase().includes(q) || s.singer.toLowerCase().includes(q)) return 3;
        return 99;
      };
      list = list
        .map((s) => ({ s, rank: getRank(s) }))
        .filter((item) => item.rank < 99)
        .sort((a, b) => a.rank - b.rank || a.s.title.localeCompare(b.s.title))
        .map((item) => item.s);
    } else if (state.sortBy === 'az') {
      list.sort((a, b) => a.title.localeCompare(b.title));
    } else if (state.sortBy === 'za') {
      list.sort((a, b) => b.title.localeCompare(a.title));
    } else if (state.sortBy === 'movie') {
      list.sort((a, b) => a.movie.localeCompare(b.movie) || a.title.localeCompare(b.title));
    } else if (state.sortBy === 'singer') {
      list.sort((a, b) => a.singer.localeCompare(b.singer) || a.title.localeCompare(b.title));
    }

    return list;
  }

  function renderCategoryChips() {
    const categories = [
      'All',
      'AK AKASH Special',
      'Sid Sriram',
      'Yuvan Shankar Raja',
      'Sai Abhyankkar',
      'Hiphop Tamizha',
      'Independent'
    ];
    const container = $('category-chips');
    container.innerHTML = categories
      .map(
        (cat) =>
          `<button class="chip-btn ${state.activeCategory === cat ? 'active' : ''}" data-cat="${escapeHTML(cat)}" type="button" aria-pressed="${state.activeCategory === cat ? 'true' : 'false'}">${escapeHTML(cat)}</button>`
      )
      .join('');

    container.querySelectorAll('.chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeCategory = btn.dataset.cat;
        renderCategoryChips();
        renderTracklist();
      });
    });
  }

  function renderTracklist() {
    const list = getFilteredTracks();
    const container = $('track-list');
    const q = state.searchQuery.trim();
    $('track-count-label').textContent = q
      ? `${list.length} match${list.length === 1 ? '' : 'es'} for "${q}"`
      : `${list.length} track${list.length === 1 ? '' : 's'}`;

    if (!list.length) {
      if (state.offlineMode || state.view === 'offline') {
        container.innerHTML = `
          <div class="offline-empty">
            <div style="font-size:2rem">📥</div>
            <strong>No songs downloaded for Offline Mode yet</strong>
            <p class="muted-text small-text">Connect to the internet, switch to Online Mode, and tap ⬇ on any song (or "Save Next 5") to store it inside app storage.</p>
            <button id="btn-empty-go-online" class="btn-primary btn-sm" type="button">🌐 Switch to Online Mode</button>
          </div>
        `;
        $('btn-empty-go-online')?.addEventListener('click', () => setOfflineMode(false, false));
      } else {
        container.innerHTML = '<p class="muted-text">No songs match this filter.</p>';
      }
      return;
    }

    const currentSong = SONGS[state.currentIndex];
    const inPlaylist = state.view === 'playlists' && state.activePlaylistId;

    container.innerHTML = list
      .map((song) => {
        const isCurrent = currentSong && currentSong.id === song.id;
        const isLiked = state.liked.has(song.id);
        const isSaved = state.downloadedMap.has(song.id);
        const isDl = state.downloadingIds.has(song.id);
        const dlLabel = isDl ? '⏳' : isSaved ? '✓' : '⬇';
        const dlTitle = isSaved ? 'Saved offline (click to remove)' : 'Download for Offline Mode';
        const dlCls = isDl ? 'downloading' : isSaved ? 'saved' : '';
        const initials = song.title.slice(0, 2).toUpperCase();
        const artContent = isCurrent && state.isPlaying
          ? '<span class="eq-mini" aria-hidden="true"><span></span><span></span><span></span></span>'
          : escapeHTML(initials);
        const removePlBtn = inPlaylist
          ? `<button class="icon-btn btn-card-rm-pl" data-id="${song.id}" type="button" title="Remove from playlist" aria-label="Remove ${escapeHTML(song.title)} from playlist">✕</button>`
          : '';
        return `
          <article class="track-card ${isCurrent ? 'playing' : ''}" data-id="${song.id}">
            <button class="track-main-btn" data-id="${song.id}" type="button" aria-label="Play ${escapeHTML(song.title)} by ${escapeHTML(song.singer)}">
              <div class="track-art" style="background:${song.gradient}" aria-hidden="true">${artContent}</div>
              <div class="track-info">
                <div class="track-title">${highlightMatch(song.title, q)}</div>
                <div class="track-sub">${escapeHTML(song.movie)} · ${escapeHTML(song.singer)}${isSaved && !state.offlineMode ? ' · ✓ Saved' : ''}</div>
              </div>
            </button>
            <div class="track-actions">
              ${removePlBtn}
              <button class="icon-btn btn-card-dl ${dlCls}" data-id="${song.id}" type="button" title="${dlTitle}" aria-label="${dlTitle}">${dlLabel}</button>
              <button class="icon-btn btn-card-queue" data-id="${song.id}" type="button" title="Add to Queue" aria-label="Add ${escapeHTML(song.title)} to queue">＋</button>
              <button class="icon-btn btn-card-like" data-id="${song.id}" type="button" title="Like" aria-label="Like ${escapeHTML(song.title)}" aria-pressed="${isLiked ? 'true' : 'false'}">${isLiked ? '💙' : '🤍'}</button>
            </div>
          </article>
        `;
      })
      .join('');

    container.querySelectorAll('.track-card').forEach((card) => {
      const id = Number(card.dataset.id);
      const songIdx = SONGS.findIndex((s) => s.id === id);

      card.addEventListener('pointerenter', () => {
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => {
          if (songIdx !== -1 && !state.downloadedMap.has(id) && !state.offlineMode) prewarm(SONGS[songIdx].src);
        }, 120);
      });
      card.addEventListener('pointerleave', () => clearTimeout(hoverTimer));
      card.addEventListener('pointerdown', () => {
        if (songIdx !== -1 && !state.downloadedMap.has(id) && !state.offlineMode) prewarm(SONGS[songIdx].src);
      });

      card.querySelector('.track-main-btn')?.addEventListener('click', () => {
        if (songIdx !== -1) playTrackByIndex(songIdx);
      });
      card.querySelector('.btn-card-dl')?.addEventListener('click', () => {
        if (songIdx !== -1) toggleDownloadTrack(SONGS[songIdx]);
      });
      card.querySelector('.btn-card-queue')?.addEventListener('click', () => {
        state.queue.push(id);
        renderQueue();
        updateUpNextHint();
        showToast('Added to Up Next');
      });
      card.querySelector('.btn-card-like')?.addEventListener('click', () => {
        toggleLike(id);
      });
      card.querySelector('.btn-card-rm-pl')?.addEventListener('click', () => {
        const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
        if (!pl) return;
        pl.trackIds = pl.trackIds.filter((tid) => tid !== id);
        saveJSON(STORAGE_KEYS.playlists, state.playlists);
        renderPlaylists();
        renderTracklist();
        showToast('Removed from playlist');
      });
    });
  }

  function updateUpNextHint() {
    const hint = $('up-next-hint');
    if (!hint) return;
    if (state.currentIndex === -1) { hint.textContent = ''; return; }
    const nextIdx = getNextIndex(true);
    const nextSong = nextIdx >= 0 ? SONGS[nextIdx] : null;
    hint.textContent = nextSong ? `Up Next: ${nextSong.title}` : '';
  }

  function updatePlayerUI() {
    const song = SONGS[state.currentIndex];
    const playIcon = state.isPlaying ? '⏸' : '▶';

    $('btn-play-pause').textContent = playIcon;
    $('btn-play-pause').setAttribute('aria-label', state.isPlaying ? 'Pause' : 'Play');
    $('btn-mini-play').textContent = playIcon;
    $('btn-zen-play').textContent = playIcon;

    $('btn-shuffle').classList.toggle('active', state.shuffle);
    $('btn-shuffle').setAttribute('aria-pressed', state.shuffle ? 'true' : 'false');
    $('btn-zen-shuffle').classList.toggle('active', state.shuffle);
    $('btn-zen-shuffle').setAttribute('aria-pressed', state.shuffle ? 'true' : 'false');

    const repActive = state.repeat !== 'off';
    const repText = state.repeat === 'one' ? '🔂' : '🔁';
    $('btn-repeat').textContent = repText;
    $('btn-repeat').classList.toggle('active', repActive);
    $('btn-repeat').setAttribute('aria-label', `Repeat mode: ${state.repeat}`);
    $('btn-zen-repeat').textContent = repText;
    $('btn-zen-repeat').classList.toggle('active', repActive);
    $('btn-zen-repeat').setAttribute('aria-label', `Repeat mode: ${state.repeat}`);

    updateUpNextHint();
    updateMuteUI();

    if (!song) return;
    const isLiked = state.liked.has(song.id);
    const heart = isLiked ? '💙' : '🤍';
    const initials = song.title.slice(0, 2).toUpperCase();

    $('player-title').textContent = song.title;
    $('player-artist').textContent = `${song.movie} · ${song.singer}`;
    $('player-art').textContent = initials;
    $('player-art').style.background = song.gradient;
    $('btn-like-current').textContent = heart;
    $('btn-like-current').setAttribute('aria-pressed', isLiked ? 'true' : 'false');

    $('mini-title').textContent = song.title;
    $('mini-artist').textContent = song.singer;
    $('mini-art').textContent = initials;
    $('mini-art').style.background = song.gradient;
    $('btn-mini-like').textContent = heart;
    $('btn-mini-like').setAttribute('aria-pressed', isLiked ? 'true' : 'false');

    $('zen-title').textContent = song.title;
    $('zen-artist').textContent = `${song.movie} · ${song.singer}`;
    $('zen-art').textContent = initials;
    $('zen-art').style.background = song.gradient;
    $('btn-zen-like').textContent = heart;
    $('btn-zen-like').setAttribute('aria-pressed', isLiked ? 'true' : 'false');

    if ($('vocal-mini-song')) {
      $('vocal-mini-song').textContent = `${song.title} — ${song.movie}`;
    }
  }

  function renderQueue() {
    const container = $('queue-list');
    if (!state.queue.length) {
      container.innerHTML = '<div class="muted-text small-text">Queue is empty. Click ＋ on any track.</div>';
      return;
    }
    container.innerHTML = state.queue
      .map((id, idx) => {
        const s = SONGS.find((x) => x.id === id);
        if (!s) return '';
        return `
          <div class="queue-item">
            <span class="queue-item-title">${escapeHTML(s.title)}</span>
            <button class="icon-btn btn-rm-queue" data-qidx="${idx}" type="button" aria-label="Remove ${escapeHTML(s.title)} from queue">✕</button>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.btn-rm-queue').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.queue.splice(Number(btn.dataset.qidx), 1);
        renderQueue();
        updateUpNextHint();
      });
    });
  }

  function renderPlaylists() {
    const grid = $('playlists-grid');
    const delBtn = $('btn-delete-playlist');
    if (!state.playlists.length) {
      grid.innerHTML = '<span class="muted-text small-text">No playlists yet. Click + New or ＋ Add Playing!</span>';
      if (delBtn) delBtn.classList.add('hidden');
      return;
    }
    if (!state.activePlaylistId || !state.playlists.some((p) => p.id === state.activePlaylistId)) {
      state.activePlaylistId = state.playlists[0].id;
    }
    if (delBtn) delBtn.classList.remove('hidden');
    grid.innerHTML = state.playlists
      .map(
        (pl) =>
          `<button class="chip-btn ${state.activePlaylistId === pl.id ? 'active' : ''}" data-pl="${pl.id}" type="button" aria-pressed="${state.activePlaylistId === pl.id ? 'true' : 'false'}">${escapeHTML(pl.name)} (${pl.trackIds.length})</button>`
      )
      .join('');

    grid.querySelectorAll('[data-pl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activePlaylistId = btn.dataset.pl;
        renderPlaylists();
        renderTracklist();
      });
    });
  }

  function renderStats() {
    const topEntry = Object.entries(state.stats.trackCounts || {}).sort((a, b) => b[1] - a[1])[0];
    const topSong = topEntry ? SONGS.find((s) => s.id === Number(topEntry[0])) : null;
    const mins = Math.floor((state.stats.seconds || 0) / 60);
    $('stats-summary').innerHTML = `
      <div><strong>${state.stats.plays || 0}</strong><br><span class="muted-text">Total Plays</span></div>
      <div><strong>${mins} min</strong><br><span class="muted-text">Listening Time</span></div>
      <div><strong>${state.liked.size}</strong><br><span class="muted-text">Liked Songs</span></div>
      <div><strong>${topSong ? escapeHTML(topSong.title) : '—'}</strong><br><span class="muted-text">Top Track</span></div>
    `;
  }

  // =========================================================
  // Lyrics (LRCLIB + Custom LRC + Tanglish)
  // =========================================================
  function parseLRC(lrcText) {
    const lines = [];
    const regex = /\[(\d{2}):(\d{2}(?:\.\d+)?)\](.*)/;
    for (const raw of String(lrcText).split('\n')) {
      const m = raw.match(regex);
      if (m) {
        const time = Number(m[1]) * 60 + Number(m[2]);
        const text = m[3].trim();
        if (text) lines.push({ time, text });
      } else if (raw.trim() && !raw.startsWith('[')) {
        lines.push({ time: null, text: raw.trim() });
      }
    }
    return lines;
  }

  function renderLyrics() {
    const boxes = [$('lyrics-container'), $('zen-lyrics-list')];
    if (!state.parsedLyrics.length) {
      boxes.forEach((b) => {
        if (b) b.innerHTML = '<div class="muted-text small-text">No lyrics loaded yet.</div>';
      });
      return;
    }

    const html = state.parsedLyrics
      .map((line, idx) => {
        const display = state.tanglish ? tamilToTanglish(line.text) : line.text;
        return `<button class="lyric-line ${idx === state.activeLyricIdx ? 'active' : ''}" data-lidx="${idx}" type="button">${escapeHTML(display)}</button>`;
      })
      .join('');

    boxes.forEach((b) => {
      if (!b) return;
      b.innerHTML = html;
      b.querySelectorAll('.lyric-line').forEach((el) => {
        el.addEventListener('click', () => {
          const item = state.parsedLyrics[Number(el.dataset.lidx)];
          if (item && item.time !== null && Number.isFinite(audio.duration)) {
            audio.currentTime = item.time;
          }
        });
      });
    });
  }

  function syncActiveLyric(currentTime) {
    if (!state.parsedLyrics.length) return;
    let active = -1;
    for (let i = 0; i < state.parsedLyrics.length; i++) {
      const t = state.parsedLyrics[i].time;
      if (t !== null && currentTime >= t) active = i;
    }
    if (active !== state.activeLyricIdx) {
      state.activeLyricIdx = active;
      [$('lyrics-container'), $('zen-lyrics-list')].forEach((box) => {
        if (!box) return;
        box.querySelectorAll('.lyric-line').forEach((el, idx) => {
          el.classList.toggle('active', idx === active);
          if (idx === active) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
      });
    }
  }

  const LYRICS_CACHE_KEY = 'ak_akash_lyrics_cache';
  const lyricsCache = loadJSON(LYRICS_CACHE_KEY, {});
  let lyricsReqSeq = 0;

  async function queryLRCLIB(query) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`);
        if (res.status === 429 || res.status >= 500) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        if (!res.ok) return [];
        const items = await res.json();
        return Array.isArray(items) ? items : [];
      } catch {
        if (attempt === 0) await new Promise((r) => setTimeout(r, 250));
      }
    }
    return [];
  }

  async function fetchBestLyrics(song) {
    const queries = [];
    if (song.lyricQuery) queries.push(song.lyricQuery);
    const isIndep = /independent/i.test(song.movie || '');
    if (song.movie && !isIndep) queries.push(`${song.title} ${song.movie}`);
    const primarySinger = (song.singer || '').split(',')[0].trim();
    if (primarySinger) queries.push(`${song.title} ${primarySinger}`);
    queries.push(song.title);

    let plainFallback = null;
    for (const q of [...new Set(queries)]) {
      const items = await queryLRCLIB(q);
      const synced = items.find((x) => x.syncedLyrics);
      if (synced) return { raw: synced.syncedLyrics, synced: true };
      if (!plainFallback) {
        const plain = items.find((x) => x.plainLyrics);
        if (plain) plainFallback = { raw: plain.plainLyrics, synced: false };
      }
    }
    return plainFallback;
  }

  async function loadLyricsForSong(song, forceRefresh = false) {
    if (!song) return;
    const mySeq = ++lyricsReqSeq;
    state.activeLyricIdx = -1;

    if (state.customLyrics[song.id]) {
      $('lyrics-status').textContent = 'Custom lyrics loaded.';
      state.parsedLyrics = parseLRC(state.customLyrics[song.id]);
      renderLyrics();
      return;
    }

    if (!forceRefresh && lyricsCache[song.id]) {
      const cached = lyricsCache[song.id];
      $('lyrics-status').textContent = cached.synced ? 'Synced lyrics (cached)' : 'Lyrics (cached)';
      state.parsedLyrics = parseLRC(cached.raw);
      renderLyrics();
      return;
    }

    $('lyrics-status').textContent = `Loading lyrics for "${song.title}"...`;
    state.parsedLyrics = [];
    renderLyrics();

    const found = await fetchBestLyrics(song);
    if (mySeq !== lyricsReqSeq) return; // Ignore stale response after rapid track switch

    if (!found) {
      $('lyrics-status').textContent = 'No lyrics on LRCLIB for this track. You can paste or import .lrc!';
      renderLyrics();
      return;
    }

    lyricsCache[song.id] = found;
    saveJSON(LYRICS_CACHE_KEY, lyricsCache);
    $('lyrics-status').textContent = found.synced ? 'Synced lyrics from LRCLIB' : 'Plain lyrics from LRCLIB';
    state.parsedLyrics = parseLRC(found.raw);
    renderLyrics();
  }

  // =========================================================
  // Procedural Web Audio Ambient Mixer
  // =========================================================
  function createNoiseBuffer(ctx, type) {
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      if (type === 'brown' || type === 'ocean') {
        data[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = data[i];
        data[i] *= 3.2;
      } else if (type === 'vinyl') {
        data[i] = Math.random() > 0.996 ? (Math.random() * 2 - 1) * 0.7 : white * 0.03;
      } else {
        data[i] = white * 0.28;
      }
    }
    return buffer;
  }

  function toggleAmbient(kind) {
    ensureAudioContext();
    const ctx = state.audioCtx;
    if (!ctx) return;

    const btn = document.querySelector(`.ambient-toggle[data-ambient="${kind}"]`);
    const volSlider = document.querySelector(`[data-ambient-vol="${kind}"]`);
    const vol = volSlider ? Number(volSlider.value) : 0.35;

    if (state.ambientNodes[kind]) {
      try { state.ambientNodes[kind].src.stop(); } catch {}
      try { state.ambientNodes[kind].gain.disconnect(); } catch {}
      delete state.ambientNodes[kind];
      if (btn) {
        btn.classList.remove('active');
        btn.setAttribute('aria-pressed', 'false');
      }
      return;
    }

    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, kind);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = kind === 'rain' ? 'bandpass' : 'lowpass';
    filter.frequency.value = kind === 'rain' ? 1200 : kind === 'ocean' ? 420 : 800;

    const gain = ctx.createGain();
    gain.gain.value = vol;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();

    state.ambientNodes[kind] = { src, gain };
    if (btn) {
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
    }
  }

  function stopAllAmbient() {
    Object.keys(state.ambientNodes).forEach((kind) => toggleAmbient(kind));
    showToast('Ambient mixer stopped');
  }

  // =========================================================
  // Timers (Pomodoro & Smooth-Fade Sleep Timer)
  // =========================================================
  function updatePomoDisplay() {
    const m = Math.floor(state.pomoSeconds / 60);
    const s = state.pomoSeconds % 60;
    $('pomo-display').textContent = `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }

  function togglePomodoro() {
    if (state.pomoTimer) {
      clearInterval(state.pomoTimer);
      state.pomoTimer = null;
      $('btn-pomo-start').textContent = 'Start';
      return;
    }
    $('btn-pomo-start').textContent = 'Pause';
    state.pomoTimer = setInterval(() => {
      state.pomoSeconds -= 1;
      if (state.pomoSeconds <= 0) {
        clearInterval(state.pomoTimer);
        state.pomoTimer = null;
        $('btn-pomo-start').textContent = 'Start';
        if (window.AK_SFX) window.AK_SFX.play('success');
        showToast('Pomodoro session complete!');
        state.pomoSeconds = 25 * 60;
      }
      updatePomoDisplay();
    }, 1000);
  }

  function formatSleepClock(totalSec) {
    const m = Math.floor(totalSec / 60);
    const s = Math.floor(totalSec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function setSleepTimer(minutes) {
    clearInterval(state.sleepTimer);
    state.sleepTimer = null;
    state.sleepMinutes = minutes;

    document.querySelectorAll('[data-sleep]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.sleep) === minutes);
    });

    if (!Number.isFinite(minutes) || minutes <= 0) {
      $('sleep-display').textContent = 'Off';
      $('sleep-status').textContent = 'Sleep timer: Off';
      audio.volume = state.savedVolume;
      return;
    }

    const baseVol = Number($('volume-slider').value || 0.9);
    state.savedVolume = baseVol;
    let remainingSec = Math.round(minutes * 60);
    const renderSleep = () => {
      $('sleep-display').textContent = formatSleepClock(remainingSec);
      const minsLeft = Math.ceil(remainingSec / 60);
      $('sleep-status').textContent =
        remainingSec > 60
          ? `${minsLeft} min remaining (fades out, mutes & pauses)`
          : remainingSec <= 10
            ? `${remainingSec}s — fading out gently...`
            : `${remainingSec}s remaining`;
    };
    renderSleep();

    state.sleepTimer = setInterval(() => {
      remainingSec -= 1;
      if (remainingSec > 0 && remainingSec <= 10 && !audio.muted) {
        audio.volume = Math.max(0, (remainingSec / 10) * baseVol);
      }
      if (remainingSec <= 0) {
        clearInterval(state.sleepTimer);
        state.sleepTimer = null;
        audio.muted = true;
        audio.pause();
        audio.volume = baseVol;
        updateMuteUI();
        $('sleep-display').textContent = '00:00';
        $('sleep-status').textContent = 'Sleep timer ended — music muted & paused';
        showToast('Sleep timer ended — music muted & paused');
        return;
      }
      renderSleep();
    }, 1000);
  }

  // =========================================================
  // A-B Loop & Self-Check
  // =========================================================
  function updateABStatus() {
    const el = $('ab-status');
    if (state.loopA !== null && state.loopB !== null) {
      el.textContent = `A–B Loop: ${formatTime(state.loopA)} → ${formatTime(state.loopB)}`;
    } else if (state.loopA !== null) {
      el.textContent = `A set at ${formatTime(state.loopA)} (Set B)`;
    } else {
      el.textContent = 'A–B Loop: Off';
    }
  }

  function runSelfCheck() {
    const issues = [];
    if (!SONGS.length) issues.push('No tracks in SONGS_DATA');
    if (!audio) issues.push('Missing #audio-engine');
    const missingSrc = SONGS.filter((s) => !s.src).length;
    if (missingSrc) issues.push(`${missingSrc} tracks missing src`);

    const vStarts = SONGS.filter((s) => s.title.toLowerCase().startsWith('v')).length;
    const msg = issues.length
      ? `Issues: ${issues.join(', ')}`
      : `OK · ${SONGS.length} tracks · V-start: ${vStarts} · Primed: ${prewarmedUrls.size} · WebAudio: ${state.webAudioBypassed ? 'Fallback' : 'Active'} · SFX: ${window.AK_SFX?.isEnabled() ? 'ON' : 'OFF'}`;
    $('self-check-output').textContent = msg;
    showToast('All Systems Checked');
  }

  // =========================================================
  // Dialog Light-Dismiss Fallback
  // =========================================================
  function setupDialogDismiss(dialogEl) {
    if (!dialogEl) return;
    dialogEl.addEventListener('click', (e) => {
      if (e.target === dialogEl) dialogEl.close();
    });
  }

  // =========================================================
  // Event Wiring
  // =========================================================
  function bindEvents() {
    // Theme dots
    document.querySelectorAll('.theme-dot').forEach((dot) => {
      dot.addEventListener('click', () => applyTheme(dot.dataset.themeChoice));
    });

    // SFX toggle
    const syncSfxLabel = () => {
      const on = window.AK_SFX ? window.AK_SFX.isEnabled() : true;
      const btn = $('btn-sfx-toggle');
      if (btn) {
        btn.textContent = `🔊 Button Sounds: ${on ? 'ON' : 'OFF'}`;
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    };
    syncSfxLabel();
    $('btn-sfx-toggle').addEventListener('click', () => {
      if (!window.AK_SFX) return;
      window.AK_SFX.setEnabled(!window.AK_SFX.isEnabled());
      syncSfxLabel();
      showToast(`Button Sounds: ${window.AK_SFX.isEnabled() ? 'ON' : 'OFF'}`);
    });

    // Mobile sidebar drawer helpers
    const setMobileSidebar = (open) => {
      if (open) $('studio-panel').classList.remove('open');
      $('sidebar').classList.toggle('open', open);
      $('mobile-backdrop').classList.toggle('hidden', !open);
      $('btn-mobile-menu')?.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    $('btn-mobile-menu')?.addEventListener('click', () => setMobileSidebar(true));
    $('btn-close-sidebar')?.addEventListener('click', () => setMobileSidebar(false));
    $('mobile-backdrop')?.addEventListener('click', () => {
      setMobileSidebar(false);
      $('studio-panel').classList.remove('open');
    });

    // Sidebar nav
    document.querySelectorAll('.nav-item').forEach((item) => {
      item.addEventListener('click', () => {
        state.view = item.dataset.view;
        document.querySelectorAll('.nav-item').forEach((n) => {
          const active = n === item;
          n.classList.toggle('active', active);
          if (active) n.setAttribute('aria-current', 'page');
          else n.removeAttribute('aria-current');
        });
        $('playlists-bar').classList.toggle('hidden', state.view !== 'playlists');
        const titles = { home: 'All Songs', search: 'Search Library', liked: 'Liked Songs', playlists: 'Playlists', recent: 'Recently Played', offline: 'Offline Song Vault' };
        $('view-title').textContent = state.offlineMode ? 'Offline Songs (App Storage)' : (titles[state.view] || 'All Songs');
        updateOfflineBannerUI();
        setMobileSidebar(false);
        if (state.view === 'search') $('search-input').focus();
        renderPlaylists();
        renderTracklist();
      });
    });

    // Mobile bottom nav (5 tabs: Home, Search, Liked, Studio, More)
    document.querySelectorAll('.mobile-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mv = btn.dataset.mobView;
        if (mv === 'menu') {
          setMobileSidebar(true);
          return;
        }
        setMobileSidebar(false);
        document.querySelectorAll('.mobile-nav-btn').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          if (active) b.setAttribute('aria-current', 'page');
          else b.removeAttribute('aria-current');
        });
        if (mv === 'studio') {
          $('studio-panel').classList.add('open');
          return;
        }
        $('studio-panel').classList.remove('open');
        const navBtn = document.querySelector(`.nav-item[data-view="${mv}"]`);
        if (navBtn) navBtn.click();
      });
    });

    // Studio drawer open/close
    $('btn-toggle-studio').addEventListener('click', () => {
      const open = $('studio-panel').classList.toggle('open');
      $('btn-toggle-studio').setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    $('btn-open-studio-desktop').addEventListener('click', () => $('studio-panel').classList.add('open'));
    $('btn-close-studio').addEventListener('click', () => {
      $('studio-panel').classList.remove('open');
      $('btn-toggle-studio').setAttribute('aria-expanded', 'false');
    });

    // Studio tabs with ARIA keyboard arrows
    const tabButtons = Array.from(document.querySelectorAll('.studio-tab'));
    const activateTab = (tab) => {
      tabButtons.forEach((t) => {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
        t.setAttribute('tabindex', active ? '0' : '-1');
      });
      document.querySelectorAll('.studio-tab-pane').forEach((p) => {
        p.classList.toggle('active', p.id === `tab-${tab.dataset.tab}`);
      });
    };
    tabButtons.forEach((tab, idx) => {
      tab.addEventListener('click', () => activateTab(tab));
      tab.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const next = tabButtons[(idx + (e.key === 'ArrowRight' ? 1 : -1) + tabButtons.length) % tabButtons.length];
          activateTab(next);
          next.focus();
        }
      });
    });

    // Search & Sort
    $('search-input').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      $('btn-clear-search').classList.toggle('hidden', !state.searchQuery);
      renderTracklist();
    });
    $('btn-clear-search').addEventListener('click', () => {
      state.searchQuery = '';
      $('search-input').value = '';
      $('btn-clear-search').classList.add('hidden');
      renderTracklist();
      $('search-input').focus();
    });
    $('sort-select').addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderTracklist();
    });

    // Hero buttons & Ace Studio Launch
    $('btn-play-all').addEventListener('click', () => {
      const list = getFilteredTracks();
      if (!list.length) return;
      const idx = SONGS.findIndex((s) => s.id === list[0].id);
      if (idx !== -1) playTrackByIndex(idx);
    });
    $('btn-surprise').addEventListener('click', () => {
      if (!SONGS.length) return;
      const idx = Math.floor(Math.random() * SONGS.length);
      playTrackByIndex(idx);
      showToast(`Playing ${SONGS[idx].title}`);
    });

    const openVocalStudio = () => {
      const idx = state.currentIndex >= 0 ? state.currentIndex : 0;
      const songId = SONGS[idx]?.id || 1;
      if (!audio.paused) audio.pause();
      location.href = `studio.html?song=${encodeURIComponent(songId)}`;
    };
    $('btn-hero-ace').addEventListener('click', openVocalStudio);
    $('btn-open-vocal-studio').addEventListener('click', openVocalStudio);
    $('btn-launch-vocal-modal').addEventListener('click', openVocalStudio);

    // Player controls
    $('btn-play-pause').addEventListener('click', togglePlayPause);
    $('btn-mini-play').addEventListener('click', (e) => { e.stopPropagation(); togglePlayPause(); });
    $('btn-zen-play').addEventListener('click', togglePlayPause);

    $('btn-next').addEventListener('click', () => playNext(false));
    $('btn-zen-next').addEventListener('click', () => playNext(false));
    $('btn-prev').addEventListener('click', playPrev);
    $('btn-zen-prev').addEventListener('click', playPrev);

    const toggleShuffle = () => {
      state.shuffle = !state.shuffle;
      updatePlayerUI();
      showToast(state.shuffle ? 'Shuffle On' : 'Shuffle Off');
    };
    $('btn-shuffle').addEventListener('click', toggleShuffle);
    $('btn-zen-shuffle').addEventListener('click', toggleShuffle);

    const cycleRepeat = () => {
      const order = ['off', 'all', 'one'];
      state.repeat = order[(order.indexOf(state.repeat) + 1) % order.length];
      updatePlayerUI();
      showToast(`Repeat: ${state.repeat.toUpperCase()}`);
    };
    $('btn-repeat').addEventListener('click', cycleRepeat);
    $('btn-zen-repeat').addEventListener('click', cycleRepeat);

    const likeCurrent = () => {
      const s = SONGS[state.currentIndex];
      if (s) toggleLike(s.id);
    };
    $('btn-like-current').addEventListener('click', likeCurrent);
    $('btn-mini-like').addEventListener('click', (e) => { e.stopPropagation(); likeCurrent(); });
    $('btn-zen-like').addEventListener('click', likeCurrent);

    // Seek, Volume & Mute
    const handleSeek = (val) => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = (Number(val) / 100) * audio.duration;
      }
    };
    $('seek-slider').addEventListener('input', (e) => handleSeek(e.target.value));
    $('zen-seek-slider').addEventListener('input', (e) => handleSeek(e.target.value));
    $('volume-slider').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      state.savedVolume = v;
      audio.volume = v;
      if (v > 0 && audio.muted) audio.muted = false;
      updateMuteUI();
    });
    $('btn-mute').addEventListener('click', () => {
      audio.muted = !audio.muted;
      if (!audio.muted && audio.volume === 0) {
        audio.volume = state.savedVolume > 0 ? state.savedVolume : 0.8;
        $('volume-slider').value = String(audio.volume);
      }
      updateMuteUI();
    });

    // Mini-player opens Zen Mode
    $('mini-player').addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      $('zen-dialog').showModal();
    });
    $('btn-zen-mode').addEventListener('click', () => $('zen-dialog').showModal());
    $('btn-close-zen').addEventListener('click', () => $('zen-dialog').close());

    // Visualizer & EQ
    document.querySelectorAll('[data-viz]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.vizMode = btn.dataset.viz;
        document.querySelectorAll('[data-viz]').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      });
    });

    $('eq-preset').addEventListener('change', (e) => {
      const gains = EQ_PRESETS[e.target.value] || EQ_PRESETS.flat;
      document.querySelectorAll('#eq-sliders input').forEach((inp, i) => {
        inp.value = gains[i];
        if (state.eqFilters[i]) state.eqFilters[i].gain.value = gains[i];
      });
      showToast(`EQ: ${e.target.value.toUpperCase()}`);
    });

    document.querySelectorAll('#eq-sliders input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const band = Number(inp.dataset.band);
        if (state.eqFilters[band]) state.eqFilters[band].gain.value = Number(inp.value);
      });
    });

    $('speed-select').addEventListener('change', (e) => {
      audio.playbackRate = Number(e.target.value);
      showToast(`Speed: ${e.target.value}x`);
    });

    // A-B Loop
    $('btn-loop-a').addEventListener('click', () => { state.loopA = audio.currentTime; updateABStatus(); });
    $('btn-loop-b').addEventListener('click', () => { state.loopB = audio.currentTime; updateABStatus(); });
    $('btn-loop-clear').addEventListener('click', () => { state.loopA = null; state.loopB = null; updateABStatus(); });

    // Lyrics & Tanglish
    const toggleTanglish = () => {
      state.tanglish = !state.tanglish;
      saveJSON(STORAGE_KEYS.tanglish, state.tanglish);
      const label = `Tanglish: ${state.tanglish ? 'ON' : 'OFF'}`;
      ['btn-tanglish-toggle', 'btn-zen-tanglish'].forEach((id) => {
        const el = $(id);
        if (el) {
          el.textContent = label;
          el.classList.toggle('active', state.tanglish);
          el.setAttribute('aria-pressed', state.tanglish ? 'true' : 'false');
        }
      });
      renderLyrics();
    };
    $('btn-tanglish-toggle').addEventListener('click', toggleTanglish);
    $('btn-zen-tanglish').addEventListener('click', toggleTanglish);

    $('btn-fetch-lyrics').addEventListener('click', () => {
      const target = SONGS[state.currentIndex] || SONGS[0];
      if (target) loadLyricsForSong(target, true);
    });
    $('btn-toggle-lrc-editor').addEventListener('click', () => {
      const hidden = $('lrc-editor-box').classList.toggle('hidden');
      $('btn-toggle-lrc-editor').setAttribute('aria-expanded', hidden ? 'false' : 'true');
    });
    $('btn-save-lrc').addEventListener('click', () => {
      const song = SONGS[state.currentIndex];
      if (!song) return showToast('Play a song first');
      state.customLyrics[song.id] = $('lrc-editor').value;
      saveJSON(STORAGE_KEYS.customLyrics, state.customLyrics);
      loadLyricsForSong(song);
      showToast('Custom lyrics saved');
    });
    $('btn-import-lrc').addEventListener('click', () => $('lrc-file-input').click());
    $('lrc-file-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        $('lrc-editor').value = reader.result;
        $('lrc-editor-box').classList.remove('hidden');
      };
      reader.readAsText(file);
    });

    // Ambient & Timers
    document.querySelectorAll('.ambient-toggle').forEach((btn) => {
      btn.addEventListener('click', () => toggleAmbient(btn.dataset.ambient));
    });
    document.querySelectorAll('[data-ambient-vol]').forEach((sl) => {
      sl.addEventListener('input', () => {
        const node = state.ambientNodes[sl.dataset.ambientVol];
        if (node) node.gain.gain.value = Number(sl.value);
      });
    });
    $('btn-stop-ambient').addEventListener('click', stopAllAmbient);

    $('btn-pomo-start').addEventListener('click', togglePomodoro);
    $('btn-pomo-reset').addEventListener('click', () => {
      clearInterval(state.pomoTimer);
      state.pomoTimer = null;
      state.pomoSeconds = 25 * 60;
      $('btn-pomo-start').textContent = 'Start';
      updatePomoDisplay();
    });
    document.querySelectorAll('[data-sleep]').forEach((btn) => {
      btn.addEventListener('click', () => setSleepTimer(Number(btn.dataset.sleep)));
    });
    $('btn-sleep-custom').addEventListener('click', () => {
      const val = Number($('sleep-custom-min').value);
      if (!Number.isFinite(val) || val < 0.5) {
        return showToast('Enter 0.5 or more minutes (e.g. 3.5)');
      }
      setSleepTimer(val);
      showToast(`Sleep timer set for ${val} min`);
    });

    // Queue & Stats
    $('btn-clear-queue').addEventListener('click', () => {
      state.queue = [];
      renderQueue();
      updateUpNextHint();
    });
    $('btn-reset-stats').addEventListener('click', () => {
      state.stats = { plays: 0, seconds: 0, trackCounts: {} };
      saveJSON(STORAGE_KEYS.stats, state.stats);
      renderStats();
      showToast('Stats reset');
    });
    $('btn-export-stats').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify({ stats: state.stats, liked: Array.from(state.liked), playlists: state.playlists }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'ak-akash-studio-backup.json';
      a.click();
    });
    $('btn-import-stats').addEventListener('click', () => $('stats-file-input').click());
    $('stats-file-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(reader.result);
          if (data.stats) { state.stats = data.stats; saveJSON(STORAGE_KEYS.stats, state.stats); }
          if (Array.isArray(data.liked)) {
            state.liked = new Set(data.liked);
            saveJSON(STORAGE_KEYS.liked, data.liked);
            $('liked-count-badge').textContent = String(state.liked.size);
          }
          if (Array.isArray(data.playlists)) { state.playlists = data.playlists; saveJSON(STORAGE_KEYS.playlists, data.playlists); }
          renderPlaylists();
          renderStats();
          renderTracklist();
          showToast('Backup imported!');
        } catch {
          showToast('Invalid JSON backup');
        }
      };
      reader.readAsText(file);
    });
    $('btn-self-check').addEventListener('click', runSelfCheck);

    // Modals & Playlists
    $('btn-shortcuts').addEventListener('click', () => $('shortcuts-dialog').showModal());
    $('btn-close-shortcuts').addEventListener('click', () => $('shortcuts-dialog').close());
    $('btn-new-playlist').addEventListener('click', () => $('playlist-dialog').showModal());
    $('btn-add-current-to-pl').addEventListener('click', () => {
      const song = SONGS[state.currentIndex];
      if (!song) return showToast('Play a song first');
      if (!state.playlists.length) {
        const pl = { id: 'pl_' + Date.now(), name: 'My Favorites', trackIds: [song.id] };
        state.playlists.push(pl);
        state.activePlaylistId = pl.id;
      } else {
        const pl = state.playlists.find((p) => p.id === state.activePlaylistId) || state.playlists[0];
        state.activePlaylistId = pl.id;
        if (!pl.trackIds.includes(song.id)) pl.trackIds.push(song.id);
      }
      saveJSON(STORAGE_KEYS.playlists, state.playlists);
      renderPlaylists();
      renderTracklist();
      showToast(`Added "${song.title}" to playlist`);
    });
    $('btn-delete-playlist').addEventListener('click', () => {
      if (!state.activePlaylistId) return;
      state.playlists = state.playlists.filter((p) => p.id !== state.activePlaylistId);
      state.activePlaylistId = state.playlists[0]?.id || null;
      saveJSON(STORAGE_KEYS.playlists, state.playlists);
      renderPlaylists();
      renderTracklist();
      showToast('Playlist deleted');
    });
    $('btn-close-playlist-modal').addEventListener('click', () => $('playlist-dialog').close());
    $('playlist-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('playlist-name-input').value.trim();
      if (!name) return;
      const pl = { id: 'pl_' + Date.now(), name, trackIds: [] };
      state.playlists.push(pl);
      state.activePlaylistId = pl.id;
      saveJSON(STORAGE_KEYS.playlists, state.playlists);
      $('playlist-name-input').value = '';
      $('playlist-dialog').close();
      renderPlaylists();
      renderTracklist();
      showToast(`Created "${name}"`);
    });

    setupDialogDismiss($('zen-dialog'));
    setupDialogDismiss($('shortcuts-dialog'));
    setupDialogDismiss($('playlist-dialog'));

    // Audio Engine Events
    audio.addEventListener('waiting', () => { if (state.currentIndex >= 0 && !audio.paused) setBuffering(true); });
    audio.addEventListener('canplay', () => { setBuffering(false); lastProgressAt = Date.now(); });
    audio.addEventListener('progress', () => { lastProgressAt = Date.now(); });
    audio.addEventListener('playing', () => {
      clearTimeout(stallWatchdog);
      setBuffering(false);
      state.isPlaying = true;
      updatePlayerUI();
      updatePlayingCardInPlace();
    });
    audio.addEventListener('play', () => { state.isPlaying = true; updatePlayerUI(); updatePlayingCardInPlace(); });
    audio.addEventListener('pause', () => { setBuffering(false); state.isPlaying = false; updatePlayerUI(); updatePlayingCardInPlace(); });
    audio.addEventListener('ended', () => playNext(true));
    audio.addEventListener('timeupdate', () => {
      lastProgressAt = Date.now();
      const cur = audio.currentTime || 0;
      const dur = audio.duration || 0;
      const pct = dur > 0 ? (cur / dur) * 100 : 0;
      $('seek-slider').value = pct;
      $('zen-seek-slider').value = pct;
      $('mini-progress-fill').style.width = `${pct}%`;
      $('time-current').textContent = formatTime(cur);
      $('time-duration').textContent = formatTime(dur);
      $('zen-time-current').textContent = formatTime(cur);
      $('zen-time-duration').textContent = formatTime(dur);

      if (state.loopA !== null && state.loopB !== null && state.loopB > state.loopA && cur >= state.loopB) {
        audio.currentTime = state.loopA;
      }
      syncActiveLyric(cur);
    });

    audio.addEventListener('error', () => {
      setBuffering(false);
      const song = SONGS[state.currentIndex];
      if (!song) return;
      if (state.retryCount < 1) {
        state.retryCount += 1;
        setTimeout(() => {
          audio.src = song.src;
          audio.play().catch(() => {});
        }, 500);
      } else {
        showToast(`Could not load "${song.title}"`);
      }
    });

    // Track listening seconds (only writes when dirty)
    setInterval(() => {
      if (state.isPlaying && !audio.paused) {
        state.stats.seconds = (state.stats.seconds || 0) + 5;
        state.statsDirty = true;
      }
    }, 5000);
    setInterval(() => {
      if (state.statsDirty) {
        saveJSON(STORAGE_KEYS.stats, state.stats);
        state.statsDirty = false;
      }
    }, 15000);

    // Keyboard shortcuts (respect interactive focused elements)
    document.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || document.activeElement?.isContentEditable) return;
      if (e.key === ' ' && !['BUTTON', 'A'].includes(tag)) { e.preventDefault(); togglePlayPause(); }
      else if (e.key.toLowerCase() === 'n') playNext(false);
      else if (e.key.toLowerCase() === 'p') playPrev();
      else if (e.key.toLowerCase() === 'm') $('btn-mute').click();
      else if (e.key.toLowerCase() === 'o') setOfflineMode(!state.offlineMode, !state.offlineMode);
      else if (e.key.toLowerCase() === 's') $('btn-shuffle').click();
      else if (e.key.toLowerCase() === 'r') $('btn-repeat').click();
      else if (e.key.toLowerCase() === 'l') likeCurrent();
      else if (e.key.toLowerCase() === 'z') $('zen-dialog').showModal();
      else if (e.key === '?') $('shortcuts-dialog').showModal();
      else if (e.key === '/') { e.preventDefault(); $('search-input').focus(); }
      else if (e.key === 'ArrowRight' && Number.isFinite(audio.duration)) {
        audio.currentTime = Math.min(audio.duration, audio.currentTime + 5);
      } else if (e.key === 'ArrowLeft' && Number.isFinite(audio.duration)) {
        audio.currentTime = Math.max(0, audio.currentTime - 5);
      }
    });

    // PWA Install
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      $('btn-install-pwa').classList.remove('hidden');
    });

    $('btn-install-pwa').addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      $('btn-install-pwa').classList.add('hidden');
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker
        .register('./sw.js')
        .then((reg) => reg.update().catch(() => {}))
        .catch(() => {});
    }
  }

  // =========================================================
  // Offline Mode & IndexedDB Song Vault (Web, PWA & APK)
  // =========================================================
  async function refreshOfflineMeta() {
    if (!window.AK_OFFLINE) return;
    try {
      const items = await window.AK_OFFLINE.listTrackMeta();
      state.downloadedMap = new Map(items.map((x) => [Number(x.id), x]));
      const totalBytes = items.reduce((sum, x) => sum + (x.size || 0), 0);
      const badge = $('offline-count-badge');
      if (badge) badge.textContent = String(items.length);
      const info = $('offline-storage-info');
      if (info) {
        info.textContent = `${items.length} of ${SONGS.length} songs saved · ${window.AK_OFFLINE.formatBytes(totalBytes)} in app storage`;
      }
      const pct = SONGS.length ? Math.round((items.length / SONGS.length) * 100) : 0;
      const pctLabel = $('offline-pct-label');
      if (pctLabel) pctLabel.textContent = `${pct}%`;
      const vaultFill = $('offline-vault-fill');
      if (vaultFill) vaultFill.style.width = `${pct}%`;
      renderTracklist();
    } catch {}
  }

  function updateOfflineBannerUI() {
    const banner = $('offline-banner');
    const showBanner = state.offlineMode || state.view === 'offline';
    if (banner) banner.classList.toggle('hidden', !showBanner);

    document.documentElement.setAttribute('data-offline', state.offlineMode ? 'true' : 'false');

    const topBtn = $('btn-top-offline');
    if (topBtn) {
      topBtn.classList.toggle('active', state.offlineMode);
      topBtn.textContent = state.offlineMode ? '🌐 Online' : '✈️ Offline';
      topBtn.setAttribute('aria-pressed', state.offlineMode ? 'true' : 'false');
    }

    const sideBtn = $('btn-offline-mode');
    if (sideBtn) {
      sideBtn.textContent = state.offlineMode ? '🌐 Exit Offline Mode' : '✈️ Enter Offline Mode';
      sideBtn.setAttribute('aria-pressed', state.offlineMode ? 'true' : 'false');
    }

    const exitBtn = $('btn-exit-offline');
    if (exitBtn) exitBtn.classList.toggle('hidden', !state.offlineMode);

    const badge = $('offline-mode-badge');
    const title = $('offline-banner-title');
    const canDownload = navigator.onLine && !state.offlineMode;
    $('btn-dl-batch')?.classList.toggle('hidden', !canDownload);
    $('btn-dl-all')?.classList.toggle('hidden', !canDownload);

    if (badge && title) {
      if (state.offlineMode) {
        badge.textContent = !navigator.onLine ? '✈️ OFFLINE · NO INTERNET' : state.offlineManual ? '✈️ OFFLINE MODE' : '✈️ OFFLINE · POOR NETWORK';
        title.textContent = 'Your Saved Offline Music';
      } else {
        badge.textContent = '📥 DOWNLOAD MANAGER';
        title.textContent = 'Save Songs for Offline Mode';
      }
    }

    if (state.offlineMode) {
      $('view-title').textContent = 'Saved Offline Songs';
    }
  }

  function setOfflineMode(enable, isManual = true) {
    state.offlineMode = Boolean(enable);
    state.offlineManual = enable ? isManual : false;
    updateOfflineBannerUI();
    renderTracklist();
    if (enable) {
      showToast(isManual ? 'Offline Mode ON — showing saved songs' : 'Poor/No internet — switched to Offline Mode');
    } else {
      showToast('Back in Online Mode — all 55 songs ready');
    }
  }

  async function toggleDownloadTrack(song) {
    if (!window.AK_OFFLINE) return;
    if (state.downloadedMap.has(song.id)) {
      await window.AK_OFFLINE.deleteTrack(song.id);
      await refreshOfflineMeta();
      showToast(`Removed "${song.title}" from offline storage`);
      return;
    }
    if (!navigator.onLine) {
      showToast('Internet required to download songs for Offline Mode');
      return;
    }
    if (state.downloadingIds.has(song.id)) return;
    state.downloadingIds.add(song.id);
    renderTracklist();
    try {
      await window.AK_OFFLINE.saveTrack(song);
      showToast(`Saved "${song.title}" for Offline Mode`);
    } catch {
      showToast(`Failed to download "${song.title}"`);
    } finally {
      state.downloadingIds.delete(song.id);
      await refreshOfflineMeta();
    }
  }

  async function downloadBatch(limit = 5) {
    if (!window.AK_OFFLINE) return;
    if (!navigator.onLine) {
      showToast('Connect to the internet to download songs');
      return;
    }
    if (state.dlRunning) return;
    const remaining = SONGS.filter((s) => !state.downloadedMap.has(s.id)).slice(0, limit);
    if (!remaining.length) {
      showToast('All songs are already saved offline!');
      return;
    }
    state.dlRunning = true;
    state.dlAbortCtrl = new AbortController();
    $('offline-dl-progress').classList.remove('hidden');
    $('btn-dl-cancel').classList.remove('hidden');

    for (let i = 0; i < remaining.length; i++) {
      if (!state.dlRunning || state.dlAbortCtrl.signal.aborted) break;
      const song = remaining[i];
      state.downloadingIds.add(song.id);
      $('offline-dl-text').textContent = `Downloading ${i + 1}/${remaining.length}: ${song.title}`;
      try {
        await window.AK_OFFLINE.saveTrack(
          song,
          (pct) => {
            const overall = Math.round(((i + pct / 100) / remaining.length) * 100);
            $('offline-progress-fill').style.width = `${overall}%`;
          },
          state.dlAbortCtrl.signal
        );
      } catch {
        if (state.dlAbortCtrl.signal.aborted) break;
      } finally {
        state.downloadingIds.delete(song.id);
        await refreshOfflineMeta();
      }
    }

    state.dlRunning = false;
    $('offline-dl-progress').classList.add('hidden');
    $('btn-dl-cancel').classList.add('hidden');
    $('offline-progress-fill').style.width = '0%';
    showToast('Offline download finished');
  }

  function wireOfflineControls() {
    $('btn-top-offline')?.addEventListener('click', () => setOfflineMode(!state.offlineMode, !state.offlineMode));
    $('btn-offline-mode')?.addEventListener('click', () => {
      $('sidebar').classList.remove('open');
      $('mobile-backdrop').classList.add('hidden');
      setOfflineMode(!state.offlineMode, !state.offlineMode);
    });
    $('btn-exit-offline')?.addEventListener('click', () => setOfflineMode(false, false));
    $('btn-offline-play')?.addEventListener('click', () => {
      const saved = SONGS.filter((s) => state.downloadedMap.has(s.id));
      if (!saved.length) return showToast('Save songs while online first');
      const idx = SONGS.findIndex((s) => s.id === saved[0].id);
      if (idx !== -1) playTrackByIndex(idx);
    });
    $('btn-offline-shuffle')?.addEventListener('click', () => {
      const saved = SONGS.filter((s) => state.downloadedMap.has(s.id));
      if (!saved.length) return showToast('Save songs while online first');
      state.shuffle = true;
      const pick = saved[Math.floor(Math.random() * saved.length)];
      const idx = SONGS.findIndex((s) => s.id === pick.id);
      if (idx !== -1) playTrackByIndex(idx);
    });
    $('btn-dl-batch')?.addEventListener('click', () => downloadBatch(5));
    $('btn-dl-all')?.addEventListener('click', () => downloadBatch(SONGS.length));
    $('btn-dl-cancel')?.addEventListener('click', () => {
      state.dlRunning = false;
      state.dlAbortCtrl?.abort();
    });
    $('btn-dl-clear')?.addEventListener('click', async () => {
      if (!window.AK_OFFLINE) return;
      await window.AK_OFFLINE.clearAll();
      await refreshOfflineMeta();
      showToast('Offline storage cleared');
    });

    // Auto-switch ONLY when internet is off or very poor (never every time)
    const evaluateNetwork = () => {
      if (state.offlineManual) return;
      const poorOrOff = window.AK_OFFLINE ? window.AK_OFFLINE.isNetworkPoor() : !navigator.onLine;
      if (poorOrOff && !state.offlineMode) setOfflineMode(true, false);
      else if (!poorOrOff && state.offlineMode) setOfflineMode(false, false);
    };
    window.addEventListener('offline', evaluateNetwork);
    window.addEventListener('online', evaluateNetwork);
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn && typeof conn.addEventListener === 'function') {
      conn.addEventListener('change', evaluateNetwork);
    }
    evaluateNetwork();
  }

  // =========================================================
  // Init
  // =========================================================
  function init() {
    initTheme();
    updateGreeting();
    initIntroGate();
    $('liked-count-badge').textContent = String(state.liked.size);
    const tanglishLabel = `Tanglish: ${state.tanglish ? 'ON' : 'OFF'}`;
    ['btn-tanglish-toggle', 'btn-zen-tanglish'].forEach((id) => {
      const el = $(id);
      if (el) {
        el.textContent = tanglishLabel;
        el.classList.toggle('active', state.tanglish);
        el.setAttribute('aria-pressed', state.tanglish ? 'true' : 'false');
      }
    });

    renderCategoryChips();
    renderTracklist();
    renderQueue();
    renderStats();
    updatePomoDisplay();
    bindEvents();
    wireOfflineControls();
    refreshOfflineMeta();
    startVisualizerLoop();
    registerServiceWorker();
  }

  init();
})();
