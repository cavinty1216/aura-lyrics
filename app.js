/* ==========================================================================
   Aura Lyrics — app logic
   - Lumn-style rim light (breathing + audio/mic/BPM beat reaction)
   - Clock (12/24h, toggle)
   - Verci-style lyrics: Kinetic Type + Constellation (canvas)
   - LRCLIB free synced-lyrics search + manual .lrc / text paste
   - Local audio file + AnalyserNode beat reaction + timeline seek
   - Mic beat reaction, manual BPM pulse + TAP tempo
   - Lyric sync offset (±0.5s)
   - Immersive idle-hide UI, Wake Lock, Fullscreen, Liquid Glass surfaces
   ========================================================================== */
(function () {
  'use strict';

  /* ---------------------------------------------------------------- utils */
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const pad2 = (n) => String(n).padStart(2, '0');
  const fmt = (s) => {
    if (!isFinite(s) || s < 0) s = 0;
    const m = Math.floor(s / 60);
    const r = Math.floor(s % 60);
    return m + ':' + pad2(r);
  };
  const hexToRgb = (hex) => {
    const n = parseInt(hex.replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------------------------------------------------------- DOM handles */
  const root = document.documentElement;
  const body = document.body;
  const canvas = $('#constellation');
  const cctx = canvas.getContext('2d');
  const lyricsEl = $('#lyrics');
  const lyricCur = $('#lyricCur');
  const lyricNext = $('#lyricNext');
  const lyricEmpty = $('#lyricEmpty');
  const clockEl = $('#clock');
  const clockDate = $('#clockDate');
  const clockTime = $('#clockTime');
  const dock = $('#dock');
  const btnPlay = $('#btnPlay');
  const icPlay = $('#icPlay');
  const icPause = $('#icPause');
  const styleSeg = $('#styleSeg');
  const btnLyrics = $('#btnLyrics');
  const btnDrawer = $('#btnDrawer');
  const drawer = $('#drawer');
  const drawerClose = $('#drawerClose');
  const chipsEl = $('#chips');
  const chipName = $('#chipName');
  const sIntensity = $('#sIntensity');
  const oIntensity = $('#oIntensity');
  const sThickness = $('#sThickness');
  const oThickness = $('#oThickness');
  const tBreath = $('#tBreath');
  const tClock = $('#tClock');
  const tClock24 = $('#tClock24');
  const tBpm = $('#tBpm');
  const sBpm = $('#sBpm');
  const oBpm = $('#oBpm');
  const btnTap = $('#btnTap');
  const beatDots = Array.from($('#beatDots').children);
  const btnMic = $('#btnMic');
  const micLabel = $('#micLabel');
  const micWarn = $('#micWarn');
  const offMinus = $('#offMinus');
  const offPlus = $('#offPlus');
  const offReset = $('#offReset');
  const offVal = $('#offVal');
  const btnWake = $('#btnWake');
  const wakeLabel = $('#wakeLabel');
  const btnFull = $('#btnFull');
  const btnDemo = $('#btnDemo');
  const seek = $('#seek');
  const tcur = $('#tcur');
  const tdur = $('#tdur');
  const modal = $('#modal');
  const modalClose = $('#modalClose');
  const qTrack = $('#qTrack');
  const qArtist = $('#qArtist');
  const btnSearch = $('#btnSearch');
  const searchStatus = $('#searchStatus');
  const resultsEl = $('#results');
  const lrcText = $('#lrcText');
  const lrcFile = $('#lrcFile');
  const btnApplyPaste = $('#btnApplyPaste');
  const audioFile = $('#audioFile');
  const audioNameEl = $('#audioName');
  const toastEl = $('#toast');
  const hintEl = $('#hint');

  /* -------------------------------------------------------------- presets */
  const PRESETS = [
    { id: 'rose',    name: 'Neon Rose',    a: '#ff3ea5', b: '#a855f7', c: '#ff86d9' },
    { id: 'cyan',    name: 'Cyber Cyan',   a: '#22e3ff', b: '#4f7dff', c: '#8ef7ff' },
    { id: 'sunset',  name: 'Warm Sunset',  a: '#ff9a3d', b: '#ff4d6d', c: '#ffd27a' },
    { id: 'emerald', name: 'Emerald Mist', a: '#2bffb8', b: '#1fc7a5', c: '#b6ffe4' },
    { id: 'mono',    name: 'Pure Mono',    a: '#ffffff', b: '#b9c2da', c: '#f2f4fa' }
  ];
  const DEFAULTS = {
    preset: 'rose', intensity: 80, thickness: 46, breathing: true,
    clockOn: true, clock24: false,
    style: 'typo', bpmOn: false, bpm: 96, offset: 0
  };
  const STORE_KEY = 'aura.settings.v2';

  function loadSettings() {
    let s = Object.assign({}, DEFAULTS);
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        Object.keys(DEFAULTS).forEach((k) => { if (p[k] !== undefined && typeof p[k] === typeof DEFAULTS[k]) s[k] = p[k]; });
      }
    } catch (e) { /* private mode etc. */ }
    s.intensity = clamp(Math.round(+s.intensity || 0), 0, 100);
    s.thickness = clamp(Math.round(+s.thickness || 0), 0, 100);
    s.bpm = clamp(Math.round(+s.bpm || 96), 60, 180);
    s.offset = clamp(Math.round((+s.offset || 0) * 2) / 2, -10, 10);
    if (!PRESETS.some((p) => p.id === s.preset)) s.preset = 'rose';
    if (s.style !== 'typo' && s.style !== 'constellation') s.style = 'typo';
    return s;
  }
  let S = loadSettings();
  function saveSettings() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------- toast */
  let toastTimer = 0;
  function toast(msg, ms) {
    if (!msg) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms || 2800);
  }

  /* ======================================================================
     RIM LIGHT + SETTINGS APPLICATION
     ====================================================================== */
  let curPreset = PRESETS[0];
  function applyPreset() {
    curPreset = PRESETS.find((p) => p.id === S.preset) || PRESETS[0];
    const A = hexToRgb(curPreset.a), B = hexToRgb(curPreset.b), C = hexToRgb(curPreset.c);
    root.style.setProperty('--r1', A.join(', '));
    root.style.setProperty('--r2', B.join(', '));
    root.style.setProperty('--r3', C.join(', '));
    chipName.textContent = curPreset.name;
    $$('.chip').forEach((el) => {
      const on = el.dataset.id === curPreset.id;
      el.classList.toggle('selected', on);
      el.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }
  function applyThickness() {
    root.style.setProperty('--th', (6 + S.thickness * 0.5).toFixed(1) + 'px');
    root.style.setProperty('--ringw', (1 + S.thickness * 0.035).toFixed(2) + 'px');
  }
  function applyClockVisibility() { clockEl.classList.toggle('off', !S.clockOn); }

  function buildChips() {
    chipsEl.innerHTML = '';
    PRESETS.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.dataset.id = p.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-label', p.name);
      btn.title = p.name;
      const orb = document.createElement('span');
      orb.className = 'orb';
      orb.style.background = 'conic-gradient(from 210deg, ' + p.a + ', ' + p.b + ' 55%, ' + p.c + ' 85%, ' + p.a + ')';
      btn.appendChild(orb);
      btn.addEventListener('click', () => {
        S.preset = p.id; saveSettings(); applyPreset();
      });
      chipsEl.appendChild(btn);
    });
  }

  /* ======================================================================
     LYRICS DATA + PARSER
     ====================================================================== */
  const DEMO_SYNCED = [
    '[00:00.00] Midnight city, violet glow',
    '[00:03.60] 네 이름이 별처럼 번져',
    '[00:07.20] We are only borrowed light',
    '[00:10.80] 이 밤 끝에 우리 둘이',
    '[00:14.40] Hold the breath of neon air',
    '[00:18.00] 천천히 세상이 멀어져',
    '[00:21.60] If the morning takes it all',
    '[00:25.20] 다시 별이 쏟아지는 밤'
  ].join('\n');
  const DEMO_LOOP = 28.8;

  function parseLRC(input) {
    const rows = String(input || '').replace(/\r/g, '').split('\n');
    const timeRe = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
    const stamped = [];
    const plainRows = [];
    let sawTime = false;

    for (const row of rows) {
      const trimmed = row.trim();
      if (!trimmed) continue;
      if (/^\[(ar|ti|al|by|length|offset|re|ve|au|tool|lang|#)[^\]]*\]$/i.test(trimmed)) continue;

      timeRe.lastIndex = 0;
      const stamps = [];
      let m;
      while ((m = timeRe.exec(row))) {
        let frac = 0;
        if (m[3]) {
          const f = m[3];
          frac = f.length === 3 ? parseInt(f, 10) / 1000
               : f.length === 2 ? parseInt(f, 10) / 100
               : parseInt(f, 10) / 10;
        }
        stamps.push(parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + frac);
      }
      const text = row
        .replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '')
        .replace(timeRe, '')
        .trim();
      if (!text) continue;

      if (stamps.length) {
        sawTime = true;
        for (const t of stamps) stamped.push({ t: t, text: text, plain: false });
      } else {
        plainRows.push(text);
      }
    }

    let out = [];
    if (sawTime) {
      stamped.sort((a, b) => a.t - b.t);
      // drop exact duplicates
      for (const e of stamped) {
        const prev = out[out.length - 1];
        if (prev && Math.abs(prev.t - e.t) < 0.01 && prev.text === e.text) continue;
        out.push(e);
      }
    } else {
      // no timestamps → distribute evenly (length aware)
      let cur = 0.8;
      for (const text of plainRows) {
        const dur = clamp(1.7 + text.length * 0.075, 2.2, 5.5);
        out.push({ t: cur, text: text, plain: true, dur: dur });
        cur += dur;
      }
    }
    out.forEach((e) => { e.words = e.text.split(/\s+/).filter(Boolean); });
    return out;
  }

  /* ======================================================================
     PLAYBACK STATE
     ====================================================================== */
  const P = {
    hasAudio: false,
    audioName: '',
    audioUrl: null,
    micOn: false,
    demoTime: 0,
    demoBase: 0,
    demoAnchorPerf: 0,
    demoRunning: true,
    lyrics: [],
    lyricsSource: 'demo',   // demo | lrc | none
    loopLen: DEMO_LOOP,
    activeIdx: -2
  };

  /* demo clock is anchored to performance.now() so it stays accurate even
     when the frame rate drops */
  function demoSetTime(t, perfMs) {
    P.demoBase = t;
    P.demoAnchorPerf = perfMs === undefined ? performance.now() : perfMs;
    P.demoTime = t;
  }

  const audio = new Audio();
  audio.preload = 'auto';

  let actx = null;
  let mediaSrc = null;
  let audioAnalyser = null;
  let micStream = null;
  let micSrc = null;
  let micAnalyser = null;
  const bufA = new Uint8Array(256);
  let energy = 0;
  let bpmEnv = 0;
  let lastBeatIdx = -1;
  let lastBeatQ = -1;
  let lastLvStr = '';

  function ensureAudioCtx() {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { actx = new AC(); } catch (e) { return null; }
    }
    if (actx.state === 'suspended') { actx.resume().catch(() => {}); }
    return actx;
  }
  function ensureAudioGraph() {
    const ctx = ensureAudioCtx();
    if (!ctx) return null;
    if (!mediaSrc) {
      try {
        mediaSrc = ctx.createMediaElementSource(audio);
        audioAnalyser = ctx.createAnalyser();
        audioAnalyser.fftSize = 512;
        audioAnalyser.smoothingTimeConstant = 0.78;
        mediaSrc.connect(audioAnalyser);
        audioAnalyser.connect(ctx.destination);
      } catch (e) {
        mediaSrc = null; audioAnalyser = null;
      }
    }
    return audioAnalyser;
  }

  function duration() {
    if (P.hasAudio) return isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    return P.loopLen;
  }
  function computeLoopLen() {
    if (P.hasAudio) return 0;
    if (P.lyricsSource === 'demo' || !P.lyrics.length) return DEMO_LOOP;
    const L = P.lyrics;
    const last = L[L.length - 1];
    if (last.plain) return last.t + (last.dur || 4) + 2.4;
    return Math.max(last.t + 5.5, 12);
  }
  function baseTime() {
    return P.hasAudio ? (audio.currentTime || 0) : P.demoTime;
  }
  function lyricTimeNow() {
    let t = baseTime() + S.offset;
    if (!P.hasAudio) {
      const L = P.loopLen || 1;
      t = ((t % L) + L) % L;
    }
    return Math.max(0, t);
  }
  function isPlaying() {
    return P.hasAudio ? (!audio.paused && !audio.ended) : P.demoRunning;
  }

  function findActive(t) {
    const L = P.lyrics;
    if (!L.length) return -1;
    let lo = 0, hi = L.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (L[mid].t <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans; // -1 before first line
  }

  /* ======================================================================
     LYRICS RENDERING — TYPO
     ====================================================================== */
  function setLyrics(entries, source) {
    P.lyrics = entries || [];
    P.lyricsSource = source;
    P.loopLen = computeLoopLen();
    if (!P.hasAudio && P.demoTime >= P.loopLen) demoSetTime(P.demoTime % (P.loopLen || 1));
    P.activeIdx = -2;
    layoutCache.clear();
    lyricsEl.classList.toggle('empty', P.lyrics.length === 0);
    lyricEmpty.hidden = P.lyrics.length !== 0;
    renderTypoForce();
    updateTransportUI();
  }

  function renderTypoForce() {
    // force the typo layer to re-render current line (used on setLyrics)
    const t = lyricTimeNow();
    const idx = findActive(t);
    P.activeIdx = idx;
    renderTypo(idx);
  }

  function renderTypo(idx) {
    const L = P.lyrics;
    if (!L.length) {
      lyricCur.innerHTML = '';
      lyricNext.textContent = '';
      return;
    }
    const cur = idx >= 0 ? L[idx] : null;
    const next = L[idx + 1] || null;
    lyricCur.innerHTML = '';
    if (cur) {
      cur.words.forEach((w, i) => {
        const span = document.createElement('span');
        span.className = 'w';
        span.style.setProperty('--i', String(i));
        span.textContent = w;
        lyricCur.appendChild(span);
      });
    }
    lyricNext.textContent = next ? next.text : '';
  }

  /* ======================================================================
     LYRICS RENDERING — CONSTELLATION (canvas)
     ====================================================================== */
  let CW = 0, CH = 0, CDPR = 1;
  let starField = [];
  const layoutCache = new Map();
  const CANVAS_FONT = "Inter, -apple-system, BlinkMacSystemFont, 'Noto Sans CJK KR', 'Noto Sans KR', 'Apple SD Gothic Neo', sans-serif";

  function resizeCanvas() {
    CDPR = Math.min(window.devicePixelRatio || 1, 2);
    CW = Math.max(1, window.innerWidth);
    CH = Math.max(1, window.innerHeight);
    canvas.width = Math.round(CW * CDPR);
    canvas.height = Math.round(CH * CDPR);
    canvas.style.width = CW + 'px';
    canvas.style.height = CH + 'px';
    cctx.setTransform(CDPR, 0, 0, CDPR, 0, 0);
    buildStars();
    layoutCache.clear();
  }

  function buildStars() {
    starField = [];
    const count = Math.round(clamp((CW * CH) / 9000, 46, 170));
    const rnd = mulberry32(0x51f15e);
    for (let i = 0; i < count; i++) {
      starField.push({
        x: rnd() * CW,
        y: rnd() * CH,
        r: 0.45 + rnd() * 1.25,
        a: 0.12 + rnd() * 0.5,
        sp: 0.35 + rnd() * 1.5,
        ph: rnd() * Math.PI * 2
      });
    }
  }

  function getLayout(idx) {
    const line = P.lyrics[idx];
    if (!line) return null;
    const key = idx + '|' + CW + 'x' + CH;
    let lay = layoutCache.get(key);
    if (lay) return lay;

    const rnd = mulberry32((0x9e3779b1 ^ (idx * 7919 + 131)) >>> 0);
    const words = line.words;
    const n = words.length;
    const cx = CW / 2;
    const cy = CH * 0.50;
    const fs = clamp(Math.min(CW * 0.031, CH * 0.045), 17, 40);
    const RX = Math.min(CW * 0.27, 370);
    const RY = Math.min(CH * 0.155, 140);

    const pts = [];
    const minDist = Math.max(86, fs * 3.4);
    let guard = 0;
    while (pts.length < n && guard < 500) {
      guard++;
      const ang = rnd() * Math.PI * 2;
      const rr = Math.sqrt(0.06 + rnd() * 0.94);
      const x = cx + Math.cos(ang) * RX * rr;
      const y = cy + Math.sin(ang) * RY * rr;
      let ok = true;
      if (n <= 5) {
        for (const p of pts) { if (Math.hypot(p.x - x, p.y - y) < minDist) { ok = false; break; } }
      }
      if (ok) pts.push({ x: x, y: y });
    }
    while (pts.length < n) {
      pts.push({
        x: cx + (rnd() - 0.5) * RX * 1.4,
        y: cy + (rnd() - 0.5) * RY * 1.4
      });
    }
    pts.sort((a, b) => a.x - b.x);

    const nodes = pts.map((p, i) => {
      const above = (i % 2 === 0);
      let ly = p.y + (above ? -fs * 1.02 : fs * 1.32);
      ly = clamp(ly, fs * 1.4, CH - fs * 1.8);
      const sats = [];
      const sc = 2 + Math.floor(rnd() * 2);
      for (let s = 0; s < sc; s++) {
        const a = rnd() * Math.PI * 2;
        const d = (0.55 + rnd() * 1.05) * fs * 1.65;
        sats.push({
          x: p.x + Math.cos(a) * d,
          y: p.y + Math.sin(a) * d,
          d: 3.5 + rnd() * 5.5,
          ph: rnd() * 6.2832,
          tw: 0.6 + rnd() * 1.5
        });
      }
      return { word: words[i], x: p.x, y: p.y, ly: ly, sats: sats };
    });

    lay = { nodes: nodes, fs: fs };
    layoutCache.set(key, lay);
    return lay;
  }

  function drawSparkle(x, y, r) {
    cctx.beginPath();
    cctx.moveTo(x, y - r);
    cctx.quadraticCurveTo(x, y, x + r, y);
    cctx.quadraticCurveTo(x, y, x, y + r);
    cctx.quadraticCurveTo(x, y, x - r, y);
    cctx.quadraticCurveTo(x, y, x, y - r);
    cctx.fill();
  }

  function drawConstellation(t, tReal) {
    cctx.clearRect(0, 0, CW, CH);
    const [A, B, C] = [curPreset.a, curPreset.b, curPreset.c].map(hexToRgb);
    const RGB_A = A.join(','), RGB_B = B.join(','), RGB_C = C.join(',');

    /* scattered dust stars */
    const boost = 0.52 + 0.55 * energy + 0.18 * bpmEnv;
    cctx.fillStyle = 'rgb(214, 222, 255)';
    for (const s of starField) {
      const tw = 0.55 + 0.45 * Math.sin(tReal * s.sp + s.ph);
      cctx.globalAlpha = clamp(s.a * tw * boost, 0, 1);
      cctx.beginPath();
      cctx.arc(s.x, s.y, s.r, 0, 6.2832);
      cctx.fill();
    }
    cctx.globalAlpha = 1;

    if (!P.lyrics.length) return;
    const idx = findActive(t);
    if (idx < 0) return;

    const line = P.lyrics[idx];
    const hasNext = idx + 1 < P.lyrics.length;
    const lineEnd = hasNext ? P.lyrics[idx + 1].t : (P.hasAudio ? line.t + 12 : P.loopLen);
    const dur = Math.max(0.6, lineEnd - line.t);
    const localT = t - line.t;
    const fadeIn = clamp(localT / 0.5, 0, 1);
    const fadeOut = (hasNext || !P.hasAudio) ? clamp((lineEnd - t) / 0.38, 0, 1) : 1;
    const lineA = Math.min(fadeIn, fadeOut);

    const lay = getLayout(idx);
    if (!lay) return;
    const nodes = lay.nodes;
    const n = nodes.length;
    const fs = lay.fs;

    /* per-word brightness: each word lights as the line progresses */
    const brs = nodes.map((_, i) => {
      const litAt = (n <= 1 ? 0 : (i / n) * dur * 0.82);
      return smoothstep(litAt, litAt + 0.5, localT);
    });

    /* satellite lines + satellite stars */
    for (let i = 0; i < n; i++) {
      const nd = nodes[i];
      const b = brs[i];
      for (const s of nd.sats) {
        const tw = 0.5 + 0.5 * Math.sin(tReal * 1.7 * s.tw + s.ph + i);
        cctx.globalAlpha = lineA * (0.10 + 0.22 * tw + 0.25 * b);
        cctx.strokeStyle = 'rgba(198, 208, 255, 1)';
        cctx.lineWidth = 0.6;
        cctx.beginPath();
        cctx.moveTo(nd.x, nd.y);
        cctx.lineTo(s.x, s.y);
        cctx.stroke();

        cctx.globalAlpha = lineA * (0.18 + 0.42 * tw + 0.3 * b);
        cctx.fillStyle = 'rgb(228, 234, 255)';
        cctx.shadowColor = 'rgba(' + RGB_A + ', ' + (0.55 * b).toFixed(3) + ')';
        cctx.shadowBlur = 8 * b;
        drawSparkle(s.x, s.y, s.d * 0.5);
        cctx.shadowBlur = 0;
      }
    }
    cctx.globalAlpha = 1;

    /* chain lines between word nodes */
    for (let i = 0; i < n - 1; i++) {
      const a = nodes[i], b2 = nodes[i + 1];
      const lit = Math.min(brs[i], brs[i + 1]);
      cctx.globalAlpha = lineA;
      cctx.strokeStyle = 'rgba(206, 214, 255, ' + (0.13 + 0.36 * lit).toFixed(3) + ')';
      cctx.lineWidth = 0.8 + 0.7 * lit;
      cctx.shadowColor = 'rgba(' + RGB_A + ', ' + (0.9 * lit).toFixed(3) + ')';
      cctx.shadowBlur = 12 * lit;
      cctx.beginPath();
      cctx.moveTo(a.x, a.y);
      cctx.lineTo(b2.x, b2.y);
      cctx.stroke();
      cctx.shadowBlur = 0;

      /* tiny bridge star at the midpoint */
      const mx = (a.x + b2.x) / 2, my = (a.y + b2.y) / 2;
      cctx.globalAlpha = lineA * (0.35 + 0.5 * lit);
      cctx.fillStyle = 'rgb(226, 232, 255)';
      drawSparkle(mx, my, 2.6 + 1.8 * lit);
    }
    cctx.globalAlpha = 1;

    /* word star nodes */
    for (let i = 0; i < n; i++) {
      const nd = nodes[i];
      const b = brs[i];
      cctx.globalAlpha = lineA * (0.55 + 0.45 * b);
      cctx.fillStyle = 'rgb(' + RGB_C + ')';
      cctx.shadowColor = 'rgba(' + RGB_A + ', ' + (0.95 * b + 0.25).toFixed(3) + ')';
      cctx.shadowBlur = 10 + 26 * b;
      drawSparkle(nd.x, nd.y, 3.2 + 4.4 * b);
      cctx.shadowBlur = 0;
      cctx.fillStyle = 'rgba(255,255,255,' + (0.75 + 0.25 * b).toFixed(3) + ')';
      cctx.beginPath();
      cctx.arc(nd.x, nd.y, 1.4 + 1.2 * b, 0, 6.2832);
      cctx.fill();
    }
    cctx.globalAlpha = 1;

    /* word labels */
    cctx.font = '600 ' + fs + 'px ' + CANVAS_FONT;
    cctx.textAlign = 'center';
    cctx.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const nd = nodes[i];
      const b = brs[i];
      cctx.save();
      cctx.globalAlpha = lineA;
      cctx.fillStyle = 'rgba(255, 255, 255, ' + (0.36 + 0.64 * b).toFixed(3) + ')';
      cctx.shadowColor = 'rgba(' + RGB_A + ', ' + (0.35 + 0.6 * b).toFixed(3) + ')';
      cctx.shadowBlur = 5 + 18 * b;
      cctx.fillText(nd.word, nd.x, nd.ly);
      if (b > 0.25) {
        cctx.globalAlpha = lineA * 0.7 * b;
        cctx.shadowColor = 'rgba(' + RGB_B + ', 0.95)';
        cctx.shadowBlur = 34 * b;
        cctx.fillText(nd.word, nd.x, nd.ly);
      }
      cctx.restore();
    }
    cctx.globalAlpha = 1;
  }

  /* ======================================================================
     CLOCK
     ====================================================================== */
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let lastDateStr = '', lastTimeStr = '';
  function updateClock() {
    const d = new Date();
    const ds = WD[d.getDay()] + ' ' + MO[d.getMonth()] + ' ' + d.getDate();
    const h = d.getHours(), mi = d.getMinutes();
    let ts;
    if (S.clock24) ts = pad2(h) + ':' + pad2(mi);
    else ts = ((h % 12) || 12) + ':' + pad2(mi);
    if (ds !== lastDateStr) { lastDateStr = ds; clockDate.textContent = ds; }
    if (ts !== lastTimeStr) { lastTimeStr = ts; clockTime.textContent = ts; }
  }

  /* ======================================================================
     TRANSPORT
     ====================================================================== */
  let lastSeekFill = -1, lastTCur = '', lastTDur = '';
  function updateTransportUI() {
    const playing = isPlaying();
    // SVGElement has no reflected `hidden` property, so assigning `.hidden` only
    // created a JS expando and never changed the attribute/display. Toggle the
    // attribute (and a class on the button for the paused styling) explicitly.
    icPause.toggleAttribute('hidden', !playing);
    icPlay.toggleAttribute('hidden', playing);
    btnPlay.classList.toggle('is-paused', !playing);
    btnPlay.dataset.state = playing ? 'playing' : 'paused';
    btnPlay.setAttribute('aria-label', playing ? '일시정지' : '재생');
    btnPlay.title = playing ? '일시정지' : '재생';
    updateAudioLabel();
    // duration label
    const d = duration();
    const td = fmt(d);
    if (td !== lastTDur) { lastTDur = td; tdur.textContent = td; }
  }
  function updateAudioLabel() {
    if (P.hasAudio) {
      audioNameEl.textContent = '재생 중: ' + P.audioName + (P.lyrics.length ? '' : ' · 가사를 찾아보세요');
      audioNameEl.classList.remove('err');
    } else if (P.lyricsSource === 'demo') {
      audioNameEl.textContent = '아직 오디오가 없어요 · 데모 루프가 흐르고 있어요';
      audioNameEl.classList.remove('err');
    } else {
      audioNameEl.textContent = '오디오 없이 가사가 가상 시계로 흘러요 · 파일을 올리면 자동 싱크';
      audioNameEl.classList.remove('err');
    }
  }

  function togglePlay() {
    if (P.hasAudio) {
      if (audio.paused) {
        ensureAudioGraph();
        audio.play().then(updateTransportUI).catch((err) => {
          toast('재생하지 못했어요. 다시 눌러 주세요.');
          updateTransportUI();
        });
      } else {
        audio.pause();
      }
    } else {
      P.demoRunning = !P.demoRunning;
      if (P.demoRunning) { P.demoAnchorPerf = performance.now(); P.demoBase = P.demoTime; }
      else { P.demoBase = P.demoTime; }
    }
    updateTransportUI();
  }

  function seekToFraction(f) {
    f = clamp(f, 0, 1);
    if (P.hasAudio) {
      const d = duration();
      if (d > 0) audio.currentTime = f * d;
    } else {
      demoSetTime(f * P.loopLen);
    }
  }

  function loadAudioFile(file) {
    if (!file) return;
    let url;
    try { url = URL.createObjectURL(file); } catch (e) { toast('파일을 열지 못했어요'); return; }
    if (P.audioUrl) URL.revokeObjectURL(P.audioUrl);
    P.audioUrl = url;
    P.hasAudio = true;
    P.audioName = file.name || 'audio';
    audio.src = url;
    audio.load();
    ensureAudioGraph();
    if (P.lyricsSource === 'demo') setLyrics([], 'none');
    const pr = audio.play();
    if (pr && pr.then) {
      pr.then(() => { toast('오디오를 불러왔어요 · ' + P.audioName); updateTransportUI(); })
        .catch(() => {
          toast('오디오를 불러왔어요. 재생 버튼을 눌러 시작하세요.');
          updateTransportUI();
        });
    }
    updateTransportUI();
  }

  function resetToDemo() {
    try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch (e) { /* ignore */ }
    P.hasAudio = false;
    P.audioName = '';
    if (P.audioUrl) { URL.revokeObjectURL(P.audioUrl); P.audioUrl = null; }
    demoSetTime(0);
    P.demoRunning = true;
    setLyrics(parseLRC(DEMO_SYNCED), 'demo');
    updateTransportUI();
    toast('데모로 되돌렸어요');
  }

  /* ======================================================================
     AUDIO FILE INPUT + LRC FILE + PASTE + LRCLIB
     ====================================================================== */
  function applyLyricsText(text) {
    const entries = parseLRC(text);
    if (!entries.length) { toast('가사에서 내용을 찾지 못했어요'); return false; }
    setLyrics(entries, 'lrc');
    return true;
  }

  function applyResult(it) {
    const text = (it.syncedLyrics && it.syncedLyrics.trim()) ? it.syncedLyrics : (it.plainLyrics || '');
    if (!text.trim()) { toast('이 곡에는 가사가 없어요'); return; }
    if (applyLyricsText(text)) {
      toast('가사를 불러왔어요 · ' + (it.trackName || ''));
      closeModal();
    }
  }

  function renderResults(items) {
    resultsEl.innerHTML = '';
    items.forEach((it) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'result';

      const meta = document.createElement('div');
      meta.className = 'rmeta';
      const tt = document.createElement('div');
      tt.className = 'rtitle';
      tt.textContent = it.trackName || '(제목 없음)';
      const sub = document.createElement('div');
      sub.className = 'rsub';
      const bits = [];
      if (it.artistName) bits.push(it.artistName);
      if (it.albumName && it.albumName !== it.artistName) bits.push(it.albumName);
      if (it.duration) bits.push(fmt(it.duration));
      sub.textContent = bits.join(' · ') || '—';
      meta.append(tt, sub);

      const hasSync = !!(it.syncedLyrics && it.syncedLyrics.trim());
      const hasPlain = !!(it.plainLyrics && it.plainLyrics.trim());
      const badge = document.createElement('span');
      badge.className = 'badge' + (hasSync ? '' : hasPlain ? ' plain' : ' none');
      badge.textContent = hasSync ? '싱크 가사' : hasPlain ? '일반 가사' : '가사 없음';

      btn.append(meta, badge);
      if (!hasSync && !hasPlain) btn.disabled = true;
      btn.addEventListener('click', () => applyResult(it));
      li.appendChild(btn);
      resultsEl.appendChild(li);
    });
  }

  let searchSeq = 0;
  async function doSearch() {
    const q = (qTrack.value || '').trim();
    const artist = (qArtist.value || '').trim();
    const seq = ++searchSeq;
    resultsEl.innerHTML = '';
    if (!q && !artist) {
      searchStatus.className = 'status err';
      searchStatus.textContent = '곡명을 입력해 주세요.';
      return;
    }
    const query = [q, artist].filter(Boolean).join(' ');
    searchStatus.className = 'status';
    searchStatus.textContent = 'LRCLIB에서 찾는 중…';
    if (!btnSearch.disabled) btnSearch.disabled = true;

    const ctrl = new AbortController();
    const timer = setTimeout(() => { try { ctrl.abort(); } catch (e) { /* */ } }, 12000);
    try {
      const res = await fetch('https://lrclib.net/api/search?q=' + encodeURIComponent(query), {
        signal: ctrl.signal,
        headers: { 'Accept': 'application/json' }
      });
      if (seq !== searchSeq) return;
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (seq !== searchSeq) return;
      if (!Array.isArray(data) || data.length === 0) {
        searchStatus.className = 'status err';
        searchStatus.textContent = '검색 결과가 없어요. 곡명을 짧게 쓰거나 아티스트를 빼고 다시 검색해 보세요.';
        return;
      }
      renderResults(data.slice(0, 12));
      searchStatus.className = 'status';
      searchStatus.textContent = data.length + '곡을 찾았어요. 결과를 누르면 가사를 불러와요.';
    } catch (err) {
      if (seq !== searchSeq) return;
      searchStatus.className = 'status err';
      if (err && err.name === 'AbortError') searchStatus.textContent = '가사 서버 응답이 늦어요. 잠시 후 다시 시도하거나 아래에 .lrc를 직접 붙여넣어 주세요.';
      else searchStatus.textContent = '가사 서버에 연결하지 못했어요. 아래에 .lrc나 가사를 직접 붙여넣어 주세요.';
    } finally {
      clearTimeout(timer);
      if (seq === searchSeq) btnSearch.disabled = false;
    }
  }

  function readTextFile(file, cb) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => cb(String(reader.result || ''));
    reader.onerror = () => toast('파일을 읽지 못했어요');
    reader.readAsText(file);
  }

  /* ======================================================================
     MIC BEAT REACTION
     ====================================================================== */
  async function toggleMic() {
    if (P.micOn) { stopMic(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast('이 브라우저에서는 마이크를 쓸 수 없어요. HTTPS 주소로 열었는지 확인해 주세요.');
      return;
    }
    const ctx = ensureAudioCtx();
    if (!ctx) { toast('이 브라우저에서는 마이크 비트 반응을 지원하지 않아요.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        video: false
      });
      micStream = stream;
      micSrc = ctx.createMediaStreamSource(stream);
      micAnalyser = ctx.createAnalyser();
      micAnalyser.fftSize = 512;
      micAnalyser.smoothingTimeConstant = 0.72;
      micSrc.connect(micAnalyser);
      P.micOn = true;
      stream.getAudioTracks().forEach((tr) => {
        tr.addEventListener('ended', () => { if (P.micOn) stopMic(); });
      });
      updateMicUI();
      toast('마이크 비트 반응 켜짐');
    } catch (err) {
      const name = err && err.name;
      let msg = '마이크를 켜지 못했어요.';
      if (name === 'NotAllowedError' || name === 'SecurityError') msg = '마이크 권한이 거부됐어요. 브라우저 설정에서 마이크를 허용한 뒤 다시 눌러 주세요.';
      else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') msg = '마이크를 찾을 수 없어요.';
      else if (name === 'NotReadableError') msg = '마이크가 다른 앱에서 쓰이고 있어요. 잠시 후 다시 시도해 주세요.';
      toast(msg);
    }
  }
  function stopMic() {
    try { if (micStream) micStream.getTracks().forEach((t) => t.stop()); } catch (e) { /* */ }
    try { if (micSrc) micSrc.disconnect(); } catch (e) { /* */ }
    micStream = null; micSrc = null; micAnalyser = null;
    P.micOn = false;
    updateMicUI();
  }
  function updateMicUI() {
    btnMic.setAttribute('aria-pressed', P.micOn ? 'true' : 'false');
    micLabel.textContent = P.micOn ? '마이크 비트 반응 켜짐' : '마이크 비트 반응';
    micWarn.hidden = !P.micOn;
  }

  /* ======================================================================
     BPM PULSE + TAP TEMPO
     ====================================================================== */
  let taps = [];
  function onTap() {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2200) taps = [];
    taps.push(now);
    if (taps.length > 6) taps.shift();
    if (taps.length >= 2) {
      let sum = 0;
      for (let i = 1; i < taps.length; i++) sum += taps[i] - taps[i - 1];
      const avg = sum / (taps.length - 1);
      let bpm = Math.round(60000 / avg);
      bpm = clamp(bpm, 60, 180);
      S.bpm = bpm;
      if (!S.bpmOn) setBpmOn(true, true);
      updateBpmUI();
      saveSettings();
    }
  }
  function setBpmOn(on, silent) {
    S.bpmOn = !!on;
    tBpm.setAttribute('aria-checked', S.bpmOn ? 'true' : 'false');
    body.classList.toggle('bpm-on', S.bpmOn);
    if (!S.bpmOn) { beatDots.forEach((d) => d.classList.remove('on')); lastBeatIdx = -1; }
    saveSettings();
    if (!silent) toast(S.bpmOn ? ('자동 펄스 켜짐 · ' + S.bpm + ' BPM') : '자동 펄스 꺼짐');
  }
  function updateBpmUI() {
    sBpm.value = String(S.bpm);
    oBpm.textContent = String(S.bpm);
    paintRange(sBpm);
  }
  function paintBeatDots(idx) {
    beatDots.forEach((d, i) => d.classList.toggle('on', i === idx));
  }

  /* ======================================================================
     ENERGY ANALYSIS
     ====================================================================== */
  function bassLevel(analyser) {
    if (!analyser) return 0;
    analyser.getByteFrequencyData(bufA);
    let bass = 0;
    for (let i = 1; i < 7; i++) bass += bufA[i];
    bass = bass / (6 * 255);
    let mid = 0;
    for (let i = 7; i < 22; i++) mid += bufA[i];
    mid = mid / (15 * 255);
    return clamp(bass * 0.85 + mid * 0.35, 0, 1);
  }

  /* ======================================================================
     MAIN LOOP
     ====================================================================== */
  let lastPerf = performance.now();
  let lastTicks = 0;

  function frame(perf) {
    const dt = clamp((perf - lastPerf) / 1000, 0, 0.1);
    lastPerf = perf;
    const tReal = perf / 1000;

    /* 1. demo clock (anchored to wall time, independent of frame rate) */
    if (!P.hasAudio) {
      if (P.demoRunning) {
        P.demoTime = P.demoBase + (perf - P.demoAnchorPerf) / 1000;
      }
      const L = P.loopLen || 1;
      if (P.demoTime >= L) {
        P.demoTime = P.demoTime % L;
        P.demoBase = P.demoTime;
        P.demoAnchorPerf = perf;
      }
    }

    /* 2. beat energy (mic > audio) */
    let analyser = null;
    if (P.micOn && micAnalyser) analyser = micAnalyser;
    else if (P.hasAudio && !audio.paused && audioAnalyser) analyser = audioAnalyser;

    if (analyser) {
      const raw = bassLevel(analyser);
      const k = raw > energy ? (1 - Math.exp(-dt * 16)) : (1 - Math.exp(-dt * 4.5));
      energy += (raw - energy) * k;
    } else {
      energy += (0 - energy) * (1 - Math.exp(-dt * 3));
      if (energy < 0.002) energy = 0;
    }

    /* 3. BPM pulse envelope */
    bpmEnv = 0;
    if (S.bpmOn) {
      const period = 60 / S.bpm;
      const phase = (tReal % period) / period;
      bpmEnv = Math.pow(1 - phase, 2.6);
      const beatIdx = Math.floor(tReal / period) % 4;
      if (beatIdx !== lastBeatIdx) {
        lastBeatIdx = beatIdx;
        paintBeatDots(beatIdx);
      }
    }

    /* 4. rim light level */
    const I = S.intensity / 100;
    let lv = 0;
    if (I > 0.001) {
      const breath = S.breathing ? (0.74 + 0.26 * (0.5 + 0.5 * Math.sin(tReal * (Math.PI * 2 / 5.4) - 1.2))) : 1;
      const boost = 1 + energy * 1.25 + bpmEnv * 0.95;
      lv = clamp(I * breath * boost, 0, 1.7);
    }
    const lvStr = lv.toFixed(2);
    if (lvStr !== lastLvStr) { lastLvStr = lvStr; root.style.setProperty('--lv', lvStr); }

    const beatQ = Math.round(clamp(energy * 0.9 + bpmEnv * 0.8, 0, 1) * 20) / 20;
    if (beatQ !== lastBeatQ) { lastBeatQ = beatQ; root.style.setProperty('--beat', String(beatQ)); }

    /* 5. clock */
    updateClock();

    /* 6. lyric line tracking */
    const t = lyricTimeNow();
    const idx = findActive(t);
    if (P.lyrics.length && idx !== P.activeIdx) {
      P.activeIdx = idx;
      renderTypo(idx);
    }

    /* 7. constellation canvas */
    if (S.style === 'constellation') {
      drawConstellation(t, tReal);
    }

    /* 8. seek bar + time labels (throttled to ~10 Hz) */
    if (perf - lastTicks > 100) {
      lastTicks = perf;
      updateSeekUI(tReal);
    }

    requestAnimationFrame(frame);
  }

  function updateSeekUI() {
    const d = duration();
    const cur = P.hasAudio ? (audio.currentTime || 0) : P.demoTime;
    const frac = d > 0 ? clamp(cur / d, 0, 1) : 0;
    // do not fight the user's finger while dragging
    if (!seekDragging) {
      const val = Math.round(frac * 1000);
      if (+seek.value !== val) seek.value = String(val);
      const fill = (frac * 100).toFixed(1) + '%';
      if (fill !== lastSeekFill) { lastSeekFill = fill; seek.style.setProperty('--fill', fill); }
    }
    const tc = fmt(cur);
    if (tc !== lastTCur) { lastTCur = tc; tcur.textContent = tc; }
    const td = fmt(d);
    if (td !== lastTDur) { lastTDur = td; tdur.textContent = td; }
    if (P.hasAudio && audio.paused !== undefined) {
      // keep play icon fresh (autoplay/ended events)
      const playing = isPlaying();
      if (btnPlay.classList.contains('is-paused') === playing) updateTransportUI();
    }
  }
  let seekDragging = false;
  seek.addEventListener('pointerdown', () => { seekDragging = true; });
  window.addEventListener('pointerup', () => { seekDragging = false; });
  window.addEventListener('pointercancel', () => { seekDragging = false; });
  seek.addEventListener('input', () => {
    const f = (+seek.value) / 1000;
    seek.style.setProperty('--fill', (f * 100).toFixed(1) + '%');
    seekToFraction(f);
    if (!P.hasAudio) {
      const idx = findActive(lyricTimeNow());
      if (P.lyrics.length && idx !== P.activeIdx) { P.activeIdx = idx; renderTypo(idx); }
    }
  });

  /* ======================================================================
     RIM SLIDER HELPERS
     ====================================================================== */
  function paintRange(el) {
    const min = +el.min || 0, max = +el.max || 100;
    const f = ((+el.value - min) / (max - min)) * 100;
    el.style.setProperty('--fill', f.toFixed(1) + '%');
  }

  /* ======================================================================
     UI VISIBILITY / IDLE
     ====================================================================== */
  const UI = { visible: false, drawer: false, modal: false };
  const IDLE_MS = 5000;
  let idleTimer = 0;

  function armIdle() {
    clearTimeout(idleTimer);
    if (UI.drawer || UI.modal) return;
    idleTimer = setTimeout(() => {
      if (!UI.drawer && !UI.modal) hideDock();
    }, IDLE_MS);
  }
  function showDock() {
    UI.visible = true;
    body.classList.remove('ui-hidden');
    armIdle();
  }
  function hideDock() {
    UI.visible = false;
    body.classList.add('ui-hidden');
    clearTimeout(idleTimer);
    if (UI.drawer) closeDrawer(true);
  }
  function openDrawer() {
    UI.drawer = true;
    drawer.hidden = false;
    clearTimeout(idleTimer);
  }
  function closeDrawer(silent) {
    UI.drawer = false;
    drawer.hidden = true;
    if (!silent) armIdle();
  }
  function openModal() {
    UI.modal = true;
    if (UI.drawer) closeDrawer(true);
    modal.hidden = false;
    body.classList.add('modal-open');
    clearTimeout(idleTimer);
    clearTimeout(toastTimer);
    toastEl.classList.remove('show');
    updateAudioLabel();
    setTimeout(() => { try { qTrack.focus({ preventScroll: true }); } catch (e) { /* */ } }, 60);
  }
  function closeModal() {
    UI.modal = false;
    modal.hidden = true;
    body.classList.remove('modal-open');
    armIdle();
  }

  /* ======================================================================
     WAKE LOCK / FULLSCREEN
     ====================================================================== */
  let wakeLock = null, wakeWanted = false;
  function updateWakeUI() {
    btnWake.setAttribute('aria-pressed', wakeWanted ? 'true' : 'false');
    wakeLabel.textContent = wakeWanted ? '화면 꺼짐 방지 켜짐' : '화면 꺼짐 방지';
  }
  async function toggleWake() {
    if (wakeWanted) {
      wakeWanted = false;
      try { if (wakeLock) await wakeLock.release(); } catch (e) { /* */ }
      wakeLock = null;
      updateWakeUI();
      return;
    }
    if (!('wakeLock' in navigator)) {
      toast('이 브라우저는 화면 꺼짐 방지(Wake Lock)를 지원하지 않아요');
      return;
    }
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeWanted = true;
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
        updateWakeUI();
      });
      updateWakeUI();
      toast('화면이 꺼지지 않아요');
    } catch (err) {
      toast('화면 꺼짐 방지를 켜지 못했어요');
    }
  }
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && wakeWanted && !wakeLock && 'wakeLock' in navigator) {
      try {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; updateWakeUI(); });
      } catch (e) { /* */ }
    }
  });

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }
  async function toggleFullscreen() {
    const el = root;
    try {
      if (fullscreenElement()) {
        const fn = document.exitFullscreen || document.webkitExitFullscreen;
        if (fn) await fn.call(document);
      } else {
        const fn = el.requestFullscreen || el.webkitRequestFullscreen;
        if (fn) await fn.call(el);
        else { toast('이 브라우저는 전체화면을 지원하지 않아요'); return; }
      }
    } catch (e) {
      toast('전체화면을 켜지 못했어요');
    }
  }

  /* ======================================================================
     SYNC OFFSET
     ====================================================================== */
  function updateOffsetUI() {
    const v = S.offset;
    offVal.textContent = (v > 0 ? '+' : '') + v.toFixed(1) + 's';
  }
  function adjustOffset(delta) {
    S.offset = clamp(Math.round((S.offset + delta) * 2) / 2, -10, 10);
    saveSettings();
    updateOffsetUI();
  }

  /* ======================================================================
     STYLE (typo / constellation)
     ====================================================================== */
  function setStyle(style, silent) {
    S.style = style === 'constellation' ? 'constellation' : 'typo';
    saveSettings();
    body.classList.toggle('style-constellation', S.style === 'constellation');
    $$('#styleSeg .seg-btn').forEach((b) => {
      const on = b.dataset.style === S.style;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    styleSeg.classList.toggle('right', S.style === 'constellation');
    if (S.style !== 'constellation') {
      cctx.clearRect(0, 0, CW, CH);
    }
    if (!silent) toast(S.style === 'constellation' ? '별자리 스타일' : '타이포 스타일', 1400);
  }

  /* ======================================================================
     SETTINGS UI SYNC
     ====================================================================== */
  function syncSettingsUI() {
    sIntensity.value = String(S.intensity); oIntensity.textContent = String(S.intensity); paintRange(sIntensity);
    sThickness.value = String(S.thickness); oThickness.textContent = String(S.thickness); paintRange(sThickness);
    tBreath.setAttribute('aria-checked', S.breathing ? 'true' : 'false');
    tClock.setAttribute('aria-checked', S.clockOn ? 'true' : 'false');
    tClock24.setAttribute('aria-checked', S.clock24 ? 'true' : 'false');
    tBpm.setAttribute('aria-checked', S.bpmOn ? 'true' : 'false');
    body.classList.toggle('bpm-on', S.bpmOn);
    updateBpmUI();
    updateOffsetUI();
    updateMicUI();
    updateWakeUI();
    paintRange(seek);
  }

  /* ======================================================================
     EVENT WIRING
     ====================================================================== */
  function wire() {
    /* transport */
    btnPlay.addEventListener('click', togglePlay);
    $$('#styleSeg .seg-btn').forEach((b) => b.addEventListener('click', () => setStyle(b.dataset.style)));
    btnLyrics.addEventListener('click', openModal);
    btnDrawer.addEventListener('click', () => { if (UI.drawer) closeDrawer(); else openDrawer(); });
    drawerClose.addEventListener('click', () => closeDrawer());
    modalClose.addEventListener('click', closeModal);

    /* rim + clock settings */
    sIntensity.addEventListener('input', () => {
      S.intensity = +sIntensity.value; oIntensity.textContent = String(S.intensity);
      paintRange(sIntensity); saveSettings();
    });
    sThickness.addEventListener('input', () => {
      S.thickness = +sThickness.value; oThickness.textContent = String(S.thickness);
      paintRange(sThickness); applyThickness(); saveSettings();
    });
    tBreath.addEventListener('click', () => {
      S.breathing = !S.breathing; tBreath.setAttribute('aria-checked', S.breathing ? 'true' : 'false'); saveSettings();
    });
    tClock.addEventListener('click', () => {
      S.clockOn = !S.clockOn; tClock.setAttribute('aria-checked', S.clockOn ? 'true' : 'false');
      applyClockVisibility(); saveSettings();
    });
    tClock24.addEventListener('click', () => {
      S.clock24 = !S.clock24; tClock24.setAttribute('aria-checked', S.clock24 ? 'true' : 'false');
      lastTimeStr = ''; saveSettings();
    });

    /* rhythm */
    tBpm.addEventListener('click', () => setBpmOn(!S.bpmOn));
    sBpm.addEventListener('input', () => {
      S.bpm = clamp(+sBpm.value, 60, 180); oBpm.textContent = String(S.bpm);
      paintRange(sBpm); saveSettings();
    });
    btnTap.addEventListener('click', onTap);
    btnMic.addEventListener('click', toggleMic);

    /* offset */
    offMinus.addEventListener('click', () => adjustOffset(-0.5));
    offPlus.addEventListener('click', () => adjustOffset(0.5));
    offReset.addEventListener('click', () => { S.offset = 0; saveSettings(); updateOffsetUI(); });

    /* screen */
    btnWake.addEventListener('click', toggleWake);
    btnFull.addEventListener('click', toggleFullscreen);
    btnDemo.addEventListener('click', resetToDemo);

    /* modal: search + paste + files */
    btnSearch.addEventListener('click', doSearch);
    qTrack.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });
    qArtist.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });
    btnApplyPaste.addEventListener('click', () => {
      const text = lrcText.value;
      if (!text.trim()) { toast('붙여넣은 가사가 없어요'); return; }
      if (applyLyricsText(text)) { toast('가사를 적용했어요'); closeModal(); }
    });
    lrcFile.addEventListener('change', () => {
      const f = lrcFile.files && lrcFile.files[0];
      readTextFile(f, (text) => {
        lrcText.value = text;
        if (applyLyricsText(text)) { toast('가사 파일을 적용했어요'); closeModal(); }
      });
      lrcFile.value = '';
    });
    audioFile.addEventListener('change', () => {
      const f = audioFile.files && audioFile.files[0];
      if (f) { loadAudioFile(f); closeModal(); }
      audioFile.value = '';
      updateAudioLabel();
    });

    /* audio element events */
    audio.addEventListener('play', () => updateTransportUI());
    audio.addEventListener('pause', () => updateTransportUI());
    audio.addEventListener('ended', () => { try { audio.currentTime = 0; } catch (e) { /* */ } updateTransportUI(); });
    audio.addEventListener('loadedmetadata', () => updateTransportUI());
    audio.addEventListener('error', () => {
      if (P.hasAudio) toast('이 오디오 파일은 브라우저에서 재생할 수 없어요');
    });

    /* stage taps: show controls / hide, close drawer */
    document.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest && t.closest('.ui')) {
        if (t === modal) closeModal();
        return;
      }
      if (UI.modal) return;
      if (UI.drawer) { closeDrawer(); return; }
      if (UI.visible) hideDock(); else showDock();
    });

    /* any interaction keeps the dock awake */
    document.addEventListener('pointerdown', () => {
      if (UI.visible && !UI.modal) armIdle();
    }, true);

    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA';
      if (e.key === 'Escape') {
        if (UI.modal) closeModal();
        else if (UI.drawer) closeDrawer();
        else if (UI.visible) hideDock();
        return;
      }
      if (typing) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); return; }
      const k = e.key.toLowerCase();
      if (k === 'f') { toggleFullscreen(); }
      else if (k === 't') { setStyle(S.style === 'typo' ? 'constellation' : 'typo'); }
      else if (k === 'h') { if (UI.visible) hideDock(); else showDock(); }
    });

    window.addEventListener('resize', resizeCanvas);
    window.addEventListener('orientationchange', () => setTimeout(resizeCanvas, 250));
  }

  /* ======================================================================
     INIT
     ====================================================================== */
  function showHintOnce() {
    let seen = false;
    try {
      seen = sessionStorage.getItem('aura.hint') === '1';
      sessionStorage.setItem('aura.hint', '1');
    } catch (e) { /* */ }
    if (seen) return;
    hintEl.classList.add('show');
    setTimeout(() => hintEl.classList.remove('show'), 4200);
  }

  function init() {
    /* Chromium-only SVG refraction on glass surfaces (never Safari/WebKit) */
    const ua = navigator.userAgent || '';
    const isIOSWebKit = /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isChromium = /(Chrome|Chromium|HeadlessChrome)\/\d+/.test(ua) && !/CriOS|EdgiOS|FxiOS/.test(ua) && !isIOSWebKit;
    if (isChromium) root.classList.add('refract');

    buildChips();
    syncSettingsUI();
    applyPreset();
    applyThickness();
    applyClockVisibility();
    setStyle(S.style, true);
    updateOffsetUI();

    // initial demo lyrics — plays right away, no setup needed
    setLyrics(parseLRC(DEMO_SYNCED), 'demo');
    updateTransportUI();
    demoSetTime(0);

    resizeCanvas();
    wire();

    // start immersive (dock hidden until tapped)
    body.classList.add('ui-hidden');
    updateClock();
    setTimeout(showHintOnce, 1400);

    lastPerf = performance.now();
    requestAnimationFrame(frame);
  }

  /* small read-only debug hook (diagnostics / automated checks) */
  window.__aura = {
    get state() {
      return {
        style: S.style, preset: S.preset, intensity: S.intensity, thickness: S.thickness,
        breathing: S.breathing, clockOn: S.clockOn, clock24: S.clock24,
        bpm: S.bpm, bpmOn: S.bpmOn, offset: S.offset,
        hasAudio: P.hasAudio, micOn: P.micOn, audioName: P.audioName,
        energy: energy, bpmEnv: bpmEnv, activeIdx: P.activeIdx,
        lyricsCount: P.lyrics.length, loopLen: P.loopLen,
        demoTime: P.demoTime, demoRunning: P.demoRunning,
        audioTime: P.hasAudio ? audio.currentTime : 0,
        audioPaused: P.hasAudio ? audio.paused : null,
        uiVisible: UI.visible, drawerOpen: UI.drawer, modalOpen: UI.modal,
        lv: parseFloat(getComputedStyle(root).getPropertyValue('--lv')) || 0
      };
    },
    parseLRC: parseLRC
  };

  init();
})();
