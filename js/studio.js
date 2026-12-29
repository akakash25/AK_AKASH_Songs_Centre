(() => {
  'use strict';

  const SONGS = window.SONGS_DATA || [];
  const $ = (id) => document.getElementById(id);
  const bgAudio = $('bg-audio');

  const STAGE_COLORS = {
    'ace-neon': '#38bdf8',
    azure: '#38bdf8',
    gold: '#facc15',
    warm: '#a78bfa'
  };

  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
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
    'ெ': 'e', 'ே': 'ae', 'ை': 'ai', 'ொ': 'o', 'ோ': 'oo', 'ௌ': 'au', '்': ''
  };

  const state = {
    songIndex: 0,
    recordMode: 'karaoke', // 'guide' | 'karaoke' | 'solo'
    customBgmUrl: null,
    customBgmBuffer: null,
    reverbAmt: 0, // 0 = ZERO echo by default!
    fx: 'studio',
    karaokeReduce: true,
    vocalCutStrength: 1.0,
    isTestingBgm: false,
    beatGuide: true,
    monitor: false,
    countdown: true,
    tanglish: true,
    latencyMs: 0,
    isRecording: false,
    isPaused: false,
    seconds: 0,
    timerId: null,
    scoreTimerId: null,
    rafId: null,
    audioCtx: null,
    bgSource: null,
    karaokeNodes: null,
    micStream: null,
    micAnalyser: null,
    micBoostNode: null,
    micMonitorGain: null,
    mediaRecorder: null,
    chunks: [],
    recordedBlob: null,
    bgBuffer: null,
    parsedLyrics: [],
    activeLyricIdx: -1,
    pitchHistory: [],
    latestMidi: 0,
    latestRms: 0,
    score: 0,
    streak: 0,
    maxStreak: 0,
    pitchHits: 0,
    pitchSamples: 0,
    rhythmHits: 0,
    rhythmSamples: 0,
    lyricHits: 0,
    lyricSamples: 0,
    takes: [],
    lastGrade: 'B',
    lastMetrics: { lyricsPct: 0, rhythmPct: 0, pitchPct: 0 }
  };

  let bgStallTimer = null;
  let bgFetchTimer = null;
  let lastBgProgress = 0;
  let calloutTimer = null;

  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function tamilToTanglish(text) {
    if (!text || !/[\u0B80-\u0BFF]/.test(text)) return text;
    let out = '';
    const chars = Array.from(text);
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (TAMIL_VOWELS[ch]) out += TAMIL_VOWELS[ch];
      else if (TAMIL_CONSONANTS[ch]) {
        const next = chars[i + 1];
        if (next && TAMIL_VOWEL_SIGNS[next] !== undefined) {
          out += TAMIL_CONSONANTS[ch] + TAMIL_VOWEL_SIGNS[next];
          i++;
        } else {
          out += TAMIL_CONSONANTS[ch] + 'a';
        }
      } else if (ch === 'ஃ') out += 'k';
      else out += ch;
    }
    return out;
  }

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function ensureAudioCtx() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!state.audioCtx) state.audioCtx = new Ctx();
    if (state.audioCtx.state === 'suspended') state.audioCtx.resume().catch(() => {});
    return state.audioCtx;
  }

  function isCrossOriginOrFile(src) {
    if (location.protocol === 'file:') return true;
    if (!src) return true;
    try { return new URL(src, location.href).origin !== location.origin; } catch { return true; }
  }

  function setupBgAudioGraph(src) {
    const ctx = ensureAudioCtx();
    if (!ctx || !src) return;
    if (!state.bgSource) {
      try {
        // #bg-audio uses crossorigin="anonymous", and GitHub Pages sends CORS *,
        // so live karaoke vocal cancellation works on both Web AND Android APK WebView!
        state.bgSource = ctx.createMediaElementSource(bgAudio);
        state.bgSource.connect(ctx.destination);
      } catch {}
    }
  }

  function applyKaraokeFilter(enable) {
    const ctx = state.audioCtx;
    if (!ctx || !state.bgSource) return;
    try {
      state.bgSource.disconnect();
      if (state.karaokeNodes) {
        state.karaokeNodes.forEach((n) => { try { n.disconnect(); } catch {} });
        state.karaokeNodes = null;
      }
      if (!enable || state.vocalCutStrength <= 0) {
        state.bgSource.connect(ctx.destination);
        return;
      }

      const cut = state.vocalCutStrength; // 0..1 (default 1.0 = 0% dry original voice!)
      const nodes = [];

      if (cut < 1) {
        const dryGain = ctx.createGain();
        dryGain.gain.value = 1 - cut;
        state.bgSource.connect(dryGain);
        dryGain.connect(ctx.destination);
        nodes.push(dryGain);
      }

      // 1. Strict L - R center-channel cancellation + deep vocal-band suppression (1.75 kHz, -10 dB)
      const splitter = ctx.createChannelSplitter(2);
      const invR = ctx.createGain();
      invR.gain.value = -1;
      const sideSum = ctx.createGain();
      sideSum.gain.value = cut * 0.95;
      const vocalDip = ctx.createBiquadFilter();
      vocalDip.type = 'peaking';
      vocalDip.frequency.value = 1750;
      vocalDip.Q.value = 0.7;
      vocalDip.gain.value = -10 * cut;

      state.bgSource.connect(splitter);
      splitter.connect(sideSum, 0);
      splitter.connect(invR, 1);
      invR.connect(sideSum);
      sideSum.connect(vocalDip);
      vocalDip.connect(ctx.destination);
      nodes.push(splitter, invR, sideSum, vocalDip);

      // 2. Cascaded 24dB/oct low-pass at 120 Hz (strict sub-bass & kick only — zero male/female vocals!)
      const lp1 = ctx.createBiquadFilter();
      lp1.type = 'lowpass';
      lp1.frequency.value = 120;
      const lp2 = ctx.createBiquadFilter();
      lp2.type = 'lowpass';
      lp2.frequency.value = 120;
      const bassGain = ctx.createGain();
      bassGain.gain.value = cut * 0.85;

      state.bgSource.connect(lp1);
      lp1.connect(lp2);
      lp2.connect(bassGain);
      bassGain.connect(ctx.destination);
      nodes.push(lp1, lp2, bassGain);

      // 3. Gentle air high-pass at 8 kHz for cymbals/hi-hats without vocal midrange
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 8000;
      const airGain = ctx.createGain();
      airGain.gain.value = cut * 0.45;
      state.bgSource.connect(hp);
      hp.connect(airGain);
      airGain.connect(ctx.destination);
      nodes.push(hp, airGain);

      state.karaokeNodes = nodes;
    } catch {
      try { state.bgSource.connect(ctx.destination); } catch {}
    }
  }

  // Autocorrelation Pitch Detection (Hz -> Note)
  function detectPitch(buf, sampleRate) {
    let rms = 0;
    for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
    rms = Math.sqrt(rms / buf.length);
    if (rms < 0.015) return { hz: 0, rms };

    let bestOffset = -1;
    let bestCorr = 0;
    const minLag = Math.floor(sampleRate / 900);
    const maxLag = Math.floor(sampleRate / 70);

    for (let lag = minLag; lag <= maxLag; lag++) {
      let corr = 0;
      for (let i = 0; i < buf.length - lag; i++) {
        corr += buf[i] * buf[i + lag];
      }
      if (corr > bestCorr) {
        bestCorr = corr;
        bestOffset = lag;
      }
    }
    if (bestOffset === -1) return { hz: 0, rms };
    return { hz: sampleRate / bestOffset, rms };
  }

  function hzToNote(hz) {
    if (!hz || hz < 50) return { name: '—', midi: 0 };
    const midi = Math.round(12 * Math.log2(hz / 440) + 69);
    const name = NOTE_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
    return { name, midi };
  }

  function prewarmFirstChunk(src) {
    if (!src || location.protocol === 'file:' || typeof fetch !== 'function') return;
    fetch(src, { headers: { Range: 'bytes=0-524287' } }).catch(() => {});
  }

  function assignLyricLevels(lines) {
    return lines.map((l, idx) => {
      const txt = l.text || '';
      const energy =
        (/[!?]/.test(txt) ? 2 : 0) +
        (txt.length > 36 ? 1 : txt.length < 18 ? -1 : 0) +
        ((idx % 4 === 1) ? 1 : (idx % 4 === 3) ? -1 : 0);
      const level = energy >= 2 ? 'high' : energy <= -1 ? 'low' : 'center';
      return { ...l, level };
    });
  }

  function parseLRC(text) {
    const out = [];
    const rx = /\[(\d{2}):(\d{2}(?:\.\d+)?)\](.*)/;
    for (const raw of String(text).split('\n')) {
      const m = raw.match(rx);
      if (m) {
        const time = Number(m[1]) * 60 + Number(m[2]);
        const line = m[3].trim();
        if (line) out.push({ time, text: line });
      } else if (raw.trim() && !raw.startsWith('[')) {
        out.push({ time: null, text: raw.trim() });
      }
    }
    return assignLyricLevels(out);
  }

  function displayLine(line) {
    if (!line) return '';
    return state.tanglish ? tamilToTanglish(line.text) : line.text;
  }

  function renderLyrics() {
    const list = $('lyrics-scroll-list');
    if (!state.parsedLyrics.length) {
      list.innerHTML = '<div class="muted-text small-text">No synced lyrics yet. Click Sync LRCLIB or Paste .lrc.</div>';
      $('lyric-prev').textContent = '—';
      $('lyric-curr').textContent = SONGS[state.songIndex]?.title || 'Ready to sing';
      $('lyric-next').textContent = 'Sing along with background music!';
      return;
    }
    list.innerHTML = state.parsedLyrics
      .map((l, i) => `<button class="lyric-line ${i === state.activeLyricIdx ? 'active' : ''}" data-i="${i}" type="button">${escapeHTML(displayLine(l))}</button>`)
      .join('');
    list.querySelectorAll('.lyric-line').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.parsedLyrics[Number(btn.dataset.i)];
        if (item && item.time !== null && Number.isFinite(bgAudio.duration)) {
          bgAudio.currentTime = item.time;
        }
      });
    });
    updateTeleprompter();
  }

  function updateTeleprompter() {
    const idx = state.activeLyricIdx;
    if (!state.parsedLyrics.length) return;
    $('lyric-prev').textContent = idx > 0 ? displayLine(state.parsedLyrics[idx - 1]) : '♪ ♪ ♪';
    $('lyric-curr').textContent = idx >= 0 ? displayLine(state.parsedLyrics[idx]) : displayLine(state.parsedLyrics[0]);
    $('lyric-next').textContent = idx + 1 < state.parsedLyrics.length ? displayLine(state.parsedLyrics[idx + 1]) : '— End —';
    const targetLevel = idx >= 0 ? state.parsedLyrics[idx]?.level : null;
    $('target-band-badge').textContent = targetLevel ? `Target: ${targetLevel.toUpperCase()}` : 'Target: —';
  }

  function syncLyricsAt(t) {
    if (!state.parsedLyrics.length) return;
    const adjusted = t - (state.latencyMs / 1000);
    let active = -1;
    for (let i = 0; i < state.parsedLyrics.length; i++) {
      if (state.parsedLyrics[i].time !== null && adjusted >= state.parsedLyrics[i].time) active = i;
    }
    if (active !== state.activeLyricIdx) {
      state.activeLyricIdx = active;
      updateTeleprompter();
      $('lyrics-scroll-list').querySelectorAll('.lyric-line').forEach((el, i) => {
        el.classList.toggle('active', i === active);
        if (i === active) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }
  }

  const LYRICS_CACHE_KEY = 'ak_akash_lyrics_cache';
  let studioLyricsSeq = 0;

  function loadStudioLyricsCache() {
    try { return JSON.parse(localStorage.getItem(LYRICS_CACHE_KEY) || '{}'); } catch { return {}; }
  }

  function saveStudioLyricsCache(obj) {
    try { localStorage.setItem(LYRICS_CACHE_KEY, JSON.stringify(obj)); } catch {}
  }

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

  async function fetchLyricsForCurrentSong(forceRefresh = false) {
    const song = SONGS[state.songIndex];
    if (!song) return;
    const mySeq = ++studioLyricsSeq;
    state.activeLyricIdx = -1;

    const cache = loadStudioLyricsCache();
    if (!forceRefresh && cache[song.id]) {
      state.parsedLyrics = parseLRC(cache[song.id].raw);
      renderLyrics();
      return;
    }

    $('lyric-curr').textContent = `Syncing lyrics for "${song.title}"...`;
    const queries = [];
    if (song.lyricQuery) queries.push(song.lyricQuery);
    const isIndep = /independent/i.test(song.movie || '');
    if (song.movie && !isIndep) queries.push(`${song.title} ${song.movie}`);
    const primarySinger = (song.singer || '').split(',')[0].trim();
    if (primarySinger) queries.push(`${song.title} ${primarySinger}`);
    queries.push(song.title);

    let found = null;
    for (const q of [...new Set(queries)]) {
      const items = await queryLRCLIB(q);
      const synced = items.find((x) => x.syncedLyrics);
      if (synced) { found = { raw: synced.syncedLyrics, synced: true }; break; }
      if (!found) {
        const plain = items.find((x) => x.plainLyrics);
        if (plain) found = { raw: plain.plainLyrics, synced: false };
      }
    }

    if (mySeq !== studioLyricsSeq) return;
    if (found) {
      cache[song.id] = found;
      saveStudioLyricsCache(cache);
      state.parsedLyrics = parseLRC(found.raw);
    } else {
      state.parsedLyrics = [];
    }
    renderLyrics();
  }

  function showCallout(text) {
    const el = $('hit-callout');
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(calloutTimer);
    calloutTimer = setTimeout(() => el.classList.remove('show'), 450);
  }

  // Real-time 100ms Scoring Loop (accurate, not tied to 60fps!)
  function runScoreTick() {
    if (!state.isRecording || state.isPaused) return;
    state.rhythmSamples += 1;
    state.lyricSamples += 1;
    const rms = state.latestRms;
    const midi = state.latestMidi;
    const activeLine = state.activeLyricIdx >= 0 ? state.parsedLyrics[state.activeLyricIdx] : null;

    if (rms > 0.018) {
      state.rhythmHits += 1;
      if (activeLine || !state.parsedLyrics.length) state.lyricHits += 1;
      state.pitchSamples += 1;

      // Compare sung pitch band gently against High / Avg / Low target bar
      let bandMatch = midi > 36 && midi < 88;
      if (activeLine && bandMatch) {
        if (activeLine.level === 'high') bandMatch = midi >= 56;
        else if (activeLine.level === 'low') bandMatch = midi <= 64;
        else bandMatch = midi >= 48 && midi <= 70;
      }

      if (bandMatch) {
        state.pitchHits += 1;
        state.streak += 1;
        state.maxStreak = Math.max(state.maxStreak, state.streak);
        state.score = Math.min(10000, state.score + 18);
        if (state.streak % 15 === 0) showCallout('PERFECT! 🔥');
        else if (state.streak % 8 === 0) showCallout('GREAT! ✨');
      } else if (midi > 36) {
        state.score = Math.min(10000, state.score + 6);
        state.streak = Math.max(0, state.streak - 1);
      }
    } else {
      state.streak = 0;
    }

    const pitchPct = state.pitchSamples ? Math.round((state.pitchHits / state.pitchSamples) * 100) : 0;
    const rhythmPct = state.rhythmSamples ? Math.min(100, Math.round((state.rhythmHits / state.rhythmSamples) * 130)) : 0;
    $('hud-score').textContent = String(state.score);
    $('hud-pitch').textContent = `${pitchPct}%`;
    $('hud-rhythm').textContent = `${rhythmPct}%`;
    $('hud-streak').textContent = `${state.streak}x`;
  }

  function resizeHiDPI(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { w: canvas.width, h: canvas.height };
    const tw = Math.round(rect.width * dpr);
    const th = Math.round(rect.height * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
    return { w: canvas.width, h: canvas.height };
  }

  function startVisualLoop() {
    const lane = $('pitch-lane-canvas');
    const lCtx = lane.getContext('2d');
    const meter = $('mic-meter-canvas');
    const mCtx = meter.getContext('2d');
    const timeData = new Float32Array(1024);

    function frame() {
      state.rafId = requestAnimationFrame(frame);
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#38bdf8';
      const accent2 = getComputedStyle(document.documentElement).getPropertyValue('--accent-2').trim() || '#ec4899';

      let midi = 0;
      let rms = 0;
      if (state.micAnalyser && state.audioCtx) {
        state.micAnalyser.getFloatTimeDomainData(timeData);
        const det = detectPitch(timeData, state.audioCtx.sampleRate);
        rms = det.rms;
        const note = hzToNote(det.hz);
        midi = note.midi;
        $('detected-note').textContent = `Note: ${note.name}`;
      }
      state.latestMidi = midi;
      state.latestRms = rms;

      // HiDPI Mic Meter
      const mm = resizeHiDPI(meter);
      mCtx.clearRect(0, 0, mm.w, mm.h);
      const grad = mCtx.createLinearGradient(0, 0, mm.w, 0);
      grad.addColorStop(0, accent);
      grad.addColorStop(1, accent2);
      mCtx.fillStyle = grad;
      mCtx.fillRect(0, mm.h * 0.16, Math.min(mm.w, Math.max(6, rms * mm.w * 4.5)), mm.h * 0.68);

      // HiDPI Pitch & Lyric Guide Lane
      const ln = resizeHiDPI(lane);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      lCtx.clearRect(0, 0, ln.w, ln.h);

      lCtx.strokeStyle = 'rgba(255,255,255,0.08)';
      lCtx.lineWidth = 1;
      for (const ratio of [0.22, 0.5, 0.78]) {
        const y = ln.h * ratio;
        lCtx.beginPath();
        lCtx.moveTo(0, y);
        lCtx.lineTo(ln.w, y);
        lCtx.stroke();
      }

      const headX = ln.w * 0.28;
      const curTime = (bgAudio.currentTime || 0) - (state.latencyMs / 1000);
      const pxPerSec = 95 * dpr;

      lCtx.font = `700 ${Math.round(10 * dpr)}px Segoe UI, sans-serif`;
      lCtx.fillStyle = 'rgba(255,255,255,0.4)';
      lCtx.fillText('HIGH', 8 * dpr, ln.h * 0.22 + 3 * dpr);
      lCtx.fillText('AVG', 8 * dpr, ln.h * 0.5 + 3 * dpr);
      lCtx.fillText('LOW', 8 * dpr, ln.h * 0.78 + 3 * dpr);

      // Scrolling lyric target bars
      if (state.parsedLyrics.length) {
        for (let i = 0; i < state.parsedLyrics.length; i++) {
          const item = state.parsedLyrics[i];
          if (item.time === null) continue;
          const nextTime = state.parsedLyrics[i + 1]?.time ?? (item.time + 3.5);
          const dur = Math.min(4.5, Math.max(1.6, nextTime - item.time));
          const xStart = headX + (item.time - curTime) * pxPerSec;
          const barW = Math.max(46 * dpr, dur * pxPerSec - 6 * dpr);
          if (xStart + barW < 0 || xStart > ln.w) continue;

          const y = item.level === 'high' ? ln.h * 0.22 : item.level === 'low' ? ln.h * 0.78 : ln.h * 0.5;
          const isHitting = curTime >= item.time && curTime <= item.time + dur;
          const barH = 22 * dpr;

          lCtx.fillStyle = isHitting ? accent2 : 'rgba(56, 189, 248, 0.28)';
          lCtx.strokeStyle = isHitting ? '#ffffff' : accent;
          lCtx.lineWidth = (isHitting ? 2 : 1) * dpr;
          lCtx.beginPath();
          if (lCtx.roundRect) lCtx.roundRect(xStart, y - barH / 2, barW, barH, 8 * dpr);
          else lCtx.rect(xStart, y - barH / 2, barW, barH);
          lCtx.fill();
          lCtx.stroke();

          lCtx.fillStyle = '#ffffff';
          lCtx.font = `700 ${Math.round(11 * dpr)}px Segoe UI, sans-serif`;
          lCtx.fillText(displayLine(item).slice(0, 24), xStart + 8 * dpr, y + 4 * dpr, Math.max(24 * dpr, barW - 16 * dpr));
        }
      }

      // Beat guide pulse on the vertical hit-line
      const beatPulse = state.beatGuide && state.isRecording && !state.isPaused
        ? Math.pow(Math.abs(Math.sin((bgAudio.currentTime || 0) * Math.PI * 2)), 4)
        : 0;

      if (beatPulse > 0.2) {
        lCtx.strokeStyle = `rgba(255, 255, 255, ${beatPulse * 0.45})`;
        lCtx.lineWidth = (4 + beatPulse * 6) * dpr;
        lCtx.beginPath();
        lCtx.moveTo(headX, 0);
        lCtx.lineTo(headX, ln.h);
        lCtx.stroke();
      }

      // Vertical hit-line
      lCtx.strokeStyle = accent2;
      lCtx.lineWidth = 3 * dpr;
      lCtx.beginPath();
      lCtx.moveTo(headX, 0);
      lCtx.lineTo(headX, ln.h);
      lCtx.stroke();

      // Scrolling live mic pitch ribbon
      state.pitchHistory.push(midi > 0 ? Math.max(40, Math.min(84, midi)) : 0);
      if (state.pitchHistory.length > 90) state.pitchHistory.shift();

      const stepX = headX / 90;
      lCtx.lineWidth = 3.5 * dpr;
      lCtx.strokeStyle = accent;
      lCtx.beginPath();
      let started = false;
      state.pitchHistory.forEach((m, idx) => {
        if (m === 0) { started = false; return; }
        const x = idx * stepX;
        const y = ln.h - ((m - 38) / 48) * (ln.h - 20 * dpr) - 10 * dpr;
        if (!started) { lCtx.moveTo(x, y); started = true; }
        else lCtx.lineTo(x, y);
      });
      lCtx.stroke();

      if (midi > 0) {
        const dotY = ln.h - ((Math.max(40, Math.min(84, midi)) - 38) / 48) * (ln.h - 20 * dpr) - 10 * dpr;
        lCtx.beginPath();
        lCtx.arc(headX, dotY, 6 * dpr, 0, Math.PI * 2);
        lCtx.fillStyle = '#ffffff';
        lCtx.fill();
      }
    }
    requestAnimationFrame(frame);
  }

  function getSupportedMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    for (const t of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']) {
      if (MediaRecorder.isTypeSupported(t)) return t;
    }
    return '';
  }

  async function runCountdown() {
    const ov = $('countdown-overlay');
    ov.classList.remove('hidden');
    for (const n of ['3', '2', '1']) {
      ov.textContent = n;
      await new Promise((r) => setTimeout(r, 650));
    }
    ov.classList.add('hidden');
  }

  async function startRecording() {
    const song = SONGS[state.songIndex];
    if (!song) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('rec-status').textContent = 'Microphone API unavailable in this browser.';
      return;
    }
    try {
      state.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
          sampleRate: 48000
        }
      });
    } catch {
      $('rec-status').textContent = 'Microphone permission denied. Please allow mic access.';
      return;
    }

    if (window.AK_SFX) window.AK_SFX.setMutedForRecording(true);
    const ctx = ensureAudioCtx();
    setupBgAudioGraph(song.src);
    state.chunks = [];
    state.recordedBlob = null;
    state.bgBuffer = null;
    state.seconds = 0;
    state.score = 0;
    state.streak = 0;
    state.maxStreak = 0;
    state.pitchHits = 0;
    state.pitchSamples = 0;
    state.rhythmHits = 0;
    state.rhythmSamples = 0;
    state.lyricHits = 0;
    state.lyricSamples = 0;
    state.isPaused = false;
    lastBgProgress = Date.now();

    $('result-panel').classList.add('hidden');
    $('btn-start-rec').classList.add('hidden');
    $('btn-pause-rec').classList.remove('hidden');
    $('btn-pause-rec').textContent = '⏸ Pause';
    $('btn-stop-rec').classList.remove('hidden');

    const enableLiveKaraoke = state.recordMode === 'karaoke' && !state.customBgmUrl;
    let playSrc = state.customBgmUrl || song.src;
    if (!state.customBgmUrl && window.AK_OFFLINE) {
      try {
        const localUrl = await window.AK_OFFLINE.getPlayableUrl(song.id);
        if (localUrl) playSrc = localUrl;
      } catch {}
    }
    bgAudio.src = playSrc;
    bgAudio.preload = 'auto';
    bgAudio.playbackRate = Number($('sl-tempo').value || 1);
    bgAudio.muted = state.countdown;
    bgAudio.volume = Number($('sl-bg-vol').value || 0.7);
    if (!state.customBgmUrl) {
      setupBgAudioGraph(song.src);
      applyKaraokeFilter(enableLiveKaraoke);
    } else {
      applyKaraokeFilter(false);
    }
    bgAudio.play().catch(() => {});

    if (state.countdown) {
      $('rec-status').textContent = 'Buffering & counting down...';
      await runCountdown();
      try {
        if (bgAudio.readyState >= 1) bgAudio.currentTime = 0;
      } catch {}
      bgAudio.muted = false;
    }

    clearTimeout(bgStallTimer);
    bgStallTimer = setTimeout(() => {
      const noProgress = Date.now() - lastBgProgress >= 4800;
      if (state.isRecording && bgAudio.readyState < 2 && bgAudio.networkState !== 2 && noProgress) {
        bgAudio.src = song.src;
        bgAudio.muted = false;
        bgAudio.play().catch(() => {});
      }
    }, 5000);

    let recordStream = state.micStream;
    if (ctx) {
      const micSrc = ctx.createMediaStreamSource(state.micStream);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 85;

      const micBoost = ctx.createGain();
      micBoost.gain.value = Number($('sl-mic-boost')?.value || 1.5);
      state.micBoostNode = micBoost;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -24;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.2;

      state.micAnalyser = ctx.createAnalyser();
      state.micAnalyser.fftSize = 1024;

      const dest = ctx.createMediaStreamDestination();
      micSrc.connect(hp);
      hp.connect(micBoost);
      micBoost.connect(comp);
      comp.connect(state.micAnalyser);
      comp.connect(dest);
      recordStream = dest.stream;

      state.micMonitorGain = ctx.createGain();
      state.micMonitorGain.gain.value = state.monitor ? 0.6 : 0;
      comp.connect(state.micMonitorGain);
      state.micMonitorGain.connect(ctx.destination);
    }

    const srcToFetch = state.customBgmUrl || song.src;
    clearTimeout(bgFetchTimer);
    if (ctx && (state.customBgmUrl || location.protocol !== 'file:')) {
      bgFetchTimer = setTimeout(() => {
        if (!state.isRecording) return;
        if (state.customBgmBuffer) { state.bgBuffer = state.customBgmBuffer; return; }
        fetch(srcToFetch)
          .then((r) => r.arrayBuffer())
          .then((arr) => ctx.decodeAudioData(arr))
          .then((dec) => { state.bgBuffer = dec; })
          .catch(() => {});
      }, 4000);
    }

    const mime = getSupportedMime();
    const recOpts = mime ? { mimeType: mime, audioBitsPerSecond: 192000 } : { audioBitsPerSecond: 192000 };
    state.mediaRecorder = new MediaRecorder(recordStream, recOpts);
    state.mediaRecorder.ondataavailable = (e) => { if (e.data?.size) state.chunks.push(e.data); };
    state.mediaRecorder.onstop = showPerformanceScoreCard;
    state.mediaRecorder.start(250);

    state.isRecording = true;
    $('rec-status').textContent = '🔴 Singing live! Background music + lyrics active.';
    $('studio-timer').textContent = '00:00';
    state.timerId = setInterval(() => {
      if (!state.isPaused) {
        state.seconds += 1;
        $('studio-timer').textContent = formatTime(state.seconds);
      }
    }, 1000);
    clearInterval(state.scoreTimerId);
    state.scoreTimerId = setInterval(runScoreTick, 100);
  }

  function togglePause() {
    if (!state.mediaRecorder || !state.isRecording) return;
    if (!state.isPaused) {
      state.isPaused = true;
      if (state.mediaRecorder.state === 'recording') state.mediaRecorder.pause();
      bgAudio.pause();
      $('btn-pause-rec').textContent = '▶ Resume';
      $('rec-status').textContent = 'Recording paused.';
    } else {
      state.isPaused = false;
      if (state.mediaRecorder.state === 'paused') state.mediaRecorder.resume();
      bgAudio.play().catch(() => {});
      $('btn-pause-rec').textContent = '⏸ Pause';
      $('rec-status').textContent = '🔴 Recording resumed!';
    }
  }

  function stopRecording() {
    state.isRecording = false;
    state.isPaused = false;
    clearInterval(state.timerId);
    clearInterval(state.scoreTimerId);
    clearTimeout(bgStallTimer);
    clearTimeout(bgFetchTimer);
    if (window.AK_SFX) window.AK_SFX.setMutedForRecording(false);
    applyKaraokeFilter(false);
    bgAudio.pause();
    if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
      state.mediaRecorder.stop();
    }
    if (state.micStream) {
      state.micStream.getTracks().forEach((t) => t.stop());
      state.micStream = null;
    }
    state.micAnalyser = null;
    $('btn-start-rec').classList.remove('hidden');
    $('btn-pause-rec').classList.add('hidden');
    $('btn-stop-rec').classList.add('hidden');
  }

  function renderTakes() {
    const panel = $('takes-panel');
    const list = $('takes-list');
    if (!state.takes.length) {
      panel.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');
    list.innerHTML = state.takes
      .map(
        (tk, i) => `
          <div class="take-item">
            <span><strong>Take ${tk.num}</strong> · ${escapeHTML(tk.grade)} · ${tk.score} pts</span>
            <button class="chip-btn btn-use-take" data-ti="${i}" type="button">Load</button>
          </div>
        `
      )
      .join('');
    list.querySelectorAll('.btn-use-take').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tk = state.takes[Number(btn.dataset.ti)];
        if (!tk) return;
        state.recordedBlob = tk.blob;
        state.score = tk.score;
        state.lastGrade = tk.grade;
        state.lastMetrics = tk.metrics;
        $('final-score-text').textContent = `${tk.score} pts`;
        $('final-grade').textContent = tk.grade;
        $('sc-lyrics').textContent = `${tk.metrics.lyricsPct}%`;
        $('sc-rhythm').textContent = `${tk.metrics.rhythmPct}%`;
        $('sc-pitch').textContent = `${tk.metrics.pitchPct}%`;
        $('preview-player').src = tk.url;
        $('preview-player').classList.remove('hidden');
        $('result-panel').classList.remove('hidden');
      });
    });
  }

  function showPerformanceScoreCard() {
    state.recordedBlob = new Blob(state.chunks, { type: state.mediaRecorder?.mimeType || 'audio/webm' });
    const pitchPct = state.pitchSamples ? Math.round((state.pitchHits / state.pitchSamples) * 100) : 78;
    const rhythmPct = state.rhythmSamples ? Math.min(100, Math.round((state.rhythmHits / state.rhythmSamples) * 130)) : 80;
    const lyricsPct = state.lyricSamples ? Math.min(100, Math.round((state.lyricHits / state.lyricSamples) * 130)) : 82;
    const avg = Math.round((pitchPct + rhythmPct + lyricsPct) / 3);
    const grade = avg >= 92 ? 'S+' : avg >= 85 ? 'S' : avg >= 75 ? 'A+' : avg >= 65 ? 'A' : 'B';

    state.lastGrade = grade;
    state.lastMetrics = { lyricsPct, rhythmPct, pitchPct };
    $('final-score-text').textContent = `${state.score} pts`;
    $('final-grade').textContent = grade;
    $('sc-lyrics').textContent = `${lyricsPct}%`;
    $('sc-rhythm').textContent = `${rhythmPct}%`;
    $('sc-pitch').textContent = `${pitchPct}%`;
    $('sc-latency').textContent = `${state.latencyMs} ms`;
    $('result-panel').classList.remove('hidden');
    $('rec-status').textContent = 'Finished! Generate your Own Voice Song or save your Score Card.';

    // Save into Session Take History (max 5 takes, local memory only)
    const takeUrl = URL.createObjectURL(state.recordedBlob);
    state.takes.unshift({
      num: (state.takes[0]?.num || 0) + 1,
      score: state.score,
      grade,
      metrics: { lyricsPct, rhythmPct, pitchPct },
      blob: state.recordedBlob,
      url: takeUrl
    });
    if (state.takes.length > 5) state.takes.pop();
    renderTakes();
  }

  // True Multi-Band Vocal Isolator in OfflineAudioContext (fixes unfiltered mono vocal leak!)
  async function renderVocalRemovedInstrumental(srcBuffer, cutStrength) {
    const chs = Math.max(2, srcBuffer.numberOfChannels);
    const off = new OfflineAudioContext(chs, srcBuffer.length, srcBuffer.sampleRate);

    // Pure side-channel (L - R) cancels 100% of dead-center dry lead vocals
    const sideBuf = off.createBuffer(2, srcBuffer.length, srcBuffer.sampleRate);
    const lIn = srcBuffer.getChannelData(0);
    const rIn = srcBuffer.numberOfChannels > 1 ? srcBuffer.getChannelData(1) : lIn;
    const lOut = sideBuf.getChannelData(0);
    const rOut = sideBuf.getChannelData(1);
    const monoBuf = off.createBuffer(1, srcBuffer.length, srcBuffer.sampleRate);
    const mOut = monoBuf.getChannelData(0);
    for (let i = 0; i < srcBuffer.length; i++) {
      const s = (lIn[i] - rIn[i]) * 0.92;
      lOut[i] = s;
      rOut[i] = -s;
      mOut[i] = (lIn[i] + rIn[i]) * 0.5;
    }

    // Dry blend (0 when cutStrength === 1.0)
    if (cutStrength < 1) {
      const drySrc = off.createBufferSource();
      drySrc.buffer = srcBuffer;
      const dryGain = off.createGain();
      dryGain.gain.value = 1 - cutStrength;
      drySrc.connect(dryGain);
      dryGain.connect(off.destination);
      drySrc.start(0);
    }

    // Side instrumental + deep vocal-band suppression (1.75 kHz, -10 dB)
    const sideSrc = off.createBufferSource();
    sideSrc.buffer = sideBuf;
    const presenceDip = off.createBiquadFilter();
    presenceDip.type = 'peaking';
    presenceDip.frequency.value = 1750;
    presenceDip.Q.value = 0.7;
    presenceDip.gain.value = -10 * cutStrength;
    const sideGain = off.createGain();
    sideGain.gain.value = cutStrength;
    sideSrc.connect(presenceDip);
    presenceDip.connect(sideGain);
    sideGain.connect(off.destination);
    sideSrc.start(0);

    // Cascaded 24dB/oct low-pass at 120 Hz keeps ONLY kick drum & sub-bass (zero male/female vocals!)
    const bassSrc = off.createBufferSource();
    bassSrc.buffer = monoBuf;
    const lp1 = off.createBiquadFilter();
    lp1.type = 'lowpass';
    lp1.frequency.value = 120;
    const lp2 = off.createBiquadFilter();
    lp2.type = 'lowpass';
    lp2.frequency.value = 120;
    const bassGain = off.createGain();
    bassGain.gain.value = 0.85 * cutStrength;
    bassSrc.connect(lp1);
    lp1.connect(lp2);
    lp2.connect(bassGain);
    bassGain.connect(off.destination);
    bassSrc.start(0);

    // Air high-pass at 8 kHz preserves cymbals/hi-hats cleanly without vocal body
    const airSrc = off.createBufferSource();
    airSrc.buffer = monoBuf;
    const hp = off.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 8000;
    const airGain = off.createGain();
    airGain.gain.value = 0.45 * cutStrength;
    airSrc.connect(hp);
    hp.connect(airGain);
    airGain.connect(off.destination);
    airSrc.start(0);

    return off.startRendering();
  }

  function encodeWAV(audioBuffer) {
    const numCh = audioBuffer.numberOfChannels;
    const sr = audioBuffer.sampleRate;
    const len = audioBuffer.length * numCh * 2;
    const buf = new ArrayBuffer(44 + len);
    const view = new DataView(buf);
    const w = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); view.setUint32(4, 36 + len, true); w(8, 'WAVE'); w(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, numCh, true);
    view.setUint32(24, sr, true); view.setUint32(28, sr * numCh * 2, true);
    view.setUint16(32, numCh * 2, true); view.setUint16(34, 16, true);
    w(36, 'data'); view.setUint32(40, len, true);
    let offset = 44;
    const chs = Array.from({ length: numCh }, (_, c) => audioBuffer.getChannelData(c));
    for (let i = 0; i < audioBuffer.length; i++) {
      for (let c = 0; c < numCh; c++) {
        const s = Math.max(-1, Math.min(1, chs[c][i]));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([buf], { type: 'audio/wav' });
  }

  async function generateSong() {
    if (!state.recordedBlob) return;
    const song = SONGS[state.songIndex] || { title: 'Song' };
    const safeTitle = song.title.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'Song';
    $('rec-status').textContent = 'Processing pure voice & clean vocal-isolated mix...';

    try {
      const ctx = ensureAudioCtx();
      const micArr = await state.recordedBlob.arrayBuffer();
      const micBuf = await ctx.decodeAudioData(micArr);

      // 1. Always render a 100% pure voice-only WAV (ZERO creator voice, ZERO echo unless reverb > 0%)
      const pureOff = new OfflineAudioContext(2, micBuf.length, micBuf.sampleRate);
      const pvSrc = pureOff.createBufferSource();
      pvSrc.buffer = micBuf;
      const pvGain = pureOff.createGain();
      pvGain.gain.value = Number($('sl-mix-mic').value || 1.0);
      pvSrc.connect(pvGain);
      pvGain.connect(pureOff.destination);
      if (state.reverbAmt > 0 && state.fx !== 'raw') {
        const delay = pureOff.createDelay();
        delay.delayTime.value = state.fx === 'concert' ? 0.14 : 0.085;
        const fb = pureOff.createGain();
        fb.gain.value = state.reverbAmt * 0.45;
        pvGain.connect(delay);
        delay.connect(fb);
        fb.connect(pureOff.destination);
      }
      pvSrc.start(0);
      const pureRendered = await pureOff.startRendering();
      const pureBlob = encodeWAV(pureRendered);
      const pureUrl = URL.createObjectURL(pureBlob);

      const dlVoice = $('btn-download-voice');
      dlVoice.href = pureUrl;
      dlVoice.download = `${safeTitle} - AK AKASH Pure Voice Only.wav`;
      dlVoice.classList.remove('hidden');

      // 2. If Pure Voice mode is selected, preview & finish right here
      if (state.recordMode === 'solo') {
        const player = $('preview-player');
        player.src = pureUrl;
        player.classList.remove('hidden');
        $('btn-download-song').classList.add('hidden');
        $('rec-status').textContent = 'Done! 100% Pure Voice WAV ready (0% creator voice).';
        return;
      }

      // 3. Load BG buffer (custom imported pure instrumental OR song with multi-band vocal isolation!)
      let bgSourceBuf = state.customBgmBuffer;
      if (!bgSourceBuf) {
        if (!state.bgBuffer && location.protocol !== 'file:') {
          try {
            const r = await fetch(song.src);
            const arr = await r.arrayBuffer();
            state.bgBuffer = await ctx.decodeAudioData(arr);
          } catch {}
        }
        if (state.bgBuffer) {
          bgSourceBuf = await renderVocalRemovedInstrumental(state.bgBuffer, state.vocalCutStrength);
        }
      }

      let outBlob = pureBlob;
      if (bgSourceBuf) {
        const latSec = state.latencyMs / 1000;
        const micStart = latSec < 0 ? Math.abs(latSec) : 0;
        const bgOffset = latSec >= 0 ? latSec : 0;
        const totalLen = Math.ceil(micBuf.length + micStart * micBuf.sampleRate);

        const off = new OfflineAudioContext(2, totalLen, micBuf.sampleRate);
        const micSrc = off.createBufferSource();
        micSrc.buffer = micBuf;
        const micGain = off.createGain();
        micGain.gain.value = Number($('sl-mix-mic').value || 1.0);
        micSrc.connect(micGain);
        micGain.connect(off.destination);

        // Zero echo by default! Only apply reverb/delay when user raises Echo / Reverb slider
        if (state.reverbAmt > 0 && state.fx !== 'raw') {
          const delay = off.createDelay();
          delay.delayTime.value = state.fx === 'concert' ? 0.14 : 0.085;
          const fb = off.createGain();
          fb.gain.value = state.reverbAmt * 0.45;
          micGain.connect(delay);
          delay.connect(fb);
          fb.connect(off.destination);
        }

        const bgSrc = off.createBufferSource();
        bgSrc.buffer = bgSourceBuf;
        const bgGain = off.createGain();
        bgGain.gain.value = Number($('sl-mix-bg').value || 0.7);
        bgSrc.connect(bgGain);
        bgGain.connect(off.destination);

        micSrc.start(micStart);
        bgSrc.start(0, Math.min(bgOffset, Math.max(0, bgSourceBuf.duration - 0.1)));
        const rendered = await off.startRendering();
        outBlob = encodeWAV(rendered);
      }

      const url = URL.createObjectURL(outBlob);
      const player = $('preview-player');
      player.src = url;
      player.classList.remove('hidden');

      const dl = $('btn-download-song');
      dl.href = url;
      dl.download = `${safeTitle} - AK AKASH Clean BG Mix.wav`;
      dl.classList.remove('hidden');
      $('rec-status').textContent = state.customBgmBuffer
        ? 'Done! Mixed with your 100% pure instrumental track.'
        : 'Done! Both Clean BG Mix & Pure Voice Only WAV are ready.';
    } catch {
      const url = URL.createObjectURL(state.recordedBlob);
      const player = $('preview-player');
      player.src = url;
      player.classList.remove('hidden');
      const dlVoice = $('btn-download-voice');
      dlVoice.href = url;
      dlVoice.download = `${safeTitle} - AK AKASH Voice.webm`;
      dlVoice.classList.remove('hidden');
      $('rec-status').textContent = 'Voice-only track ready to download.';
    }
  }

  function saveScoreCardPNG() {
    const song = SONGS[state.songIndex] || { title: 'Own Voice Song', movie: 'AK AKASH' };
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 420;
    const ctx = canvas.getContext('2d');
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#38bdf8';
    const accent2 = getComputedStyle(document.documentElement).getPropertyValue('--accent-2').trim() || '#ec4899';

    const bg = ctx.createLinearGradient(0, 0, 720, 420);
    bg.addColorStop(0, '#091324');
    bg.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 720, 420);

    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, 680, 380);

    ctx.fillStyle = accent;
    ctx.font = '800 18px Segoe UI, sans-serif';
    ctx.fillText('AK AKASH · ACE VOCAL STUDIO', 48, 68);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 32px Segoe UI, sans-serif';
    ctx.fillText(song.title.slice(0, 32), 48, 122);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 18px Segoe UI, sans-serif';
    ctx.fillText(song.movie, 48, 152);

    // Grade Badge
    ctx.fillStyle = accent2;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(560, 56, 108, 108, 22);
    else ctx.rect(560, 56, 108, 108);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 50px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(state.lastGrade, 614, 126);
    ctx.textAlign = 'left';

    ctx.fillStyle = accent;
    ctx.font = '900 44px Segoe UI, sans-serif';
    ctx.fillText(`${state.score} pts`, 48, 224);

    const bars = [
      ['Lyrics Sync', state.lastMetrics.lyricsPct],
      ['Rhythm', state.lastMetrics.rhythmPct],
      ['Pitch Match', state.lastMetrics.pitchPct]
    ];
    bars.forEach(([label, pct], i) => {
      const y = 268 + i * 38;
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 16px Segoe UI, sans-serif';
      ctx.fillText(`${label}`, 48, y + 14);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(175, y, 420, 16);
      ctx.fillStyle = i === 1 ? accent2 : accent;
      ctx.fillRect(175, y, Math.max(8, (pct / 100) * 420), 16);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${pct}%`, 612, y + 14);
    });

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${song.title.replace(/[^a-z0-9-_ ]/gi, '').trim()} - Ace Score Card.png`;
    a.click();
  }

  function renderSongDropdown(filterText = '') {
    const sel = $('studio-song-select');
    const q = filterText.trim().toLowerCase();
    const getRank = (s) => {
      const title = s.title.toLowerCase();
      if (title.startsWith(q)) return 0;
      if (title.split(/\s+/).some((w) => w.startsWith(q))) return 1;
      if (title.includes(q)) return 2;
      if (s.movie.toLowerCase().includes(q) || s.singer.toLowerCase().includes(q)) return 3;
      return 99;
    };
    let matches = SONGS.map((s, idx) => ({ s, idx, rank: q ? getRank(s) : 0 }));
    if (q) {
      matches = matches
        .filter((m) => m.rank < 99)
        .sort((a, b) => a.rank - b.rank || a.s.title.localeCompare(b.s.title));
    }
    if (!matches.length) {
      sel.innerHTML = '<option value="-1">No matching songs</option>';
      return;
    }
    sel.innerHTML = matches.map(({ s, idx }) => `<option value="${idx}">${escapeHTML(s.title)} — ${escapeHTML(s.movie)}</option>`).join('');
    if (q && !matches.some((m) => m.idx === state.songIndex)) {
      state.songIndex = matches[0].idx;
      sel.value = String(state.songIndex);
      $('studio-song-title').textContent = SONGS[state.songIndex]?.title || 'Ace Own Voice Studio';
      prewarmFirstChunk(SONGS[state.songIndex]?.src);
      fetchLyricsForCurrentSong();
    } else {
      sel.value = String(state.songIndex);
    }
  }

  function init() {
    const sel = $('studio-song-select');
    const params = new URLSearchParams(location.search);
    const songId = Number(params.get('song'));
    const foundIdx = SONGS.findIndex((s) => s.id === songId);
    state.songIndex = foundIdx >= 0 ? foundIdx : 0;
    renderSongDropdown('');
    $('studio-song-title').textContent = SONGS[state.songIndex]?.title || 'Ace Own Voice Studio';
    prewarmFirstChunk(SONGS[state.songIndex]?.src);

    // Sync SFX toggle
    const syncSfx = () => {
      const on = window.AK_SFX ? window.AK_SFX.isEnabled() : true;
      $('btn-studio-sfx').textContent = `🔊 SFX: ${on ? 'ON' : 'OFF'}`;
      $('btn-studio-sfx').classList.toggle('active', on);
      $('btn-studio-sfx').setAttribute('aria-pressed', on ? 'true' : 'false');
    };
    syncSfx();
    $('btn-studio-sfx').addEventListener('click', () => {
      if (!window.AK_SFX) return;
      window.AK_SFX.setEnabled(!window.AK_SFX.isEnabled());
      syncSfx();
    });

    $('studio-song-search').addEventListener('input', (e) => renderSongDropdown(e.target.value));
    sel.addEventListener('change', (e) => {
      const idx = Number(e.target.value);
      if (idx < 0) return;
      state.songIndex = idx;
      $('studio-song-title').textContent = SONGS[state.songIndex]?.title || 'Ace Own Voice Studio';
      prewarmFirstChunk(SONGS[state.songIndex]?.src);
      fetchLyricsForCurrentSong();
    });

    $('sl-mic-boost').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $('lbl-mic-boost').textContent = `${Math.round(v * 100)}%`;
      if (state.micBoostNode) state.micBoostNode.gain.value = v;
    });

    $('sl-vocal-cut').addEventListener('input', (e) => {
      const pct = Number(e.target.value);
      state.vocalCutStrength = pct / 100;
      $('lbl-vocal-cut').textContent = `${pct}%`;
      if (state.isRecording && state.recordMode === 'karaoke' && !state.customBgmUrl) {
        applyKaraokeFilter(state.karaokeReduce);
      }
    });

    $('vocal-mode-select').addEventListener('change', (e) => {
      state.recordMode = e.target.value;
      if (state.isRecording && !state.customBgmUrl) {
        applyKaraokeFilter(state.recordMode === 'karaoke' && state.karaokeReduce);
      }
    });

    $('sl-reverb').addEventListener('input', (e) => {
      const pct = Number(e.target.value);
      state.reverbAmt = pct / 100;
      $('lbl-reverb').textContent = `${pct}%`;
    });

    $('btn-import-bgm').addEventListener('click', () => $('bgm-file-input').click());
    $('bgm-file-input').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const ctx = ensureAudioCtx();
        const arr = await file.arrayBuffer();
        state.customBgmBuffer = await ctx.decodeAudioData(arr);
        if (state.customBgmUrl) URL.revokeObjectURL(state.customBgmUrl);
        state.customBgmUrl = URL.createObjectURL(file);
        $('btn-clear-bgm').classList.remove('hidden');
        $('bgm-status').textContent = `Loaded pure instrumental: ${file.name} (0% creator voice!)`;
      } catch {
        $('bgm-status').textContent = 'Could not decode that audio file. Try MP3 or WAV.';
      }
    });
    $('btn-clear-bgm').addEventListener('click', () => {
      if (state.customBgmUrl) URL.revokeObjectURL(state.customBgmUrl);
      state.customBgmUrl = null;
      state.customBgmBuffer = null;
      $('bgm-file-input').value = '';
      $('btn-clear-bgm').classList.add('hidden');
      $('bgm-status').textContent = 'Switched back to built-in song with DSP Vocal Cut.';
    });

    document.querySelectorAll('[data-stage-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const theme = btn.dataset.stageTheme;
        document.documentElement.setAttribute('data-studio-theme', theme);
        const metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme && STAGE_COLORS[theme]) metaTheme.setAttribute('content', STAGE_COLORS[theme]);
        document.querySelectorAll('[data-stage-theme]').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      });
    });

    document.querySelectorAll('[data-fx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.fx = btn.dataset.fx;
        document.querySelectorAll('[data-fx]').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      });
    });

    $('btn-karaoke-reduce').addEventListener('click', () => {
      state.karaokeReduce = !state.karaokeReduce;
      $('btn-karaoke-reduce').textContent = `Vocal Reduce: ${state.karaokeReduce ? 'ON' : 'OFF'}`;
      $('btn-karaoke-reduce').classList.toggle('active', state.karaokeReduce);
      $('btn-karaoke-reduce').setAttribute('aria-pressed', state.karaokeReduce ? 'true' : 'false');
      if (state.isRecording) applyKaraokeFilter(state.karaokeReduce);
    });

    $('btn-beat-guide').addEventListener('click', () => {
      state.beatGuide = !state.beatGuide;
      $('btn-beat-guide').textContent = `Beat: ${state.beatGuide ? 'ON' : 'OFF'}`;
      $('btn-beat-guide').classList.toggle('active', state.beatGuide);
      $('btn-beat-guide').setAttribute('aria-pressed', state.beatGuide ? 'true' : 'false');
    });

    $('btn-monitor').addEventListener('click', () => {
      state.monitor = !state.monitor;
      $('btn-monitor').textContent = `Monitor: ${state.monitor ? 'ON' : 'OFF'}`;
      $('btn-monitor').classList.toggle('active', state.monitor);
      $('btn-monitor').setAttribute('aria-pressed', state.monitor ? 'true' : 'false');
      if (state.micMonitorGain) state.micMonitorGain.gain.value = state.monitor ? 0.6 : 0;
    });

    $('btn-countdown').addEventListener('click', () => {
      state.countdown = !state.countdown;
      $('btn-countdown').textContent = state.countdown ? 'ON' : 'OFF';
      $('btn-countdown').classList.toggle('active', state.countdown);
      $('btn-countdown').setAttribute('aria-pressed', state.countdown ? 'true' : 'false');
    });

    $('btn-tanglish').addEventListener('click', () => {
      state.tanglish = !state.tanglish;
      $('btn-tanglish').textContent = `Tanglish: ${state.tanglish ? 'ON' : 'OFF'}`;
      $('btn-tanglish').classList.toggle('active', state.tanglish);
      $('btn-tanglish').setAttribute('aria-pressed', state.tanglish ? 'true' : 'false');
      renderLyrics();
    });

    $('btn-sync-lyrics').addEventListener('click', () => fetchLyricsForCurrentSong(true));
    $('btn-toggle-lrc').addEventListener('click', () => {
      const hidden = $('lrc-paste-box').classList.toggle('hidden');
      $('btn-toggle-lrc').setAttribute('aria-expanded', hidden ? 'false' : 'true');
    });
    $('btn-apply-lrc').addEventListener('click', () => {
      state.parsedLyrics = parseLRC($('lrc-textarea').value);
      $('lrc-paste-box').classList.add('hidden');
      $('btn-toggle-lrc').setAttribute('aria-expanded', 'false');
      renderLyrics();
    });

    $('sl-bg-vol').addEventListener('input', (e) => {
      $('lbl-bg-vol').textContent = `${Math.round(Number(e.target.value) * 100)}%`;
      bgAudio.volume = Number(e.target.value);
    });
    $('sl-tempo').addEventListener('input', (e) => {
      $('lbl-tempo').textContent = `${Number(e.target.value).toFixed(2)}x`;
      bgAudio.playbackRate = Number(e.target.value);
    });
    $('sl-latency').addEventListener('input', (e) => {
      state.latencyMs = Number(e.target.value);
      $('lbl-latency').textContent = `${state.latencyMs} ms`;
      $('hud-latency').textContent = `${state.latencyMs} ms`;
    });
    $('btn-auto-latency').addEventListener('click', () => {
      const ctx = ensureAudioCtx();
      const measured = ctx ? Math.round(((ctx.baseLatency || 0.02) + (ctx.outputLatency || 0.04)) * 1000) : 60;
      state.latencyMs = Math.min(250, Math.max(-250, measured));
      $('sl-latency').value = String(state.latencyMs);
      $('lbl-latency').textContent = `${state.latencyMs} ms`;
      $('hud-latency').textContent = `${state.latencyMs} ms`;
    });

    $('sl-mix-mic').addEventListener('input', (e) => { $('lbl-mix-mic').textContent = `${Math.round(Number(e.target.value) * 100)}%`; });
    $('sl-mix-bg').addEventListener('input', (e) => { $('lbl-mix-bg').textContent = `${Math.round(Number(e.target.value) * 100)}%`; });

    $('btn-test-instrumental').addEventListener('click', () => {
      const song = SONGS[state.songIndex];
      if (!song) return;
      if (state.isRecording) return;
      if (state.isTestingBgm && !bgAudio.paused) {
        bgAudio.pause();
        state.isTestingBgm = false;
        applyKaraokeFilter(false);
        $('btn-test-instrumental').textContent = '🎧 Test Clean BGM Only (Before Singing)';
        $('btn-test-instrumental').classList.remove('active');
        return;
      }
      const playSrc = state.customBgmUrl || song.src;
      bgAudio.src = playSrc;
      bgAudio.currentTime = 0;
      bgAudio.muted = false;
      bgAudio.volume = Number($('sl-bg-vol').value || 0.7);
      if (!state.customBgmUrl) {
        setupBgAudioGraph(song.src);
        applyKaraokeFilter(true);
      } else {
        applyKaraokeFilter(false);
      }
      bgAudio.play().catch(() => {});
      state.isTestingBgm = true;
      $('btn-test-instrumental').textContent = '⏹ Stop BGM Preview';
      $('btn-test-instrumental').classList.add('active');
    });

    $('btn-start-rec').addEventListener('click', () => {
      if (state.isTestingBgm) {
        state.isTestingBgm = false;
        $('btn-test-instrumental').textContent = '🎧 Test Clean BGM Only (Before Singing)';
        $('btn-test-instrumental').classList.remove('active');
      }
      startRecording();
    });
    $('btn-pause-rec').addEventListener('click', togglePause);
    $('btn-stop-rec').addEventListener('click', stopRecording);
    $('btn-generate-song').addEventListener('click', generateSong);
    $('btn-save-scorecard').addEventListener('click', saveScoreCardPNG);
    $('btn-reset-take').addEventListener('click', () => {
      $('result-panel').classList.add('hidden');
      $('preview-player').classList.add('hidden');
      $('btn-download-song').classList.add('hidden');
      $('btn-download-voice').classList.add('hidden');
      $('studio-timer').textContent = '00:00';
      $('hud-score').textContent = '0';
      $('hud-pitch').textContent = '—';
      $('hud-rhythm').textContent = '—';
      $('hud-streak').textContent = '0x';
      $('rec-status').textContent = 'Ready for a fresh take!';
    });

    bgAudio.addEventListener('progress', () => { lastBgProgress = Date.now(); });
    bgAudio.addEventListener('timeupdate', () => {
      lastBgProgress = Date.now();
      syncLyricsAt(bgAudio.currentTime || 0);
    });
    bgAudio.addEventListener('ended', () => {
      if (state.isRecording) stopRecording();
    });

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').then((r) => r.update().catch(() => {})).catch(() => {});
    }

    fetchLyricsForCurrentSong();
    startVisualLoop();
  }

  init();
})();
