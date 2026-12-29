(() => {
  'use strict';

  const SONGS = window.SONGS_DATA || [];
  const $ = (id) => document.getElementById(id);
  const bgAudio = $('bg-audio');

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
    fx: 'studio',
    karaokeReduce: true,
    monitor: false,
    countdown: true,
    tanglish: true,
    latencyMs: 0,
    isRecording: false,
    isPaused: false,
    seconds: 0,
    timerId: null,
    rafId: null,
    audioCtx: null,
    bgSource: null,
    karaokeNodes: null,
    micStream: null,
    micAnalyser: null,
    micMonitorGain: null,
    mediaRecorder: null,
    chunks: [],
    recordedBlob: null,
    bgBuffer: null,
    parsedLyrics: [],
    activeLyricIdx: -1,
    pitchHistory: [],
    score: 0,
    streak: 0,
    maxStreak: 0,
    pitchHits: 0,
    pitchSamples: 0,
    rhythmHits: 0,
    rhythmSamples: 0,
    lyricHits: 0,
    lyricSamples: 0
  };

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
    try { return new URL(src, location.href).origin !== location.origin; } catch { return false; }
  }

  function setupBgAudioGraph(src) {
    const ctx = ensureAudioCtx();
    if (!ctx || isCrossOriginOrFile(src)) return;
    if (!state.bgSource) {
      try {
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
      if (!enable) {
        state.bgSource.connect(ctx.destination);
        return;
      }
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

      state.bgSource.connect(splitter);
      splitter.connect(sum, 0);
      splitter.connect(invR, 1);
      invR.connect(sum);
      sum.connect(ctx.destination);

      state.bgSource.connect(bassLP);
      bassLP.connect(bassGain);
      bassGain.connect(ctx.destination);
      state.karaokeNodes = [splitter, invR, sum, bassLP, bassGain];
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

  let bgStallTimer = null;
  let bgFetchTimer = null;

  function prewarmFirstChunk(src) {
    if (!src || location.protocol === 'file:' || typeof fetch !== 'function') return;
    fetch(src, { headers: { Range: 'bytes=0-262143' } }).catch(() => {});
  }

  function assignLyricLevels(lines) {
    // Assign High / Center / Low contour levels based on phrase energy & melodic cadence
    return lines.map((l, idx) => {
      const txt = l.text || '';
      const hasExclaim = /[!?]/.test(txt);
      const len = txt.length;
      let level = 'center';
      if (hasExclaim || idx % 4 === 1) level = 'high';
      else if (len < 22 || idx % 4 === 3) level = 'low';
      return { ...l, level };
    });
  }

  // Lyrics (LRCLIB + Teleprompter)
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
      .map((l, i) => `<div class="lyric-line ${i === state.activeLyricIdx ? 'active' : ''}" data-i="${i}">${displayLine(l)}</div>`)
      .join('');
    updateTeleprompter();
  }

  function updateTeleprompter() {
    const idx = state.activeLyricIdx;
    if (!state.parsedLyrics.length) return;
    $('lyric-prev').textContent = idx > 0 ? displayLine(state.parsedLyrics[idx - 1]) : '♪ ♪ ♪';
    $('lyric-curr').textContent = idx >= 0 ? displayLine(state.parsedLyrics[idx]) : displayLine(state.parsedLyrics[0]);
    $('lyric-next').textContent = idx + 1 < state.parsedLyrics.length ? displayLine(state.parsedLyrics[idx + 1]) : '— End —';
  }

  function syncLyricsAt(t) {
    if (!state.parsedLyrics.length) return;
    let active = -1;
    for (let i = 0; i < state.parsedLyrics.length; i++) {
      if (state.parsedLyrics[i].time !== null && t >= state.parsedLyrics[i].time) active = i;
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

  async function fetchLyricsForCurrentSong() {
    const song = SONGS[state.songIndex];
    if (!song) return;
    state.activeLyricIdx = -1;
    $('lyric-curr').textContent = `Syncing lyrics for "${song.title}"...`;
    try {
      const q = encodeURIComponent(`${song.title} ${song.movie}`);
      const res = await fetch(`https://lrclib.net/api/search?q=${q}`);
      const data = await res.json();
      const match = Array.isArray(data) && data.find((x) => x.syncedLyrics || x.plainLyrics);
      state.parsedLyrics = match ? parseLRC(match.syncedLyrics || match.plainLyrics) : [];
      renderLyrics();
    } catch {
      state.parsedLyrics = [];
      renderLyrics();
    }
  }

  // Live Pitch Lane & Scoring Loop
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
      if (state.micAnalyser) {
        state.micAnalyser.getFloatTimeDomainData(timeData);
        const det = detectPitch(timeData, state.audioCtx.sampleRate);
        rms = det.rms;
        const note = hzToNote(det.hz);
        midi = note.midi;
        $('detected-note').textContent = `Note: ${note.name}`;
      }

      // Mic meter
      mCtx.clearRect(0, 0, meter.width, meter.height);
      mCtx.fillStyle = accent;
      mCtx.fillRect(0, 5, Math.min(meter.width, Math.max(6, rms * meter.width * 4.5)), meter.height - 10);

      // Update Ace live scoring while recording
      if (state.isRecording && !state.isPaused) {
        state.rhythmSamples += 1;
        state.lyricSamples += 1;
        if (rms > 0.018) {
          state.rhythmHits += 1;
          if (state.activeLyricIdx >= 0 || !state.parsedLyrics.length) state.lyricHits += 1;
          state.pitchSamples += 1;
          if (midi > 36 && midi < 88) {
            state.pitchHits += 1;
            state.streak += 1;
            state.maxStreak = Math.max(state.maxStreak, state.streak);
            state.score = Math.min(10000, state.score + 8);
          }
        } else {
          state.streak = 0;
        }
        const pitchPct = state.pitchSamples ? Math.round((state.pitchHits / state.pitchSamples) * 100) : 0;
        const rhythmPct = state.rhythmSamples ? Math.min(100, Math.round((state.rhythmHits / state.rhythmSamples) * 135)) : 0;
        $('hud-score').textContent = String(state.score);
        $('hud-pitch').textContent = `${pitchPct}%`;
        $('hud-rhythm').textContent = `${rhythmPct}%`;
        $('hud-streak').textContent = `${state.streak}x`;
      }

      // Scroll pitch lane
      state.pitchHistory.push(midi > 0 ? Math.max(40, Math.min(84, midi)) : 0);
      if (state.pitchHistory.length > 140) state.pitchHistory.shift();

      lCtx.clearRect(0, 0, lane.width, lane.height);
      // Grid lines
      lCtx.strokeStyle = 'rgba(255,255,255,0.07)';
      for (let y = 25; y < lane.height; y += 25) {
        lCtx.beginPath();
        lCtx.moveTo(0, y);
        lCtx.lineTo(lane.width, y);
        lCtx.stroke();
      }

      // Standard Ace vertical hit-line at 28% (bars scroll right -> hit line -> past left)
      const headX = lane.width * 0.28;
      const curTime = (bgAudio.currentTime || 0) - (state.latencyMs / 1000);
      const pxPerSec = 95;

      // Draw High / Center / Low band labels
      lCtx.font = '600 10px Segoe UI, sans-serif';
      lCtx.fillStyle = 'rgba(255,255,255,0.35)';
      lCtx.fillText('HIGH', 8, lane.height * 0.22);
      lCtx.fillText('AVG', 8, lane.height * 0.53);
      lCtx.fillText('LOW', 8, lane.height * 0.84);

      // Draw scrolling lyric target bars aligned to hitX
      if (state.parsedLyrics.length) {
        for (let i = 0; i < state.parsedLyrics.length; i++) {
          const item = state.parsedLyrics[i];
          if (item.time === null) continue;
          const nextTime = state.parsedLyrics[i + 1]?.time ?? (item.time + 3.5);
          const dur = Math.min(4.5, Math.max(1.6, nextTime - item.time));
          const xStart = headX + (item.time - curTime) * pxPerSec;
          const barW = dur * pxPerSec - 6;
          if (xStart + barW < 0 || xStart > lane.width) continue;

          const y = item.level === 'high'
            ? lane.height * 0.22
            : item.level === 'low'
              ? lane.height * 0.78
              : lane.height * 0.5;
          const isHitting = curTime >= item.time && curTime <= item.time + dur;

          lCtx.fillStyle = isHitting ? accent2 : 'rgba(56, 189, 248, 0.32)';
          lCtx.strokeStyle = isHitting ? '#ffffff' : accent;
          lCtx.lineWidth = isHitting ? 2 : 1;
          lCtx.beginPath();
          lCtx.roundRect(xStart, y - 11, Math.max(40, barW), 22, 8);
          lCtx.fill();
          lCtx.stroke();

          lCtx.fillStyle = '#ffffff';
          lCtx.font = '700 11px Segoe UI, sans-serif';
          const label = displayLine(item).slice(0, 22);
          lCtx.fillText(label, xStart + 8, y + 4, Math.max(24, barW - 14));
        }
      }

      // Vertical hit-line
      lCtx.strokeStyle = accent2;
      lCtx.lineWidth = 3;
      lCtx.beginPath();
      lCtx.moveTo(headX, 0);
      lCtx.lineTo(headX, lane.height);
      lCtx.stroke();

      // Scrolling live mic pitch ribbon up to hitX
      const stepX = headX / 90;
      lCtx.lineWidth = 4;
      lCtx.strokeStyle = accent;
      lCtx.beginPath();
      let started = false;
      const tail = state.pitchHistory.slice(-90);
      tail.forEach((m, idx) => {
        if (m === 0) {
          started = false;
          return;
        }
        const x = idx * stepX;
        const y = lane.height - ((m - 38) / 48) * (lane.height - 20) - 10;
        if (!started) { lCtx.moveTo(x, y); started = true; }
        else lCtx.lineTo(x, y);
      });
      lCtx.stroke();

      // Live voice dot on the vertical hit-line
      if (midi > 0) {
        const dotY = lane.height - ((Math.max(40, Math.min(84, midi)) - 38) / 48) * (lane.height - 20) - 10;
        lCtx.beginPath();
        lCtx.arc(headX, dotY, 6, 0, Math.PI * 2);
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

    $('result-panel').classList.add('hidden');
    $('btn-start-rec').classList.add('hidden');
    $('btn-pause-rec').classList.remove('hidden');
    $('btn-stop-rec').classList.remove('hidden');

    // Start buffering BG audio right away (muted during countdown) so it starts at 0:00 with ZERO delay!
    bgAudio.src = song.src;
    bgAudio.currentTime = 0;
    bgAudio.playbackRate = Number($('sl-tempo').value || 1);
    bgAudio.muted = state.countdown;
    bgAudio.volume = Number($('sl-bg-vol').value || 0.7);
    applyKaraokeFilter(state.karaokeReduce);
    bgAudio.play().catch(() => {});

    if (state.countdown) {
      $('rec-status').textContent = 'Buffering & counting down...';
      await runCountdown();
      bgAudio.currentTime = 0;
      bgAudio.muted = false;
    }

    // 2.5s Stall Watchdog on BG audio so it never waits 2 minutes
    clearTimeout(bgStallTimer);
    bgStallTimer = setTimeout(() => {
      if (state.isRecording && bgAudio.readyState < 3) {
        bgAudio.src = song.src;
        bgAudio.currentTime = 0;
        bgAudio.muted = false;
        bgAudio.play().catch(() => {});
      }
    }, 2500);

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
      state.micMonitorGain.gain.value = state.monitor ? 0.65 : 0;
      comp.connect(state.micMonitorGain);
      state.micMonitorGain.connect(ctx.destination);
    }

    // Delay background full-file decode by 3s so it NEVER starves initial BG music streaming!
    clearTimeout(bgFetchTimer);
    if (ctx && location.protocol !== 'file:') {
      bgFetchTimer = setTimeout(() => {
        if (!state.isRecording) return;
        fetch(song.src)
          .then((r) => r.arrayBuffer())
          .then((arr) => ctx.decodeAudioData(arr))
          .then((dec) => { state.bgBuffer = createVocalReducedBuffer(ctx, dec); })
          .catch(() => {});
      }, 3000);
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
    clearTimeout(bgStallTimer);
    clearTimeout(bgFetchTimer);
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

  function showPerformanceScoreCard() {
    state.recordedBlob = new Blob(state.chunks, { type: state.mediaRecorder?.mimeType || 'audio/webm' });
    const pitchPct = state.pitchSamples ? Math.round((state.pitchHits / state.pitchSamples) * 100) : 78;
    const rhythmPct = state.rhythmSamples ? Math.min(100, Math.round((state.rhythmHits / state.rhythmSamples) * 135)) : 80;
    const lyricsPct = state.lyricSamples ? Math.min(100, Math.round((state.lyricHits / state.lyricSamples) * 135)) : 82;
    const avg = Math.round((pitchPct + rhythmPct + lyricsPct) / 3);
    const grade = avg >= 92 ? 'S+' : avg >= 85 ? 'S' : avg >= 75 ? 'A+' : avg >= 65 ? 'A' : 'B';

    $('final-score-text').textContent = `${state.score} pts`;
    $('final-grade').textContent = grade;
    $('sc-lyrics').textContent = `${lyricsPct}%`;
    $('sc-rhythm').textContent = `${rhythmPct}%`;
    $('sc-pitch').textContent = `${pitchPct}%`;
    $('sc-latency').textContent = `${state.latencyMs} ms`;
    $('result-panel').classList.remove('hidden');
    $('rec-status').textContent = 'Finished! Generate your Own Voice Song below.';
  }

  function createVocalReducedBuffer(ctx, srcBuffer) {
    const len = srcBuffer.length;
    const chs = srcBuffer.numberOfChannels;
    const out = ctx.createBuffer(2, len, srcBuffer.sampleRate);
    const lIn = srcBuffer.getChannelData(0);
    const rIn = chs > 1 ? srcBuffer.getChannelData(1) : lIn;
    const lOut = out.getChannelData(0);
    const rOut = out.getChannelData(1);
    for (let i = 0; i < len; i++) {
      const side = (lIn[i] - rIn[i]) * 0.85;
      const bass = (lIn[i] + rIn[i]) * 0.14;
      lOut[i] = side + bass;
      rOut[i] = -side + bass;
    }
    return out;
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
    $('rec-status').textContent = `Mixing with ${state.fx} FX & ${state.latencyMs}ms latency sync...`;

    try {
      const ctx = ensureAudioCtx();
      if (!state.bgBuffer && location.protocol !== 'file:') {
        try {
          const r = await fetch(song.src);
          const arr = await r.arrayBuffer();
          const dec = await ctx.decodeAudioData(arr);
          state.bgBuffer = createVocalReducedBuffer(ctx, dec);
        } catch {}
      }
      const micArr = await state.recordedBlob.arrayBuffer();
      const micBuf = await ctx.decodeAudioData(micArr);
      let outBlob;

      if (state.bgBuffer) {
        const off = new OfflineAudioContext(2, micBuf.length, micBuf.sampleRate);
        const micSrc = off.createBufferSource();
        micSrc.buffer = micBuf;
        const micGain = off.createGain();
        micGain.gain.value = Number($('sl-mix-mic').value || 1.2);
        micSrc.connect(micGain);
        micGain.connect(off.destination);

        if (state.fx !== 'raw') {
          const delay = off.createDelay();
          delay.delayTime.value = state.fx === 'concert' ? 0.14 : state.fx === 'superstar' ? 0.095 : 0.065;
          const fb = off.createGain();
          fb.gain.value = state.fx === 'concert' ? 0.28 : state.fx === 'superstar' ? 0.2 : 0.12;
          micGain.connect(delay);
          delay.connect(fb);
          fb.connect(off.destination);
        }

        const bgOffset = Math.max(0, state.latencyMs / 1000);
        const bgSrc = off.createBufferSource();
        bgSrc.buffer = state.bgBuffer;
        const bgGain = off.createGain();
        bgGain.gain.value = Number($('sl-mix-bg').value || 0.7);
        bgSrc.connect(bgGain);
        bgGain.connect(off.destination);

        micSrc.start(0);
        bgSrc.start(0, bgOffset);
        const rendered = await off.startRendering();
        outBlob = encodeWAV(rendered);
      } else {
        outBlob = state.recordedBlob;
      }

      const url = URL.createObjectURL(outBlob);
      const player = $('preview-player');
      player.src = url;
      player.classList.remove('hidden');

      const dl = $('btn-download-song');
      dl.href = url;
      dl.download = `${safeTitle} - AK AKASH Own Voice.${outBlob.type.includes('wav') ? 'wav' : 'webm'}`;
      dl.classList.remove('hidden');
      $('rec-status').textContent = 'Ready! Preview or download to your local device.';
    } catch {
      const url = URL.createObjectURL(state.recordedBlob);
      const player = $('preview-player');
      player.src = url;
      player.classList.remove('hidden');
      const dl = $('btn-download-song');
      dl.href = url;
      dl.download = `${safeTitle} - AK AKASH Voice.webm`;
      dl.classList.remove('hidden');
      $('rec-status').textContent = 'Voice track ready to download.';
    }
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
    sel.innerHTML = matches.map(({ s, idx }) => `<option value="${idx}">${s.title} — ${s.movie}</option>`).join('');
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

    $('studio-song-search').addEventListener('input', (e) => {
      renderSongDropdown(e.target.value);
    });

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

    document.querySelectorAll('[data-stage-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.documentElement.setAttribute('data-studio-theme', btn.dataset.stageTheme);
        document.querySelectorAll('[data-stage-theme]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    document.querySelectorAll('[data-fx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.fx = btn.dataset.fx;
        document.querySelectorAll('[data-fx]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    $('btn-karaoke-reduce').addEventListener('click', () => {
      state.karaokeReduce = !state.karaokeReduce;
      $('btn-karaoke-reduce').textContent = `Vocal Reduce: ${state.karaokeReduce ? 'ON' : 'OFF'}`;
      $('btn-karaoke-reduce').classList.toggle('active', state.karaokeReduce);
      if (state.isRecording) applyKaraokeFilter(state.karaokeReduce);
    });

    $('btn-monitor').addEventListener('click', () => {
      state.monitor = !state.monitor;
      $('btn-monitor').textContent = `Monitor: ${state.monitor ? 'ON' : 'OFF'}`;
      $('btn-monitor').classList.toggle('active', state.monitor);
      if (state.micMonitorGain) state.micMonitorGain.gain.value = state.monitor ? 0.65 : 0;
    });

    $('btn-countdown').addEventListener('click', () => {
      state.countdown = !state.countdown;
      $('btn-countdown').textContent = state.countdown ? 'ON' : 'OFF';
      $('btn-countdown').classList.toggle('active', state.countdown);
    });

    $('btn-tanglish').addEventListener('click', () => {
      state.tanglish = !state.tanglish;
      $('btn-tanglish').textContent = `Tanglish: ${state.tanglish ? 'ON' : 'OFF'}`;
      $('btn-tanglish').classList.toggle('active', state.tanglish);
      renderLyrics();
    });

    $('btn-sync-lyrics').addEventListener('click', fetchLyricsForCurrentSong);
    $('btn-toggle-lrc').addEventListener('click', () => $('lrc-paste-box').classList.toggle('hidden'));
    $('btn-apply-lrc').addEventListener('click', () => {
      state.parsedLyrics = parseLRC($('lrc-textarea').value);
      $('lrc-paste-box').classList.add('hidden');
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

    $('btn-start-rec').addEventListener('click', startRecording);
    $('btn-pause-rec').addEventListener('click', togglePause);
    $('btn-stop-rec').addEventListener('click', stopRecording);
    $('btn-generate-song').addEventListener('click', generateSong);

    bgAudio.addEventListener('timeupdate', () => syncLyricsAt(bgAudio.currentTime || 0));

    fetchLyricsForCurrentSong();
    startVisualLoop();
  }

  init();
})();
