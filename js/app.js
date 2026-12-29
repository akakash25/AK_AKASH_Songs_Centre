(() => {
  'use strict';

  const SONGS = window.SONGS_DATA || [];
  const THEME_VERSION = 2;
  const DEFAULT_THEME = 'azure';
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
    shuffle: false,
    repeat: 'off', // 'off' | 'all' | 'one'
    view: 'home', // 'home' | 'search' | 'liked' | 'playlists' | 'recent'
    activeCategory: 'All',
    activePlaylistId: null,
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
    deferredInstallPrompt: null,
    audioCtx: null,
    analyser: null,
    eqFilters: [],
    sourceNode: null,
    webAudioBypassed: false,
    ambientNodes: {},
    retryCount: 0
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const audio = $('audio-engine');

  // =========================================================
  // 5-Slot Smart Prewarm Cache + Range Chunk Primer (<1s Play)
  // =========================================================
  const prewarmCache = new Map();
  let activePrewarmControllers = [];
  let stallWatchdog = null;

  function abortBackgroundPrewarms() {
    for (const ctrl of activePrewarmControllers) {
      try { ctrl.abort(); } catch {}
    }
    activePrewarmControllers = [];
  }

  function prewarm(src) {
    if (!src) return;
    if (prewarmCache.has(src)) {
      const existing = prewarmCache.get(src);
      prewarmCache.delete(src);
      prewarmCache.set(src, existing);
      return;
    }
    if (prewarmCache.size >= 5) {
      const oldestKey = prewarmCache.keys().next().value;
      const oldAudio = prewarmCache.get(oldestKey);
      if (oldAudio) oldAudio.src = '';
      prewarmCache.delete(oldestKey);
    }
    const el = new Audio();
    el.preload = 'metadata';
    el.src = src;
    prewarmCache.set(src, el);

    // Prime the HTTP cache with the first 256 KB (instant start without saturating bandwidth)
    if (location.protocol !== 'file:' && typeof fetch === 'function') {
      const ctrl = new AbortController();
      activePrewarmControllers.push(ctrl);
      fetch(src, {
        headers: { Range: 'bytes=0-262143' },
        signal: ctrl.signal
      }).catch(() => {});
    }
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
    } catch {
      // Ignore storage quota errors
    }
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
    if (savedVer < THEME_VERSION || !theme) {
      theme = DEFAULT_THEME;
      localStorage.setItem(STORAGE_KEYS.theme, theme);
      localStorage.setItem(STORAGE_KEYS.themeVersion, String(THEME_VERSION));
    }
    applyTheme(theme);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(STORAGE_KEYS.theme, theme);
    document.querySelectorAll('.theme-dot').forEach((dot) => {
      dot.classList.toggle('active', dot.dataset.themeChoice === theme);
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
  // Intro Gate & Confetti
  // =========================================================
  function launchConfetti() {
    const canvas = $('confetti-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors = ['#38bdf8', '#f472b6', '#a78bfa', '#34d399', '#facc15', '#ffffff'];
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
    $('btn-enter-studio').addEventListener('click', () => {
      launchConfetti();
      if (SONGS[0]) prewarm(SONGS[0].src);
      if (SONGS[1]) prewarm(SONGS[1].src);
      setTimeout(() => gate.classList.add('closing'), 280);
    });

    $('btn-replay-intro').addEventListener('click', () => {
      gate.classList.remove('closing');
    });
  }

  // =========================================================
  // Web Audio Engine (Safe for file:// & Cross-Origin APK)
  // =========================================================
  function isCrossOriginOrFile(src) {
    if (location.protocol === 'file:') return true;
    try {
      const u = new URL(src, location.href);
      return u.origin !== location.origin;
    } catch {
      return false;
    }
  }

  function ensureAudioContext(srcToCheck) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) {
      state.webAudioBypassed = true;
      return;
    }
    if (!state.audioCtx) {
      state.audioCtx = new Ctx();
    }
    if (state.audioCtx.state === 'suspended') {
      state.audioCtx.resume().catch(() => {});
    }

    const src = srcToCheck || audio.currentSrc || audio.src || '';
    if (isCrossOriginOrFile(src)) {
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
  // Visualizer Loop (Real Analyser + Smooth Fallback)
  // =========================================================
  function startVisualizerLoop() {
    const canvas = $('visualizer-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const bins = new Uint8Array(64);
    let phase = 0;

    function draw() {
      requestAnimationFrame(draw);
      const w = canvas.width;
      const h = canvas.height;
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
        const barW = (w / count) - 3;
        for (let i = 0; i < count; i++) {
          const val = bins[i] / 255;
          const bh = Math.max(4, val * (h - 14));
          ctx.fillStyle = accent;
          ctx.globalAlpha = 0.45 + val * 0.55;
          ctx.fillRect(i * (barW + 3) + 2, h - bh, barW, bh);
        }
        ctx.globalAlpha = 1;
      } else if (state.vizMode === 'wave') {
        ctx.beginPath();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.5;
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
        const radius = 22 + avg * 38;
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, radius, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.28 + avg * 0.45;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 2;
        ctx.strokeStyle = accent;
        ctx.stroke();
      }
    }
    requestAnimationFrame(draw);
  }

  // =========================================================
  // Playback Controls
  // =========================================================
  function playTrackByIndex(index) {
    if (index < 0 || index >= SONGS.length) return;
    const song = SONGS[index];
    state.currentIndex = index;
    state.retryCount = 0;
    state.loopA = null;
    state.loopB = null;
    updateABStatus();
    abortBackgroundPrewarms();
    clearTimeout(stallWatchdog);

    ensureAudioContext(song.src);
    audio.muted = false;
    audio.volume = Number($('volume-slider').value || 0.9);
    audio.src = song.src;
    audio.playbackRate = Number($('speed-select').value || 1);

    // 2.5s Stall Watchdog: prevents rare 15s-120s browser Range hangs
    stallWatchdog = setTimeout(() => {
      if (state.currentIndex === index && audio.paused === false && audio.readyState < 3) {
        const resumeAt = audio.currentTime || 0;
        audio.src = song.src;
        if (resumeAt > 0) audio.currentTime = resumeAt;
        audio.play().catch(() => {});
      }
    }, 2500);

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          clearTimeout(stallWatchdog);
          state.isPlaying = true;
          updatePlayerUI();
          preloadNextSong();
        })
        .catch((err) => {
          clearTimeout(stallWatchdog);
          if (err && err.name === 'AbortError') return;
          state.isPlaying = false;
          updatePlayerUI();
        });
    }

    // Record recent & stats
    state.recent = [song.id, ...state.recent.filter((id) => id !== song.id)].slice(0, 25);
    saveJSON(STORAGE_KEYS.recent, state.recent);
    state.stats.plays += 1;
    state.stats.trackCounts[song.id] = (state.stats.trackCounts[song.id] || 0) + 1;
    saveJSON(STORAGE_KEYS.stats, state.stats);

    updatePlayerUI();
    renderTracklist();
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
      audio.volume = Number($('volume-slider').value || 0.9);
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
      const nextId = state.queue.shift();
      renderQueue();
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
    if (state.queue.length > 0 && !fromEnd) {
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
    renderTracklist();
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
  // UI Rendering
  // =========================================================
  function getFilteredTracks() {
    let list = SONGS.slice();

    if (state.view === 'liked') {
      list = list.filter((s) => state.liked.has(s.id));
    } else if (state.view === 'recent') {
      list = state.recent
        .map((id) => SONGS.find((s) => s.id === id))
        .filter(Boolean);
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
          `<button class="chip-btn ${state.activeCategory === cat ? 'active' : ''}" data-cat="${escapeHTML(cat)}" type="button">${escapeHTML(cat)}</button>`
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
    $('track-count-label').textContent = `${list.length} track${list.length === 1 ? '' : 's'}`;

    if (!list.length) {
      container.innerHTML = '<p class="muted-text">No songs match this filter.</p>';
      return;
    }

    const currentSong = SONGS[state.currentIndex];
    container.innerHTML = list
      .map((song) => {
        const isCurrent = currentSong && currentSong.id === song.id;
        const isLiked = state.liked.has(song.id);
        const initials = song.title.slice(0, 2).toUpperCase();
        return `
          <div class="track-card ${isCurrent ? 'playing' : ''}" data-id="${song.id}" role="button" tabindex="0">
            <div class="track-art" style="background:${song.gradient}">${isCurrent && state.isPlaying ? '▶' : escapeHTML(initials)}</div>
            <div class="track-info">
              <div class="track-title">${escapeHTML(song.title)}</div>
              <div class="track-sub">${escapeHTML(song.movie)} · ${escapeHTML(song.singer)}</div>
            </div>
            <div class="track-actions">
              <button class="icon-btn btn-card-queue" data-id="${song.id}" type="button" title="Add to Queue" aria-label="Add to Queue">＋</button>
              <button class="icon-btn btn-card-like" data-id="${song.id}" type="button" title="Like" aria-label="Like">${isLiked ? '💙' : '🤍'}</button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.track-card').forEach((card) => {
      const id = Number(card.dataset.id);
      const songIdx = SONGS.findIndex((s) => s.id === id);

      card.addEventListener('pointerdown', () => {
        if (songIdx !== -1) prewarm(SONGS[songIdx].src);
      });

      card.addEventListener('click', (e) => {
        if (e.target.closest('.btn-card-like')) {
          e.stopPropagation();
          toggleLike(id);
          return;
        }
        if (e.target.closest('.btn-card-queue')) {
          e.stopPropagation();
          state.queue.push(id);
          renderQueue();
          showToast('Added to Up Next');
          return;
        }
        if (songIdx !== -1) playTrackByIndex(songIdx);
      });

      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (songIdx !== -1) playTrackByIndex(songIdx);
        }
      });
    });
  }

  function updatePlayerUI() {
    const song = SONGS[state.currentIndex];
    const playIcon = state.isPlaying ? '⏸' : '▶';

    $('btn-play-pause').textContent = playIcon;
    $('btn-mini-play').textContent = playIcon;
    $('btn-zen-play').textContent = playIcon;

    $('btn-shuffle').classList.toggle('active', state.shuffle);
    $('btn-zen-shuffle').classList.toggle('active', state.shuffle);

    const repActive = state.repeat !== 'off';
    const repText = state.repeat === 'one' ? '🔂' : '🔁';
    $('btn-repeat').textContent = repText;
    $('btn-repeat').classList.toggle('active', repActive);
    $('btn-zen-repeat').textContent = repText;
    $('btn-zen-repeat').classList.toggle('active', repActive);

    if (!song) return;
    const isLiked = state.liked.has(song.id);
    const heart = isLiked ? '💙' : '🤍';
    const initials = song.title.slice(0, 2).toUpperCase();

    $('player-title').textContent = song.title;
    $('player-artist').textContent = `${song.movie} · ${song.singer}`;
    $('player-art').textContent = initials;
    $('player-art').style.background = song.gradient;
    $('btn-like-current').textContent = heart;

    $('mini-title').textContent = song.title;
    $('mini-artist').textContent = song.singer;
    $('mini-art').textContent = initials;
    $('mini-art').style.background = song.gradient;
    $('btn-mini-like').textContent = heart;

    $('zen-title').textContent = song.title;
    $('zen-artist').textContent = `${song.movie} · ${song.singer}`;
    $('zen-art').textContent = initials;
    $('zen-art').style.background = song.gradient;
    $('btn-zen-like').textContent = heart;

    if ($('vocal-mini-song')) {
      $('vocal-mini-song').textContent = `${song.title} — ${song.movie}`;
    }
    if ($('vocal-song-select') && String($('vocal-song-select').value) !== String(state.currentIndex)) {
      $('vocal-song-select').value = String(state.currentIndex);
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
            <span>${escapeHTML(s.title)}</span>
            <button class="icon-btn btn-rm-queue" data-qidx="${idx}" type="button" aria-label="Remove">✕</button>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.btn-rm-queue').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.queue.splice(Number(btn.dataset.qidx), 1);
        renderQueue();
      });
    });
  }

  function renderPlaylists() {
    const grid = $('playlists-grid');
    if (!state.playlists.length) {
      grid.innerHTML = '<span class="muted-text small-text">No playlists yet. Create one!</span>';
      return;
    }
    grid.innerHTML = state.playlists
      .map(
        (pl) =>
          `<button class="chip-btn ${state.activePlaylistId === pl.id ? 'active' : ''}" data-pl="${pl.id}" type="button">${escapeHTML(pl.name)} (${pl.trackIds.length})</button>`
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
    const boxes = [$('lyrics-container'), $('zen-lyrics-list'), $('vocal-lyrics-list')];
    if (!state.parsedLyrics.length) {
      boxes.forEach((b) => {
        if (b) b.innerHTML = '<div class="muted-text small-text">No lyrics loaded yet.</div>';
      });
      return;
    }

    const html = state.parsedLyrics
      .map((line, idx) => {
        const display = state.tanglish ? tamilToTanglish(line.text) : line.text;
        return `<div class="lyric-line ${idx === state.activeLyricIdx ? 'active' : ''}" data-lidx="${idx}">${escapeHTML(display)}</div>`;
      })
      .join('');

    boxes.forEach((b) => {
      if (!b) return;
      b.innerHTML = html;
      b.querySelectorAll('.lyric-line').forEach((el) => {
        el.addEventListener('click', () => {
          const item = state.parsedLyrics[Number(el.dataset.lidx)];
          if (item && item.time !== null) audio.currentTime = item.time;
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
      [$('lyrics-container'), $('zen-lyrics-list'), $('vocal-lyrics-list')].forEach((box) => {
        if (!box) return;
        box.querySelectorAll('.lyric-line').forEach((el, idx) => {
          el.classList.toggle('active', idx === active);
          if (idx === active) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
      });
    }
  }

  async function loadLyricsForSong(song) {
    if (!song) return;
    state.activeLyricIdx = -1;
    if (state.customLyrics[song.id]) {
      $('lyrics-status').textContent = 'Custom lyrics loaded.';
      state.parsedLyrics = parseLRC(state.customLyrics[song.id]);
      renderLyrics();
      return;
    }

    $('lyrics-status').textContent = `Searching LRCLIB for "${song.title}"...`;
    state.parsedLyrics = [];
    renderLyrics();

    try {
      const q = encodeURIComponent(`${song.title} ${song.movie}`);
      const res = await fetch(`https://lrclib.net/api/search?q=${q}`);
      if (!res.ok) throw new Error('LRCLIB unavailable');
      const items = await res.json();
      const match = Array.isArray(items) && items.find((x) => x.syncedLyrics || x.plainLyrics);
      if (!match) {
        $('lyrics-status').textContent = 'No lyrics found on LRCLIB. You can paste or import .lrc!';
        return;
      }
      const raw = match.syncedLyrics || match.plainLyrics;
      $('lyrics-status').textContent = match.syncedLyrics ? 'Synced lyrics from LRCLIB' : 'Plain lyrics from LRCLIB';
      state.parsedLyrics = parseLRC(raw);
      renderLyrics();
    } catch {
      $('lyrics-status').textContent = 'Offline or LRCLIB unreachable. Import .lrc anytime.';
    }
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
      state.ambientNodes[kind].src.stop();
      state.ambientNodes[kind].gain.disconnect();
      delete state.ambientNodes[kind];
      if (btn) btn.classList.remove('active');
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
    if (btn) btn.classList.add('active');
  }

  // =========================================================
  // Timers (Pomodoro & Sleep)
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
      return;
    }

    let remainingSec = Math.round(minutes * 60);
    const renderSleep = () => {
      $('sleep-display').textContent = formatSleepClock(remainingSec);
      const minsLeft = Math.ceil(remainingSec / 60);
      $('sleep-status').textContent =
        remainingSec > 60
          ? `${minsLeft} min remaining (auto-mutes & pauses at 00:00)`
          : `${remainingSec}s remaining — fading out soon`;
    };
    renderSleep();

    state.sleepTimer = setInterval(() => {
      remainingSec -= 1;
      if (remainingSec <= 0) {
        clearInterval(state.sleepTimer);
        state.sleepTimer = null;
        // Mute and pause playback cleanly
        audio.muted = true;
        audio.pause();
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
      : `OK · ${SONGS.length} tracks · V-start matches: ${vStarts} · Prewarm: ${prewarmCache.size}/5 · WebAudio: ${state.webAudioBypassed ? 'Fallback' : 'Active'}`;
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

    // Sidebar nav
    document.querySelectorAll('.nav-item').forEach((item) => {
      item.addEventListener('click', () => {
        state.view = item.dataset.view;
        document.querySelectorAll('.nav-item').forEach((n) => n.classList.toggle('active', n === item));
        $('playlists-bar').classList.toggle('hidden', state.view !== 'playlists');
        const titles = { home: 'All Songs', search: 'Search Library', liked: 'Liked Songs', playlists: 'Playlists', recent: 'Recently Played' };
        $('view-title').textContent = titles[state.view] || 'All Songs';
        if (state.view === 'search') $('search-input').focus();
        renderPlaylists();
        renderTracklist();
      });
    });

    // Mobile bottom nav
    document.querySelectorAll('.mobile-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mv = btn.dataset.mobView;
        document.querySelectorAll('.mobile-nav-btn').forEach((b) => b.classList.toggle('active', b === btn));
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
    $('btn-toggle-studio').addEventListener('click', () => $('studio-panel').classList.toggle('open'));
    $('btn-open-studio-desktop').addEventListener('click', () => $('studio-panel').classList.add('open'));
    $('btn-close-studio').addEventListener('click', () => $('studio-panel').classList.remove('open'));

    // Studio tabs
    document.querySelectorAll('.studio-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.studio-tab').forEach((t) => {
          t.classList.toggle('active', t === tab);
          t.setAttribute('aria-selected', t === tab ? 'true' : 'false');
        });
        document.querySelectorAll('.studio-tab-pane').forEach((p) => {
          p.classList.toggle('active', p.id === `tab-${tab.dataset.tab}`);
        });
      });
    });

    // Search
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
    });

    // Hero buttons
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

    // Seek & Volume
    const handleSeek = (val) => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = (Number(val) / 100) * audio.duration;
      }
    };
    $('seek-slider').addEventListener('input', (e) => handleSeek(e.target.value));
    $('zen-seek-slider').addEventListener('input', (e) => handleSeek(e.target.value));
    $('volume-slider').addEventListener('input', (e) => { audio.volume = Number(e.target.value); });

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
        document.querySelectorAll('[data-viz]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    $('eq-preset').addEventListener('change', (e) => {
      const gains = EQ_PRESETS[e.target.value] || EQ_PRESETS.flat;
      document.querySelectorAll('#eq-sliders input').forEach((inp, i) => {
        inp.value = gains[i];
        if (state.eqFilters[i]) state.eqFilters[i].gain.value = gains[i];
      });
    });

    document.querySelectorAll('#eq-sliders input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const band = Number(inp.dataset.band);
        if (state.eqFilters[band]) state.eqFilters[band].gain.value = Number(inp.value);
      });
    });

    $('speed-select').addEventListener('change', (e) => {
      audio.playbackRate = Number(e.target.value);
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
      ['btn-tanglish-toggle', 'btn-zen-tanglish', 'btn-vocal-tanglish'].forEach((id) => {
        const el = $(id);
        if (el) {
          el.textContent = label;
          el.classList.toggle('active', state.tanglish);
        }
      });
      renderLyrics();
    };
    $('btn-tanglish-toggle').addEventListener('click', toggleTanglish);
    $('btn-zen-tanglish').addEventListener('click', toggleTanglish);
    $('btn-vocal-tanglish').addEventListener('click', toggleTanglish);

    // Own Voice Studio (Navigates reliably in installed PWA, browser, and Android APK)
    const openVocalStudio = () => {
      const idx = state.currentIndex >= 0 ? state.currentIndex : 0;
      const songId = SONGS[idx]?.id || 1;
      if (!audio.paused) audio.pause();
      const targetUrl = `studio.html?song=${encodeURIComponent(songId)}`;
      location.href = targetUrl;
    };
    $('btn-open-vocal-studio').addEventListener('click', openVocalStudio);
    $('btn-launch-vocal-modal').addEventListener('click', openVocalStudio);
    $('btn-close-vocal-studio').addEventListener('click', () => {
      if (vocalState.isRecording) stopVocalRecording();
      $('vocal-studio-dialog').close();
    });
    $('vocal-song-select').addEventListener('change', (e) => {
      const idx = Number(e.target.value);
      if (idx >= 0 && idx < SONGS.length) {
        state.currentIndex = idx;
        updatePlayerUI();
        loadLyricsForSong(SONGS[idx]);
      }
    });
    $('btn-karaoke-mode').addEventListener('click', () => {
      vocalState.karaokeMode = !vocalState.karaokeMode;
      $('btn-karaoke-mode').textContent = `🎵 Karaoke Vocal Reduce: ${vocalState.karaokeMode ? 'ON' : 'OFF'}`;
      $('btn-karaoke-mode').classList.toggle('active', vocalState.karaokeMode);
      applyLiveKaraokeRouting(vocalState.isRecording && vocalState.karaokeMode);
    });
    $('btn-vocal-countdown').addEventListener('click', () => {
      vocalState.countdownEnabled = !vocalState.countdownEnabled;
      $('btn-vocal-countdown').textContent = `⏱️ 3-2-1 Countdown: ${vocalState.countdownEnabled ? 'ON' : 'OFF'}`;
      $('btn-vocal-countdown').classList.toggle('active', vocalState.countdownEnabled);
    });
    $('btn-mix-reverb').addEventListener('click', () => {
      vocalState.reverbEnabled = !vocalState.reverbEnabled;
      $('btn-mix-reverb').textContent = `✨ Studio Reverb: ${vocalState.reverbEnabled ? 'ON' : 'OFF'}`;
      $('btn-mix-reverb').classList.toggle('active', vocalState.reverbEnabled);
    });
    $('vocal-bg-vol').addEventListener('input', (e) => {
      if (vocalState.isRecording) audio.volume = Number(e.target.value);
    });
    $('btn-vocal-sync-lyrics').addEventListener('click', () => {
      if (SONGS[state.currentIndex]) loadLyricsForSong(SONGS[state.currentIndex]);
    });
    $('btn-record-voice').addEventListener('click', startVocalRecording);
    $('btn-pause-voice').addEventListener('click', togglePauseVocalRecording);
    $('btn-stop-voice').addEventListener('click', stopVocalRecording);
    $('btn-generate-mix').addEventListener('click', generateOwnVoiceSong);

    $('btn-fetch-lyrics').addEventListener('click', () => {
      if (SONGS[state.currentIndex]) loadLyricsForSong(SONGS[state.currentIndex]);
    });
    $('btn-toggle-lrc-editor').addEventListener('click', () => {
      $('lrc-editor-box').classList.toggle('hidden');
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
    $('btn-clear-queue').addEventListener('click', () => { state.queue = []; renderQueue(); });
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
          if (Array.isArray(data.liked)) { state.liked = new Set(data.liked); saveJSON(STORAGE_KEYS.liked, data.liked); }
          if (Array.isArray(data.playlists)) { state.playlists = data.playlists; saveJSON(STORAGE_KEYS.playlists, data.playlists); }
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

    // Modals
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
      showToast(`Created "${name}"`);
    });

    setupDialogDismiss($('zen-dialog'));
    setupDialogDismiss($('vocal-studio-dialog'));
    setupDialogDismiss($('shortcuts-dialog'));
    setupDialogDismiss($('playlist-dialog'));

    // Audio Engine Events
    audio.addEventListener('playing', () => { clearTimeout(stallWatchdog); state.isPlaying = true; updatePlayerUI(); renderTracklist(); });
    audio.addEventListener('play', () => { state.isPlaying = true; updatePlayerUI(); renderTracklist(); });
    audio.addEventListener('pause', () => { state.isPlaying = false; updatePlayerUI(); renderTracklist(); });
    audio.addEventListener('ended', () => playNext(true));
    audio.addEventListener('timeupdate', () => {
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
      const song = SONGS[state.currentIndex];
      if (!song) return;
      if (state.retryCount < 1) {
        state.retryCount += 1;
        setTimeout(() => {
          audio.src = song.src;
          audio.play().catch(() => {});
        }, 450);
      } else {
        showToast(`Could not load "${song.title}"`);
      }
    });

    // Track listening seconds
    setInterval(() => {
      if (state.isPlaying && !audio.paused) {
        state.stats.seconds = (state.stats.seconds || 0) + 5;
        saveJSON(STORAGE_KEYS.stats, state.stats);
      }
    }, 5000);

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (e.key === ' ') { e.preventDefault(); togglePlayPause(); }
      else if (e.key.toLowerCase() === 'n') playNext(false);
      else if (e.key.toLowerCase() === 'p') playPrev();
      else if (e.key.toLowerCase() === 's') $('btn-shuffle').click();
      else if (e.key.toLowerCase() === 'r') $('btn-repeat').click();
      else if (e.key.toLowerCase() === 'l') likeCurrent();
      else if (e.key.toLowerCase() === 'z') $('zen-dialog').showModal();
      else if (e.key === '?') $('shortcuts-dialog').showModal();
      else if (e.key === '/') { e.preventDefault(); $('search-input').focus(); }
    });

    // PWA Install & Service Worker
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
  // Init
  // =========================================================
  function init() {
    initTheme();
    updateGreeting();
    initIntroGate();
    $('liked-count-badge').textContent = String(state.liked.size);
    const tanglishLabel = `Tanglish: ${state.tanglish ? 'ON' : 'OFF'}`;
    ['btn-tanglish-toggle', 'btn-zen-tanglish', 'btn-vocal-tanglish'].forEach((id) => {
      const el = $(id);
      if (el) {
        el.textContent = tanglishLabel;
        el.classList.toggle('active', state.tanglish);
      }
    });

    renderCategoryChips();
    renderTracklist();
    renderQueue();
    renderStats();
    updatePomoDisplay();
    bindEvents();
    startVisualizerLoop();
    registerServiceWorker();
  }

  // =========================================================
  // Own Voice Studio (Dedicated Karaoke + Mic + WAV Mix)
  // =========================================================
  const vocalState = {
    isRecording: false,
    isPaused: false,
    karaokeMode: true,
    countdownEnabled: true,
    reverbEnabled: true,
    mediaRecorder: null,
    chunks: [],
    recordedBlob: null,
    micStream: null,
    bgBuffer: null,
    startOffset: 0,
    timerId: null,
    seconds: 0,
    meterRaf: null,
    karaokeNodes: null
  };

  function populateVocalSongSelect() {
    const sel = $('vocal-song-select');
    if (!sel) return;
    sel.innerHTML = SONGS.map((s, idx) => `<option value="${idx}">${escapeHTML(s.title)} — ${escapeHTML(s.movie)}</option>`).join('');
  }

  function applyLiveKaraokeRouting(enable) {
    if (!state.audioCtx || !state.sourceNode || state.webAudioBypassed || !state.eqFilters.length) return;
    const ctx = state.audioCtx;
    const lastEq = state.eqFilters[state.eqFilters.length - 1];
    try {
      lastEq.disconnect();
      if (vocalState.karaokeNodes) {
        vocalState.karaokeNodes.splitter.disconnect();
        vocalState.karaokeNodes.invR.disconnect();
        vocalState.karaokeNodes.sum.disconnect();
        vocalState.karaokeNodes.bassLP.disconnect();
        vocalState.karaokeNodes = null;
      }

      if (!enable) {
        lastEq.connect(state.analyser);
        return;
      }

      // Real-time center-channel vocal cancellation (L - R) + bass preservation
      const splitter = ctx.createChannelSplitter(2);
      const invR = ctx.createGain();
      invR.gain.value = -1;
      const sum = ctx.createGain();
      sum.gain.value = 0.85;
      const bassLP = ctx.createBiquadFilter();
      bassLP.type = 'lowpass';
      bassLP.frequency.value = 180;
      const bassGain = ctx.createGain();
      bassGain.gain.value = 0.55;

      lastEq.connect(splitter);
      splitter.connect(sum, 0);
      splitter.connect(invR, 1);
      invR.connect(sum);
      sum.connect(state.analyser);

      lastEq.connect(bassLP);
      bassLP.connect(bassGain);
      bassGain.connect(state.analyser);

      vocalState.karaokeNodes = { splitter, invR, sum, bassLP };
    } catch {
      try { lastEq.connect(state.analyser); } catch {}
    }
  }

  function createVocalReducedBuffer(ctx, srcBuffer) {
    const len = srcBuffer.length;
    const chs = srcBuffer.numberOfChannels;
    const out = ctx.createBuffer(2, len, srcBuffer.sampleRate);
    const leftIn = srcBuffer.getChannelData(0);
    const rightIn = chs > 1 ? srcBuffer.getChannelData(1) : leftIn;
    const leftOut = out.getChannelData(0);
    const rightOut = out.getChannelData(1);

    for (let i = 0; i < len; i++) {
      const side = (leftIn[i] - rightIn[i]) * 0.85;
      const bass = (leftIn[i] + rightIn[i]) * 0.14;
      leftOut[i] = side + bass;
      rightOut[i] = -side + bass;
    }
    return out;
  }

  function getSupportedRecorderMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    for (const t of types) {
      if (MediaRecorder.isTypeSupported(t)) return t;
    }
    return '';
  }

  async function runCountdown() {
    const badge = $('vocal-countdown-badge');
    badge.classList.remove('hidden');
    for (const n of ['3', '2', '1']) {
      badge.textContent = n;
      await new Promise((r) => setTimeout(r, 700));
    }
    badge.classList.add('hidden');
  }

  async function startVocalRecording() {
    const idx = state.currentIndex >= 0 ? state.currentIndex : 0;
    const song = SONGS[idx];
    if (!song) return showToast('Select a song first');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return showToast('Microphone recording is not supported in this browser');
    }

    try {
      vocalState.micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
    } catch {
      return showToast('Microphone permission denied');
    }

    ensureAudioContext(song.src);
    const ctx = state.audioCtx;
    vocalState.chunks = [];
    vocalState.recordedBlob = null;
    vocalState.bgBuffer = null;
    vocalState.seconds = 0;
    vocalState.isPaused = false;
    $('vocal-result-card').classList.add('hidden');
    $('btn-record-voice').classList.add('hidden');
    $('btn-pause-voice').classList.remove('hidden');
    $('btn-pause-voice').textContent = '⏸ Pause';
    $('btn-stop-voice').classList.remove('hidden');

    if (vocalState.countdownEnabled) {
      $('vocal-status').textContent = 'Get ready to sing...';
      await runCountdown();
    }

    // Start live mic level meter
    if (ctx) {
      const micSrc = ctx.createMediaStreamSource(vocalState.micStream);
      const micAnalyser = ctx.createAnalyser();
      micAnalyser.fftSize = 64;
      micSrc.connect(micAnalyser);
      const meterCanvas = $('mic-meter');
      const mCtx = meterCanvas.getContext('2d');
      const bins = new Uint8Array(micAnalyser.frequencyBinCount);
      const drawMeter = () => {
        vocalState.meterRaf = requestAnimationFrame(drawMeter);
        micAnalyser.getByteFrequencyData(bins);
        const avg = bins.reduce((a, b) => a + b, 0) / bins.length / 255;
        mCtx.clearRect(0, 0, meterCanvas.width, meterCanvas.height);
        mCtx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#38bdf8';
        mCtx.fillRect(0, 6, Math.max(8, avg * meterCanvas.width * 1.5), meterCanvas.height - 12);
      };
      drawMeter();
    }

    // Play background music immediately from the start (0s) with real-time karaoke filter
    vocalState.startOffset = 0;
    audio.src = song.src;
    audio.currentTime = 0;
    audio.volume = Number($('vocal-bg-vol').value || 0.7);
    applyLiveKaraokeRouting(vocalState.karaokeMode);
    audio.play().catch(() => {});

    // Non-blocking background decode for high-quality WAV mixing later
    if (ctx && location.protocol !== 'file:') {
      fetch(song.src)
        .then((r) => r.arrayBuffer())
        .then((arr) => ctx.decodeAudioData(arr))
        .then((decoded) => { vocalState.bgBuffer = createVocalReducedBuffer(ctx, decoded); })
        .catch(() => {});
    }

    const mime = getSupportedRecorderMime();
    vocalState.mediaRecorder = mime
      ? new MediaRecorder(vocalState.micStream, { mimeType: mime })
      : new MediaRecorder(vocalState.micStream);

    vocalState.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) vocalState.chunks.push(e.data);
    };
    vocalState.mediaRecorder.onstop = () => {
      vocalState.recordedBlob = new Blob(vocalState.chunks, { type: vocalState.mediaRecorder.mimeType || 'audio/webm' });
      $('vocal-result-card').classList.remove('hidden');
      $('vocal-status').textContent = 'Recording saved locally! Click "Generate Own Voice Song" below.';
    };

    vocalState.mediaRecorder.start(250);
    vocalState.isRecording = true;
    $('vocal-status').textContent = '🔴 Recording your voice + playing background music!';
    $('vocal-timer').textContent = '00:00';
    vocalState.timerId = setInterval(() => {
      if (!vocalState.isPaused) {
        vocalState.seconds += 1;
        $('vocal-timer').textContent = formatTime(vocalState.seconds).padStart(5, '0');
      }
    }, 1000);
  }

  function togglePauseVocalRecording() {
    if (!vocalState.mediaRecorder || !vocalState.isRecording) return;
    if (!vocalState.isPaused) {
      vocalState.isPaused = true;
      if (vocalState.mediaRecorder.state === 'recording') vocalState.mediaRecorder.pause();
      audio.pause();
      $('btn-pause-voice').textContent = '▶ Resume';
      $('vocal-status').textContent = 'Paused.';
    } else {
      vocalState.isPaused = false;
      if (vocalState.mediaRecorder.state === 'paused') vocalState.mediaRecorder.resume();
      audio.play().catch(() => {});
      $('btn-pause-voice').textContent = '⏸ Pause';
      $('vocal-status').textContent = '🔴 Recording resumed!';
    }
  }

  function stopVocalRecording() {
    vocalState.isRecording = false;
    vocalState.isPaused = false;
    clearInterval(vocalState.timerId);
    cancelAnimationFrame(vocalState.meterRaf);
    applyLiveKaraokeRouting(false);
    if (!audio.paused) audio.pause();
    audio.volume = Number($('volume-slider').value || 0.9);
    if (vocalState.mediaRecorder && vocalState.mediaRecorder.state !== 'inactive') {
      vocalState.mediaRecorder.stop();
    }
    if (vocalState.micStream) {
      vocalState.micStream.getTracks().forEach((t) => t.stop());
      vocalState.micStream = null;
    }
    $('btn-record-voice').classList.remove('hidden');
    $('btn-pause-voice').classList.add('hidden');
    $('btn-stop-voice').classList.add('hidden');
  }

  function encodeWAV(audioBuffer) {
    const numCh = audioBuffer.numberOfChannels;
    const sampleRate = audioBuffer.sampleRate;
    const length = audioBuffer.length * numCh * 2;
    const buffer = new ArrayBuffer(44 + length);
    const view = new DataView(buffer);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + length, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numCh, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numCh * 2, true);
    view.setUint16(32, numCh * 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, length, true);

    let offset = 44;
    const channels = Array.from({ length: numCh }, (_, c) => audioBuffer.getChannelData(c));
    for (let i = 0; i < audioBuffer.length; i++) {
      for (let c = 0; c < numCh; c++) {
        const sample = Math.max(-1, Math.min(1, channels[c][i]));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  async function generateOwnVoiceSong() {
    if (!vocalState.recordedBlob) return showToast('Record your voice first');
    const song = SONGS[state.currentIndex] || { title: 'Song' };
    const safeTitle = song.title.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'Song';
    $('vocal-status').textContent = 'Mixing your voice with background music...';

    try {
      ensureAudioContext();
      const ctx = state.audioCtx;
      const micArr = await vocalState.recordedBlob.arrayBuffer();
      const micBuf = await ctx.decodeAudioData(micArr);

      let outBlob;
      if (vocalState.bgBuffer) {
        const offCtx = new OfflineAudioContext(2, micBuf.length, micBuf.sampleRate);
        const micSrc = offCtx.createBufferSource();
        micSrc.buffer = micBuf;
        const micGain = offCtx.createGain();
        micGain.gain.value = Number($('mix-mic-vol').value || 1.2);
        micSrc.connect(micGain);
        micGain.connect(offCtx.destination);

        if (vocalState.reverbEnabled) {
          const delay = offCtx.createDelay();
          delay.delayTime.value = 0.085;
          const fb = offCtx.createGain();
          fb.gain.value = 0.16;
          micGain.connect(delay);
          delay.connect(fb);
          fb.connect(offCtx.destination);
        }
        micSrc.start(0);

        const bgSrc = offCtx.createBufferSource();
        bgSrc.buffer = vocalState.bgBuffer;
        const bgGain = offCtx.createGain();
        bgGain.gain.value = Number($('mix-music-vol').value || 0.7);
        bgSrc.connect(bgGain);
        bgGain.connect(offCtx.destination);
        bgSrc.start(0, vocalState.startOffset);

        const rendered = await offCtx.startRendering();
        outBlob = encodeWAV(rendered);
      } else {
        outBlob = vocalState.recordedBlob;
      }

      const url = URL.createObjectURL(outBlob);
      const preview = $('vocal-preview-audio');
      preview.src = url;
      preview.classList.remove('hidden');

      const dl = $('btn-download-vocal');
      dl.href = url;
      dl.download = `${safeTitle} - AK AKASH Own Voice.${outBlob.type.includes('wav') ? 'wav' : 'webm'}`;
      dl.classList.remove('hidden');
      $('vocal-status').textContent = 'Ready! Preview or download to your device.';
      showToast('Own Voice Song generated!');
    } catch {
      const url = URL.createObjectURL(vocalState.recordedBlob);
      const preview = $('vocal-preview-audio');
      preview.src = url;
      preview.classList.remove('hidden');
      const dl = $('btn-download-vocal');
      dl.href = url;
      dl.download = `${safeTitle} - AK AKASH Voice.webm`;
      dl.classList.remove('hidden');
      $('vocal-status').textContent = 'Voice recording ready to preview & download.';
    }
  }

  populateVocalSongSelect();
  init();
})();
