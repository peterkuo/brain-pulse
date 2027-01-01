'use strict';

(() => {
  const el = id => document.getElementById(id);
  const STORAGE_LANG = 'brain-pulse.language';
  const STORAGE_DATA = 'brain-pulse.data';
  const SCHEMA_VERSION = 1;
  const MAX_HISTORY = 120;
  const DAILY_PHASE_MS = 20000;
  const DAILY_TRANSITION_MS = 1200;
  const CHIMP_COLS_PORTRAIT = 4;
  const CHIMP_ROWS_PORTRAIT = 5;
  const CHIMP_SLOTS = CHIMP_COLS_PORTRAIT * CHIMP_ROWS_PORTRAIT;
  const RING_CIRC = 175.9;
  const ANCHORS = ['wake', 'pre-coffee', 'post-coffee', 'free'];
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const makeSvg = (tag, attrs = {}) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };

  function safeGet(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function safeSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch { return false; }
  }
  function safeRemove(key) {
    try { localStorage.removeItem(key); } catch {}
  }

  function defaultAnchor() {
    const h = new Date().getHours();
    if (h >= 5 && h < 10) return 'wake';
    if (h >= 10 && h < 13) return 'pre-coffee';
    return 'free';
  }

  function createEmptyData() {
    return {
      schemaVersion: SCHEMA_VERSION,
      prefs: {
        anchor: defaultAnchor(),
        chimpMode: 'classic',
        sound: false,
        rangeDays: 14
      },
      best: {
        chimpLevel: 0,
        chimpStreak: 0,
        reactionMs: 0,
        flankerAcc: 0,
        dailyIndex: 0
      },
      history: []
    };
  }

  function sanitizeEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const ts = Number(raw.ts);
    const index = Number(raw.index);
    if (!Number.isFinite(ts) || ts <= 0 || !Number.isFinite(index)) return null;
    const anchor = ANCHORS.includes(raw.anchor) ? raw.anchor : 'free';
    const num = (v, min, max, fallback = 0) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
    };
    return {
      ts: Math.round(ts),
      anchor,
      index: Math.round(num(index, 0, 100)),
      chimpLevel: Math.round(num(raw.chimpLevel, 0, 20)),
      chimpScore: Math.round(num(raw.chimpScore, 0, 100)),
      reactionMs: Math.round(num(raw.reactionMs, 0, 5000)),
      reactionScore: Math.round(num(raw.reactionScore, 0, 100)),
      flankerAcc: Math.round(num(raw.flankerAcc, 0, 100)),
      flankerMs: Math.round(num(raw.flankerMs, 0, 5000)),
      flankerCost: Math.round(num(raw.flankerCost, -1000, 2000)),
      flankerScore: Math.round(num(raw.flankerScore, 0, 100))
    };
  }

  function loadData() {
    const fallback = createEmptyData();
    const raw = safeGet(STORAGE_DATA);
    if (!raw) return fallback;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return fallback;
      const out = createEmptyData();
      if (parsed.prefs && typeof parsed.prefs === 'object') {
        if (ANCHORS.includes(parsed.prefs.anchor)) out.prefs.anchor = parsed.prefs.anchor;
        if (parsed.prefs.chimpMode === 'classic' || parsed.prefs.chimpMode === 'flash') {
          out.prefs.chimpMode = parsed.prefs.chimpMode;
        }
        out.prefs.sound = Boolean(parsed.prefs.sound);
        if (parsed.prefs.rangeDays === 30) out.prefs.rangeDays = 30;
      }
      if (parsed.best && typeof parsed.best === 'object') {
        const b = parsed.best;
        const pos = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
        out.best.chimpLevel = Math.min(20, pos(b.chimpLevel));
        out.best.chimpStreak = Math.min(999, pos(b.chimpStreak));
        out.best.reactionMs = Math.min(5000, pos(b.reactionMs));
        out.best.flankerAcc = Math.min(100, pos(b.flankerAcc));
        out.best.dailyIndex = Math.min(100, pos(b.dailyIndex));
      }
      if (Array.isArray(parsed.history)) {
        out.history = parsed.history.map(sanitizeEntry).filter(Boolean).slice(-MAX_HISTORY);
      }
      return out;
    } catch {
      return fallback;
    }
  }

  let data = loadData();
  let lastClearedSnapshot = null;
  let clearArmTimer = 0;
  let toastTimer = 0;
  let audioCtx = null;

  function saveData() {
    safeSet(STORAGE_DATA, JSON.stringify(data));
  }

  function currentLang() {
    return document.documentElement.lang || 'en';
  }
  function tr(key, vars = {}) {
    const lang = currentLang();
    const dict = messages[lang] || messages.en;
    let s = dict[key] ?? messages.en[key] ?? key;
    for (const [k, v] of Object.entries(vars)) s = s.replaceAll('{' + k + '}', String(v));
    return s;
  }

  function anchorLabel(code) {
    const map = {
      'wake': 'anchorWake',
      'pre-coffee': 'anchorPreCoffee',
      'post-coffee': 'anchorPostCoffee',
      'free': 'anchorFree'
    };
    return tr(map[code] || 'anchorFree');
  }

  // Optional gentle click feedback (OFF by default, strictly triggered on user interaction, never silent keep-alive).
  function playTone(kind) {
    if (!data.prefs.sound) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const now = audioCtx.currentTime;
      const freq = kind === 'ok' ? 660 : kind === 'go' ? 784 : kind === 'bad' ? 220 : 520;
      const dur = kind === 'go' ? 0.09 : kind === 'bad' ? 0.14 : 0.05;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.05, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    } catch {}
  }

  function hideToastEl(toast) {
    toast.classList.remove('show');
    toast.style.pointerEvents = 'none';
    if (typeof toast.hidePopover === 'function') {
      try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
    }
  }

  function showToast(msg, actionLabel, onAction) {
    const toast = el('toast');
    if (!toast) return;
    clearTimeout(toastTimer);
    toast.replaceChildren();
    toast.append(document.createTextNode(msg));
    if (actionLabel && onAction) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = actionLabel;
      btn.style.cssText = 'margin-inline-start:10px;min-height:30px;padding:2px 10px;border-radius:999px;background:#fbfaf6;color:#26302b;font-weight:600;border:0;font-size:0.82rem;cursor:pointer;pointer-events:auto;';
      btn.onclick = () => {
        clearTimeout(toastTimer);
        hideToastEl(toast);
        onAction();
      };
      toast.style.pointerEvents = 'auto';
      toast.append(btn);
    } else {
      toast.style.pointerEvents = 'none';
    }
    if (typeof toast.showPopover === 'function') {
      try {
        if (toast.matches(':popover-open')) toast.hidePopover();
        toast.showPopover();
      } catch {}
    }
    toast.classList.add('show');
    toastTimer = setTimeout(() => hideToastEl(toast), actionLabel ? 4200 : 1800);
  }

  // Global error escape hatch (never silent white screen).
  function showRecoverableError() {
    const banner = el('errorBanner');
    const txt = el('errorBannerText');
    if (!banner || !txt) return;
    txt.textContent = tr('errorNotice');
    banner.hidden = false;
  }
  window.addEventListener('error', () => showRecoverableError());
  window.addEventListener('unhandledrejection', () => showRecoverableError());
  el('errorReset').onclick = () => {
    stopAllTimers();
    el('errorBanner').hidden = true;
    showView('home');
    renderHome();
  };

  // Language wiring
  const language = el('language');
  const dialog = document.querySelector('dialog');
  let choice = matchLanguage(new URLSearchParams(location.search).get('lang'));
  if (!choice) choice = matchLanguage(safeGet(STORAGE_LANG));

  el('version').textContent = RELEASE + ' · Beta';
  const activeVer = el('activeVersion');
  if (activeVer) activeVer.textContent = RELEASE + ' · Beta';

  language.add(new Option('', 'auto'));
  for (const [code, text] of Object.entries(messages)) language.add(new Option(text.name, code));

  function translate() {
    const code = choice || detectLanguage(navigator.languages, navigator.language);
    const t = messages[code] || messages.en;
    document.documentElement.lang = code;
    document.documentElement.dir = code === 'ar' ? 'rtl' : 'ltr';
    document.title = t.appName || 'Brain Pulse';
    el('appTitle').textContent = t.appName || 'Brain Pulse';
    language.options[0].textContent = t.auto;
    language.value = choice || 'auto';
    for (const id of ['language', 'help', 'close']) {
      if (el(id)) el(id).setAttribute('aria-label', t[id] || messages.en[id]);
    }
    el('anchorGroup').setAttribute('aria-label', t.anchorLabel || 'Habit anchor');
    el('trendFilter').setAttribute('aria-label', t.filterLabel || 'Filter by anchor');
    el('shareBtn').setAttribute('aria-label', t.share || 'Share');
    el('trendChart').setAttribute('aria-label', t.trendTitle || 'Trend');
    el('chimpLives').setAttribute('aria-label', t.livesLabel || 'Lives');
    el('flankerLeft').setAttribute('aria-label', t.dirLeft || 'Left');
    el('flankerRight').setAttribute('aria-label', t.dirRight || 'Right');
    for (const node of document.querySelectorAll('[data-text]')) {
      const key = node.dataset.text;
      if (t[key] !== undefined) node.textContent = t[key];
      else if (messages.en[key] !== undefined) node.textContent = messages.en[key];
    }
    const fb = el('feedback');
    if (fb) {
      const ver = typeof RELEASE === 'string' ? RELEASE : 'v001';
      const params = new URLSearchParams({ app: 'brain-pulse', v: ver, lang: code });
      fb.setAttribute('href', 'https://peterkuo.github.io/webApps/feedback/?' + params.toString());
    }
    if (clearArmTimer) el('clearData').textContent = tr('clearConfirm');
    updateChimpModeChip();
    renderHome();
    if (state.view === 'test') renderActivePhaseCopy();
    if (state.view === 'result' && state.lastResult) renderResult(state.lastResult);
  }

  language.onchange = () => {
    choice = matchLanguage(language.value);
    if (choice) safeSet(STORAGE_LANG, choice);
    else safeRemove(STORAGE_LANG);
    if (location.protocol !== 'file:') {
      try {
        const url = new URL(location.href);
        url.searchParams.delete('lang');
        history.replaceState(null, '', url);
      } catch {}
    }
    translate();
  };
  window.addEventListener('languagechange', () => { if (!choice) translate(); });

  el('help').onclick = () => {
    el('chimpModeSelect').value = data.prefs.chimpMode;
    el('soundToggle').checked = data.prefs.sound;
    dialog.showModal();
  };
  el('chimpModeSelect').onchange = () => {
    data.prefs.chimpMode = el('chimpModeSelect').value === 'flash' ? 'flash' : 'classic';
    saveData();
    updateChimpModeChip();
  };
  el('soundToggle').onchange = () => {
    data.prefs.sound = Boolean(el('soundToggle').checked);
    saveData();
    if (data.prefs.sound) playTone('ok');
  };

  // Global keyboard shortcuts (? to open Help, Esc closes, Space/Arrows during test)
  document.addEventListener('keydown', event => {
    if (event.key === '?' && !dialog.open && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      event.preventDefault();
      el('help').click();
      return;
    }
    if (dialog.open || state.view !== 'test') return;
    if (state.phase === 'reaction' && !state.soloOver && (event.code === 'Space' || event.key === 'Enter')) {
      event.preventDefault();
      if (!event.repeat) handleReactionTap();
    } else if (state.phase === 'flanker' && !state.soloOver) {
      if (event.key === 'ArrowLeft' || event.key.toLowerCase() === 'a') {
        event.preventDefault();
        if (!event.repeat) handleFlankerAnswer('L');
      } else if (event.key === 'ArrowRight' || event.key.toLowerCase() === 'd') {
        event.preventDefault();
        if (!event.repeat) handleFlankerAnswer('R');
      }
    }
  });

  // Scoring formulas (transparent, calm, deterministic; 0 if no valid responses)
  function scoreChimp(maxSpan, clearedRounds) {
    if (clearedRounds <= 0 || maxSpan < 4) return 0;
    const table = { 4: 44, 5: 58, 6: 70, 7: 82, 8: 90, 9: 96 };
    const base = table[maxSpan] ?? (maxSpan >= 10 ? 100 : 44);
    const bonus = Math.min(4, Math.max(0, clearedRounds - 2));
    return Math.min(100, base + bonus);
  }

  function scoreReaction(medianMs, falseStarts) {
    if (!medianMs || medianMs <= 0) return 0;
    let base;
    if (medianMs <= 190) base = 100;
    else if (medianMs <= 250) base = 100 - ((medianMs - 190) / 60) * 18;
    else if (medianMs <= 340) base = 82 - ((medianMs - 250) / 90) * 26;
    else if (medianMs <= 480) base = 56 - ((medianMs - 340) / 140) * 32;
    else base = 24 - Math.min(14, (medianMs - 480) / 30);
    const penalty = Math.min(12, falseStarts * 3);
    return Math.round(Math.max(10, Math.min(100, base - penalty)));
  }

  function scoreFlanker(accuracyPct, incongMs, total) {
    if (total <= 0) return 0;
    const accPart = Math.max(0, Math.min(100, accuracyPct));
    let speedPart = 65;
    if (incongMs > 0) {
      if (incongMs <= 380) speedPart = 100;
      else if (incongMs <= 550) speedPart = 100 - ((incongMs - 380) / 170) * 22;
      else if (incongMs <= 800) speedPart = 78 - ((incongMs - 550) / 250) * 36;
      else speedPart = Math.max(20, 42 - (incongMs - 800) / 40);
    }
    return Math.round(Math.max(10, Math.min(100, accPart * 0.72 + speedPart * 0.28)));
  }

  function median(nums) {
    if (!nums.length) return 0;
    const sorted = nums.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function mean(nums) {
    if (!nums.length) return 0;
    return nums.reduce((a, b) => a + b, 0) / nums.length;
  }

  function tierKey(index) {
    if (index >= 85) return 'tierPeak';
    if (index >= 70) return 'tierSharp';
    if (index >= 55) return 'tierMild';
    return 'tierRest';
  }

  // Session state
  const state = {
    view: 'home',
    mode: 'daily', // 'daily' | 'chimp' | 'reaction' | 'flanker'
    phase: null,   // 'chimp' | 'reaction' | 'flanker'
    soloOver: false,
    filter: 'all',
    lastResult: null,
    phaseStartedAt: 0,
    phaseTimerId: 0,
    tickId: 0,
    auxTimers: new Set(),
    chimp: {
      level: 4,
      maxCleared: 0,
      clearedRounds: 0,
      taps: 0,
      streak: 0,
      lives: 3,
      expected: 1,
      hidden: false,
      locked: false,
      tiles: new Map()
    },
    reaction: {
      status: 'idle', // 'wait' | 'go' | 'early' | 'result'
      goAt: 0,
      trials: [],
      falseStarts: 0,
      targetTrials: 5
    },
    flanker: {
      centerDir: 'R',
      congruent: true,
      stimAt: 0,
      locked: false,
      correct: 0,
      total: 0,
      congruentMs: [],
      incongruentMs: [],
      targetTrials: 20
    }
  };

  window.__bpIsActive = () => state.view === 'test' && !state.soloOver;

  function scheduleAux(fn, ms) {
    const id = setTimeout(() => {
      state.auxTimers.delete(id);
      fn();
    }, ms);
    state.auxTimers.add(id);
    return id;
  }

  function stopAllTimers() {
    clearTimeout(state.phaseTimerId);
    clearInterval(state.tickId);
    state.phaseTimerId = 0;
    state.tickId = 0;
    for (const id of state.auxTimers) clearTimeout(id);
    state.auxTimers.clear();
  }

  function showView(name) {
    state.view = name;
    el('viewHome').hidden = name !== 'home';
    el('viewTest').hidden = name !== 'test';
    el('viewResult').hidden = name !== 'result';
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  // Share helper (R053: accessible on main Trend card and Result view)
  function getCoffeeInsight(entries) {
    const pre = entries.filter(e => e.anchor === 'pre-coffee').map(e => e.index);
    const post = entries.filter(e => e.anchor === 'post-coffee').map(e => e.index);
    if (!pre.length || !post.length) return null;
    const preAvg = Math.round(mean(pre));
    const postAvg = Math.round(mean(post));
    return { preAvg, postAvg, diff: postAvg - preAvg };
  }

  function buildShareText(entry) {
    const appTitle = tr('appName');
    const url = location.protocol.startsWith('http')
      ? location.origin + location.pathname
      : 'https://peterkuo.github.io/brain-pulse/';
    if (entry) {
      const coffee = getCoffeeInsight(data.history);
      const coffeeNote = coffee
        ? ` · ${anchorLabel('post-coffee')} ${coffee.diff >= 0 ? '+' : ''}${coffee.diff} vs ${anchorLabel('pre-coffee')}`
        : '';
      const chimpText = entry.chimpLevel ? `Lv ${entry.chimpLevel}` : '--';
      const rtText = entry.reactionMs ? `${entry.reactionMs} ms` : '--';
      const flCostText = entry.flankerMs ? ` (${entry.flankerCost >= 0 ? '+' : ''}${entry.flankerCost}ms)` : '';
      return `${appTitle} — ${entry.index}/100 (${anchorLabel(entry.anchor)}${coffeeNote}) · Chimp ${chimpText} · RT ${rtText} · ${tr('stepFlanker')} ${entry.flankerAcc}%${flCostText}\n${url}`;
    }
    const last = data.history[data.history.length - 1];
    if (last) return buildShareText(last);
    return `${appTitle} — ${tr('shareTagline')}\n${url}`;
  }

  async function doShare(entry) {
    const text = buildShareText(entry);
    if (navigator.share) {
      try {
        await navigator.share({ title: tr('appName'), text });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast(tr('copied'));
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
      document.body.append(ta);
      ta.select();
      try { document.execCommand('copy'); showToast(tr('copied')); }
      catch { showToast(tr('copyFailed')); }
      ta.remove();
    }
  }

  // Home rendering
  function formatTimeShort(ts) {
    const d = new Date(ts);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}/${dd} ${hh}:${mi}`;
  }

  function renderChart(entries) {
    const svg = el('trendChart');
    const empty = el('chartEmpty');
    svg.replaceChildren();

    const W = 560, H = 176;
    const padL = 32, padR = 14, padT = 16, padB = 26;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    // Quiet paper gridlines
    for (const val of [100, 75, 50, 25]) {
      const y = padT + (1 - val / 100) * innerH;
      svg.append(makeSvg('line', {
        x1: padL, y1: y, x2: W - padR, y2: y,
        stroke: '#e3e0d6', 'stroke-width': 1
      }));
      const lbl = makeSvg('text', {
        x: padL - 6, y: y + 4,
        'text-anchor': 'end', fill: '#6c7671', 'font-size': 10,
        stroke: 'none'
      });
      lbl.textContent = String(val);
      svg.append(lbl);
    }

    if (!entries.length) {
      empty.hidden = false;
      el('avgLabel').textContent = '';
      return;
    }
    empty.hidden = true;

    const avg = Math.round(mean(entries.map(e => e.index)));
    el('avgLabel').textContent = tr('avgShort', { val: avg });
    const avgY = padT + (1 - avg / 100) * innerH;
    svg.append(makeSvg('line', {
      x1: padL, y1: avgY, x2: W - padR, y2: avgY,
      stroke: '#8a5c20', 'stroke-width': 1, 'stroke-dasharray': '4 4', opacity: 0.7
    }));

    const pts = entries.map((e, i) => {
      const x = entries.length === 1
        ? padL + innerW / 2
        : padL + (i / (entries.length - 1)) * innerW;
      const y = padT + (1 - e.index / 100) * innerH;
      return { x, y, e };
    });

    if (pts.length > 1) {
      const d = pts.map((p, i) => (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ');
      const areaD = d + ` L${pts[pts.length - 1].x.toFixed(1)},${(padT + innerH).toFixed(1)} L${pts[0].x.toFixed(1)},${(padT + innerH).toFixed(1)} Z`;
      svg.append(makeSvg('path', {
        d: areaD, fill: '#33594a', opacity: 0.08, stroke: 'none'
      }));
      svg.append(makeSvg('path', {
        d, fill: 'none', stroke: '#33594a', 'stroke-width': 2.2,
        'stroke-linejoin': 'round', 'stroke-linecap': 'round'
      }));
    }

    for (const p of pts) {
      const color = p.e.anchor === 'post-coffee' ? '#33594a'
        : p.e.anchor === 'pre-coffee' ? '#8a5c20' : '#4a6b5d';
      const circle = makeSvg('circle', {
        cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: pts.length > 20 ? 3.5 : 4.6,
        fill: '#fbfaf6', stroke: color, 'stroke-width': 2
      });
      const title = makeSvg('title');
      title.textContent = `${formatTimeShort(p.e.ts)} · ${anchorLabel(p.e.anchor)} · ${p.e.index}/100`;
      circle.append(title);
      svg.append(circle);
    }

    // First & last date labels
    const first = pts[0];
    const last = pts[pts.length - 1];
    const fLbl = makeSvg('text', {
      x: first.x.toFixed(1), y: H - 6,
      'text-anchor': pts.length === 1 ? 'middle' : 'start',
      fill: '#6c7671', 'font-size': 10, stroke: 'none'
    });
    fLbl.textContent = formatTimeShort(first.e.ts).slice(0, 5);
    svg.append(fLbl);
    if (pts.length > 1) {
      const lLbl = makeSvg('text', {
        x: last.x.toFixed(1), y: H - 6, 'text-anchor': 'end',
        fill: '#6c7671', 'font-size': 10, stroke: 'none'
      });
      lLbl.textContent = formatTimeShort(last.e.ts).slice(0, 5);
      svg.append(lLbl);
    }
  }

  function renderHome() {
    // Anchor buttons
    for (const btn of el('anchorGroup').querySelectorAll('.anchor-pill')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.anchor === data.prefs.anchor));
    }

    // Hero readout
    const latest = data.history[data.history.length - 1];
    if (latest) {
      el('homeScore').textContent = String(latest.index);
      el('homeMeta').textContent = `${anchorLabel(latest.anchor)} · ${formatTimeShort(latest.ts)} · ${tr(tierKey(latest.index))}`;
      el('homeRing').style.strokeDashoffset = String(RING_CIRC * (1 - latest.index / 100));
    } else {
      el('homeScore').textContent = '--';
      el('homeMeta').textContent = tr('heroEmpty');
      el('homeRing').style.strokeDashoffset = String(RING_CIRC);
    }

    // Best labels (Solo practice cards)
    el('bestChimpLabel').textContent = data.best.chimpLevel ? `Lv ${data.best.chimpLevel}` : 'Lv --';
    el('bestReactionLabel').textContent = data.best.reactionMs ? `${data.best.reactionMs} ms` : '-- ms';
    el('bestFlankerLabel').textContent = data.best.flankerAcc ? `${data.best.flankerAcc}%` : '--%';

    // Range buttons
    el('range14').setAttribute('aria-pressed', String(data.prefs.rangeDays === 14));
    el('range30').setAttribute('aria-pressed', String(data.prefs.rangeDays === 30));

    // Trend filter & chart
    el('trendFilter').value = state.filter;
    const cutoff = Date.now() - data.prefs.rangeDays * 86400000;
    const inRange = data.history.filter(e => e.ts >= cutoff);
    const filtered = inRange.filter(e => state.filter === 'all' || e.anchor === state.filter);
    renderChart(filtered);

    // Habit anchor comparison dashboard (replaces duplicate PB row)
    const avgFor = anchor => {
      const vals = inRange.filter(e => e.anchor === anchor).map(e => e.index);
      return vals.length ? Math.round(mean(vals)) : null;
    };
    const wakeAvg = avgFor('wake');
    const preAvg = avgFor('pre-coffee');
    const postAvg = avgFor('post-coffee');
    el('avgWakeVal').textContent = wakeAvg !== null ? String(wakeAvg) : '--';
    el('avgPreCoffeeVal').textContent = preAvg !== null ? String(preAvg) : '--';
    el('avgPostCoffeeVal').textContent = postAvg !== null ? String(postAvg) : '--';
    const deltaEl = el('coffeeDeltaBadge');
    if (preAvg !== null && postAvg !== null) {
      const diff = postAvg - preAvg;
      deltaEl.textContent = `${diff >= 0 ? '+' : ''}${diff}`;
      deltaEl.classList.toggle('neg', diff < 0);
      deltaEl.hidden = false;
    } else {
      deltaEl.hidden = true;
    }

    // Disable Share button in empty state so users don't share blank history
    el('shareBtn').disabled = data.history.length === 0;

    // Recent list (max 5)
    const list = el('recentList');
    list.replaceChildren();
    const recent = filtered.slice(-5).reverse();
    if (!recent.length) {
      const li = document.createElement('li');
      li.style.color = 'var(--muted)';
      li.textContent = tr('recentEmpty');
      list.append(li);
    } else {
      for (const item of recent) {
        const li = document.createElement('li');
        const left = document.createElement('span');
        left.style.display = 'inline-flex';
        left.style.alignItems = 'center';
        left.style.gap = '6px';
        const tag = document.createElement('span');
        tag.className = 'log-anchor';
        tag.textContent = anchorLabel(item.anchor);
        const dt = document.createElement('span');
        dt.style.color = 'var(--muted)';
        dt.textContent = formatTimeShort(item.ts);
        left.append(tag, dt);
        const right = document.createElement('strong');
        right.dir = 'ltr';
        const lvStr = item.chimpLevel ? `Lv${item.chimpLevel}` : '--';
        const rtStr = item.reactionMs ? `${item.reactionMs}ms` : '--';
        right.textContent = `${item.index} · ${lvStr} · ${rtStr}`;
        li.append(left, right);
        list.append(li);
      }
    }
  }

  // Wire Home controls
  el('anchorGroup').addEventListener('click', e => {
    const btn = e.target.closest('.anchor-pill');
    if (!btn || !ANCHORS.includes(btn.dataset.anchor)) return;
    data.prefs.anchor = btn.dataset.anchor;
    saveData();
    renderHome();
  });
  el('range14').onclick = () => { data.prefs.rangeDays = 14; saveData(); renderHome(); };
  el('range30').onclick = () => { data.prefs.rangeDays = 30; saveData(); renderHome(); };
  el('trendFilter').onchange = () => { state.filter = el('trendFilter').value || 'all'; renderHome(); };
  el('shareBtn').onclick = () => doShare(null);
  el('startDaily').onclick = () => startDaily();
  el('practiceChimp').onclick = () => startSolo('chimp');
  el('practiceReaction').onclick = () => startSolo('reaction');
  el('practiceFlanker').onclick = () => startSolo('flanker');
  el('abortSession').onclick = () => {
    stopAllTimers();
    state.soloOver = false;
    showView('home');
    renderHome();
  };

  // Phase header & progress
  function updateStepper() {
    const order = ['chimp', 'reaction', 'flanker'];
    const currentIdx = order.indexOf(state.phase);
    const pills = el('phaseStepper').querySelectorAll('.step-pill');
    el('phaseStepper').hidden = state.mode !== 'daily';
    pills.forEach(p => {
      const idx = order.indexOf(p.dataset.phase);
      p.classList.toggle('active', idx === currentIdx);
      p.classList.toggle('done', idx < currentIdx);
    });
  }

  function renderActivePhaseCopy() {
    updateStepper();
    if (state.phase === 'chimp') {
      el('stageTitle').textContent = state.mode === 'daily' ? tr('titleChimpDaily') : tr('modeChimp');
      el('chimpPrompt').textContent = data.prefs.chimpMode === 'flash' ? tr('chimpHintFlash') : tr('chimpHintClassic');
      el('stageStat').textContent = `Lv ${state.chimp.level}`;
    } else if (state.phase === 'reaction') {
      el('stageTitle').textContent = state.mode === 'daily' ? tr('titleReactionDaily') : tr('modeReaction');
      el('reactionPrompt').textContent = tr('reactionHint');
      el('stageStat').textContent = `${state.reaction.trials.length}/${state.reaction.targetTrials}`;
    } else if (state.phase === 'flanker') {
      el('stageTitle').textContent = state.mode === 'daily' ? tr('titleFlankerDaily') : tr('modeFlanker');
      el('flankerPrompt').textContent = tr('flankerHint');
      el('stageStat').textContent = state.mode === 'daily'
        ? `${state.flanker.correct}/${state.flanker.total}`
        : `${state.flanker.total}/${state.flanker.targetTrials}`;
    }
  }

  function showStage(phase) {
    state.phase = phase;
    state.soloOver = false;
    el('stageChimp').hidden = phase !== 'chimp';
    el('stageReaction').hidden = phase !== 'reaction';
    el('stageFlanker').hidden = phase !== 'flanker';
    el('chimpSoloOver').hidden = true;
    el('chimpGrid').hidden = false;
    el('chimpLevelQuick').hidden = state.mode !== 'chimp';
    el('reactionSoloOver').hidden = true;
    el('reactionPad').hidden = false;
    el('reactionDots').hidden = false;
    el('flankerSoloOver').hidden = true;
    el('flankerArrows').parentElement.hidden = false;
    el('flankerLeft').parentElement.hidden = false;
    renderActivePhaseCopy();
  }

  function startDaily() {
    stopAllTimers();
    state.mode = 'daily';
    state.lastResult = null;
    state.chimp = { level: 4, maxCleared: 0, clearedRounds: 0, taps: 0, streak: 0, lives: 3, expected: 1, hidden: false, locked: false, tiles: new Map() };
    state.reaction = { status: 'idle', goAt: 0, trials: [], falseStarts: 0, targetTrials: 5 };
    state.flanker = { centerDir: 'R', congruent: true, stimAt: 0, locked: false, correct: 0, total: 0, congruentMs: [], incongruentMs: [], targetTrials: 99 };
    showView('test');
    enterDailyPhase('chimp');
  }

  function startSolo(mode) {
    stopAllTimers();
    state.mode = mode;
    state.soloOver = false;
    el('sessionTimer').textContent = '';
    el('progressBar').style.width = '0%';
    showView('test');
    if (mode === 'chimp') {
      state.chimp = { level: 4, maxCleared: 0, clearedRounds: 0, taps: 0, streak: 0, lives: 3, expected: 1, hidden: false, locked: false, tiles: new Map() };
      showStage('chimp');
      updateChimpModeChip();
      renderChimpLives();
      nextChimpRound();
    } else if (mode === 'reaction') {
      state.reaction = { status: 'idle', goAt: 0, trials: [], falseStarts: 0, targetTrials: 5 };
      showStage('reaction');
      renderReactionDots();
      beginReactionTrial();
    } else if (mode === 'flanker') {
      state.flanker = { centerDir: 'R', congruent: true, stimAt: 0, locked: false, correct: 0, total: 0, congruentMs: [], incongruentMs: [], targetTrials: 20 };
      showStage('flanker');
      nextFlankerTrial();
    }
  }

  function enterDailyPhase(phase) {
    stopAllTimers();
    showStage(phase);
    const phaseIdx = phase === 'chimp' ? 0 : phase === 'reaction' ? 1 : 2;
    const basePct = (phaseIdx / 3) * 100;
    const startPhaseTimer = () => {
      state.phaseStartedAt = performance.now();
      const updateClock = () => {
        const elapsed = performance.now() - state.phaseStartedAt;
        const remainingPhase = Math.max(0, Math.ceil(Math.max(0, DAILY_PHASE_MS - elapsed) / 1000));
        el('sessionTimer').textContent = `${remainingPhase}s`;
        const pct = Math.min(100, basePct + (Math.min(DAILY_PHASE_MS, elapsed) / DAILY_PHASE_MS) * (100 / 3));
        el('progressBar').style.width = pct.toFixed(1) + '%';
      };
      updateClock();
      state.tickId = setInterval(updateClock, 200);
      state.phaseTimerId = setTimeout(() => {
        if (phase === 'chimp') enterDailyPhase('reaction');
        else if (phase === 'reaction') enterDailyPhase('flanker');
        else finishDaily();
      }, DAILY_PHASE_MS);
    };

    if (phase === 'chimp') {
      startPhaseTimer();
      renderChimpLives();
      nextChimpRound();
    } else if (phase === 'reaction') {
      // 1.2s anti-misclick buffer so trailing thumb taps from Chimp never trigger False Start
      state.reaction.status = 'prep';
      renderReactionDots();
      setReactionVisual('prep', tr('prepTitle'), tr('prepReaction'));
      el('sessionTimer').textContent = `${Math.round(DAILY_PHASE_MS / 1000)}s`;
      el('progressBar').style.width = basePct.toFixed(1) + '%';
      scheduleAux(() => {
        if (state.view !== 'test' || state.phase !== 'reaction') return;
        startPhaseTimer();
        beginReactionTrial();
      }, DAILY_TRANSITION_MS);
    } else {
      // 1.2s anti-misclick buffer before Flanker starts
      state.flanker.locked = true;
      const row = el('flankerArrows');
      row.replaceChildren();
      const note = document.createElement('span');
      note.className = 'flanker-prep-note';
      note.textContent = tr('prepFlanker');
      row.append(note);
      el('flankerFeedback').textContent = '';
      el('flankerFeedback').className = 'flanker-feedback';
      el('sessionTimer').textContent = `${Math.round(DAILY_PHASE_MS / 1000)}s`;
      el('progressBar').style.width = basePct.toFixed(1) + '%';
      scheduleAux(() => {
        if (state.view !== 'test' || state.phase !== 'flanker') return;
        startPhaseTimer();
        nextFlankerTrial();
      }, DAILY_TRANSITION_MS);
    }
  }

  // ===== CHIMP TEST =====
  function updateChimpModeChip() {
    const btn = el('chimpModeBtn');
    if (btn) btn.textContent = data.prefs.chimpMode === 'flash' ? tr('chimpFlash') : tr('chimpClassic');
  }
  el('chimpModeBtn').onclick = () => {
    data.prefs.chimpMode = data.prefs.chimpMode === 'flash' ? 'classic' : 'flash';
    el('chimpModeSelect').value = data.prefs.chimpMode;
    saveData();
    updateChimpModeChip();
    el('chimpPrompt').textContent = data.prefs.chimpMode === 'flash' ? tr('chimpHintFlash') : tr('chimpHintClassic');
    if (state.mode === 'chimp' && !state.soloOver) nextChimpRound();
  };

  function renderChimpLives() {
    const wrap = el('chimpLives');
    wrap.replaceChildren();
    wrap.hidden = state.mode === 'daily';
    if (state.mode === 'daily') return;
    for (let i = 0; i < 3; i++) {
      const dot = document.createElement('span');
      dot.className = 'life-dot' + (i >= state.chimp.lives ? ' lost' : '');
      wrap.append(dot);
    }
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function nextChimpRound() {
    const c = state.chimp;
    c.expected = 1;
    c.hidden = false;
    c.locked = false;
    c.tiles.clear();

    const grid = el('chimpGrid');
    grid.replaceChildren();
    const count = Math.max(4, Math.min(12, c.level));
    const slotOrder = shuffle(Array.from({ length: CHIMP_SLOTS }, (_, i) => i)).slice(0, count);
    const slotToNum = new Map();
    slotOrder.forEach((slot, idx) => slotToNum.set(slot, idx + 1));

    for (let i = 0; i < CHIMP_SLOTS; i++) {
      const cell = document.createElement('div');
      cell.className = 'chimp-slot';
      const n = slotToNum.get(i);
      if (n !== undefined) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chimp-tile';
        btn.textContent = String(n);
        btn.dataset.num = String(n);
        btn.setAttribute('aria-label', String(n));
        btn.addEventListener('pointerdown', ev => {
          ev.preventDefault();
          handleChimpTap(n, btn);
        });
        c.tiles.set(n, btn);
        cell.append(btn);
      }
      grid.append(cell);
    }
    el('stageStat').textContent = state.mode === 'daily'
      ? `Lv ${c.level}`
      : `Lv ${c.level} · ×${c.streak}`;

    if (data.prefs.chimpMode === 'flash') {
      scheduleAux(() => {
        if (state.phase === 'chimp' && !c.hidden && !c.locked && c.expected === 1) {
          hideChimpTiles();
        }
      }, 1200);
    }
  }

  function hideChimpTiles() {
    state.chimp.hidden = true;
    for (const btn of state.chimp.tiles.values()) {
      if (!btn.classList.contains('cleared')) {
        btn.classList.add('masked');
        btn.setAttribute('aria-label', '?');
      }
    }
  }

  function handleChimpTap(n, btn) {
    const c = state.chimp;
    if (c.locked || state.soloOver || btn.classList.contains('cleared')) return;
    c.taps++;
    if (n === c.expected) {
      playTone('ok');
      btn.classList.remove('masked');
      btn.classList.add('cleared');
      btn.disabled = true;
      if (n === 1 && !c.hidden) hideChimpTiles();
      c.expected++;
      if (c.expected > Math.max(4, Math.min(12, c.level))) {
        c.locked = true;
        c.clearedRounds++;
        c.streak++;
        if (c.level > c.maxCleared) c.maxCleared = c.level;
        if (c.level > data.best.chimpLevel) { data.best.chimpLevel = c.level; saveData(); }
        if (c.streak > data.best.chimpStreak) { data.best.chimpStreak = c.streak; saveData(); }
        c.level = Math.min(12, c.level + 1);
        scheduleAux(() => {
          if (state.view === 'test' && state.phase === 'chimp') nextChimpRound();
        }, 260);
      }
    } else {
      playTone('bad');
      c.locked = true;
      btn.classList.remove('masked');
      btn.classList.add('wrong');
      for (const t of c.tiles.values()) {
        if (!t.classList.contains('cleared')) {
          t.classList.remove('masked');
          t.setAttribute('aria-label', t.dataset.num);
        }
      }
      c.streak = 0;
      if (state.mode === 'daily') {
        c.level = Math.max(4, c.level - 1);
        scheduleAux(() => {
          if (state.view === 'test' && state.phase === 'chimp') nextChimpRound();
        }, 520);
      } else {
        c.lives--;
        renderChimpLives();
        if (c.lives <= 0) {
          scheduleAux(() => finishSoloChimp(), 520);
        } else {
          scheduleAux(() => {
            if (state.view === 'test' && state.phase === 'chimp') nextChimpRound();
          }, 620);
        }
      }
    }
  }

  function finishSoloChimp() {
    state.soloOver = true;
    stopAllTimers();
    el('chimpGrid').hidden = true;
    el('chimpSoloOver').hidden = false;
    el('chimpOverLevel').textContent = state.chimp.maxCleared ? `Lv ${state.chimp.maxCleared}` : '--';
    el('chimpOverMeta').textContent = tr('chimpOverSummary', {
      rounds: state.chimp.clearedRounds,
      best: data.best.chimpLevel || '--'
    });
    renderHome();
  }
  el('chimpRetryBtn').onclick = () => startSolo('chimp');
  el('chimpBackBtn').onclick = () => { stopAllTimers(); state.soloOver = false; showView('home'); renderHome(); };

  // ===== REACTION TIME =====
  function renderReactionDots() {
    const wrap = el('reactionDots');
    wrap.replaceChildren();
    for (const ms of state.reaction.trials) {
      const p = document.createElement('span');
      p.className = 'trial-pill';
      p.textContent = `${ms} ms`;
      wrap.append(p);
    }
  }

  function setReactionVisual(status, mainText, subText = '') {
    const pad = el('reactionPad');
    pad.className = 'reaction-pad state-' + status;
    el('reactionMain').textContent = mainText;
    el('reactionSub').textContent = subText;
    const icon = el('reactionIcon');
    icon.replaceChildren();
    const svg = makeSvg('svg', { viewBox: '0 0 24 24' });
    if (status === 'prep') {
      svg.append(makeSvg('circle', { cx: 12, cy: 12, r: 8, stroke: 'currentColor', 'stroke-width': 2, 'stroke-dasharray': '4 3', fill: 'none' }));
    } else if (status === 'wait') {
      svg.append(makeSvg('circle', { cx: 12, cy: 12, r: 8, stroke: 'currentColor', 'stroke-width': 2, fill: 'none' }));
    } else if (status === 'go') {
      svg.append(makeSvg('circle', { cx: 12, cy: 12, r: 8, fill: 'currentColor', stroke: 'none' }));
    } else if (status === 'early') {
      svg.append(makeSvg('path', { d: 'M12 8v5M12 16h.01M10.3 3.9 2.3 18a2 2 0 0 0 1.7 3h16a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', stroke: 'currentColor', fill: 'none', 'stroke-width': 2 }));
    } else {
      svg.append(makeSvg('path', { d: 'm5 13 4 4L19 7', stroke: 'currentColor', fill: 'none', 'stroke-width': 2.4 }));
    }
    icon.append(svg);
  }

  function beginReactionTrial() {
    const r = state.reaction;
    r.status = 'wait';
    setReactionVisual('wait', tr('rtWait'), tr('rtWaitSub'));
    const delay = state.mode === 'daily'
      ? 1100 + Math.random() * 1400
      : 1200 + Math.random() * 2000;
    scheduleAux(() => {
      if (state.view !== 'test' || state.phase !== 'reaction' || state.soloOver) return;
      r.status = 'go';
      r.goAt = performance.now();
      playTone('go');
      setReactionVisual('go', tr('rtGo'), tr('rtGoSub'));
    }, delay);
  }

  function handleReactionTap() {
    const r = state.reaction;
    if (state.soloOver || state.phase !== 'reaction') return;
    if (r.status === 'wait') {
      for (const id of state.auxTimers) clearTimeout(id);
      state.auxTimers.clear();
      r.falseStarts++;
      r.status = 'early';
      playTone('bad');
      setReactionVisual('early', tr('rtEarly'), tr('rtEarlySub'));
      scheduleAux(() => {
        if (state.view === 'test' && state.phase === 'reaction') beginReactionTrial();
      }, 700);
    } else if (r.status === 'go') {
      const ms = Math.max(80, Math.round(performance.now() - r.goAt));
      r.trials.push(ms);
      r.status = 'result';
      playTone('ok');
      if (!data.best.reactionMs || ms < data.best.reactionMs) {
        data.best.reactionMs = ms;
        saveData();
      }
      setReactionVisual('result', `${ms} ms`, tr('rtNext'));
      renderReactionDots();
      el('stageStat').textContent = `${r.trials.length}/${r.targetTrials}`;
      scheduleAux(() => {
        if (state.view !== 'test' || state.phase !== 'reaction') return;
        if (r.trials.length >= r.targetTrials) {
          if (state.mode === 'daily') enterDailyPhase('flanker');
          else finishSoloReaction();
        } else {
          beginReactionTrial();
        }
      }, 680);
    }
  }
  el('reactionPad').addEventListener('pointerdown', ev => {
    ev.preventDefault();
    handleReactionTap();
  });

  function finishSoloReaction() {
    state.soloOver = true;
    stopAllTimers();
    const med = Math.round(median(state.reaction.trials));
    const best = state.reaction.trials.length ? Math.min(...state.reaction.trials) : 0;
    el('reactionPad').hidden = true;
    el('reactionSoloOver').hidden = false;
    el('reactionOverMs').textContent = `${med} ms`;
    el('reactionOverMeta').textContent = tr('rtOverSummary', {
      best,
      early: state.reaction.falseStarts
    });
    renderHome();
  }
  el('reactionRetryBtn').onclick = () => startSolo('reaction');
  el('reactionBackBtn').onclick = () => { stopAllTimers(); state.soloOver = false; showView('home'); renderHome(); };

  // ===== FLANKER INHIBITION =====
  function renderArrowSvg(dir) {
    const svg = makeSvg('svg', { viewBox: '0 0 24 24' });
    svg.append(makeSvg('path', {
      d: dir === 'L' ? 'M19 12H5M11 18l-6-6 6-6' : 'M5 12h14M13 6l6 6-6 6',
      stroke: 'currentColor', fill: 'none', 'stroke-width': 2.5,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round'
    }));
    return svg;
  }

  function nextFlankerTrial() {
    const f = state.flanker;
    f.locked = false;
    f.centerDir = Math.random() < 0.5 ? 'L' : 'R';
    f.congruent = Math.random() < 0.4; // 60% incongruent for sharper signal
    const flankDir = f.congruent ? f.centerDir : (f.centerDir === 'L' ? 'R' : 'L');
    const row = el('flankerArrows');
    row.replaceChildren();
    for (let i = 0; i < 5; i++) {
      const span = document.createElement('span');
      span.className = 'flanker-arrow' + (i === 2 ? ' center' : '');
      span.append(renderArrowSvg(i === 2 ? f.centerDir : flankDir));
      row.append(span);
    }
    el('flankerFeedback').textContent = '';
    el('flankerFeedback').className = 'flanker-feedback';
    f.stimAt = performance.now();
  }

  function handleFlankerAnswer(dir) {
    const f = state.flanker;
    if (f.locked || state.soloOver || state.phase !== 'flanker') return;
    f.locked = true;
    const rt = Math.round(performance.now() - f.stimAt);
    const ok = dir === f.centerDir;
    f.total++;
    const fb = el('flankerFeedback');
    if (ok) {
      f.correct++;
      playTone('ok');
      if (f.congruent) f.congruentMs.push(rt);
      else f.incongruentMs.push(rt);
      fb.textContent = `${rt} ms`;
      fb.className = 'flanker-feedback ok';
    } else {
      playTone('bad');
      fb.textContent = tr('flankerMiss');
      fb.className = 'flanker-feedback bad';
    }
    el('stageStat').textContent = state.mode === 'daily'
      ? `${f.correct}/${f.total}`
      : `${f.total}/${f.targetTrials}`;
    scheduleAux(() => {
      if (state.view !== 'test' || state.phase !== 'flanker') return;
      if (state.mode === 'flanker' && f.total >= f.targetTrials) finishSoloFlanker();
      else nextFlankerTrial();
    }, 220);
  }
  el('flankerLeft').addEventListener('pointerdown', ev => { ev.preventDefault(); handleFlankerAnswer('L'); });
  el('flankerRight').addEventListener('pointerdown', ev => { ev.preventDefault(); handleFlankerAnswer('R'); });

  function finishSoloFlanker() {
    state.soloOver = true;
    stopAllTimers();
    const f = state.flanker;
    const acc = f.total ? Math.round((f.correct / f.total) * 100) : 0;
    const cMs = Math.round(mean(f.congruentMs));
    const iMs = Math.round(mean(f.incongruentMs));
    const cost = cMs && iMs ? iMs - cMs : 0;
    if (f.total >= 10 && acc > data.best.flankerAcc) {
      data.best.flankerAcc = acc;
      saveData();
    }
    el('flankerArrows').parentElement.hidden = true;
    el('flankerLeft').parentElement.hidden = true;
    el('flankerSoloOver').hidden = false;
    el('flankerOverAcc').textContent = `${acc}%`;
    el('flankerOverMeta').textContent = tr('flankerOverSummary', {
      ms: iMs || cMs || 0,
      cost: cost >= 0 ? `+${cost}` : String(cost)
    });
    renderHome();
  }
  el('flankerRetryBtn').onclick = () => startSolo('flanker');
  el('flankerBackBtn').onclick = () => { stopAllTimers(); state.soloOver = false; showView('home'); renderHome(); };

  // ===== DAILY FINISH & RESULT =====
  function finishDaily() {
    stopAllTimers();
    const c = state.chimp;
    const r = state.reaction;
    const f = state.flanker;

    const chimpValid = c.clearedRounds > 0;
    const reactionValid = r.trials.length > 0;
    const flankerValid = f.total > 0;
    const incomplete = (!chimpValid && c.taps === 0) || !reactionValid || !flankerValid;

    const chimpMax = c.maxCleared || (c.clearedRounds ? 4 : 0);
    const chimpScore = scoreChimp(chimpMax, c.clearedRounds);
    const rtMed = Math.round(median(r.trials));
    const reactionScore = scoreReaction(rtMed, r.falseStarts);
    const flAcc = f.total ? Math.round((f.correct / f.total) * 100) : 0;
    const flCong = Math.round(mean(f.congruentMs));
    const flIncong = Math.round(mean(f.incongruentMs));
    const flCost = flCong && flIncong ? flIncong - flCong : 0;
    const flankerScore = scoreFlanker(flAcc, flIncong || flCong, f.total);
    const index = incomplete ? 0 : Math.round(chimpScore * 0.35 + reactionScore * 0.35 + flankerScore * 0.30);

    const entry = {
      ts: Date.now(),
      anchor: data.prefs.anchor,
      index,
      chimpLevel: chimpMax,
      chimpScore,
      reactionMs: rtMed,
      reactionScore,
      flankerAcc: flAcc,
      flankerMs: flIncong || flCong,
      flankerCost: flCost,
      flankerScore
    };

    if (incomplete) {
      state.lastResult = {
        entry,
        incomplete: true,
        valid: { chimp: chimpValid || c.taps > 0, reaction: reactionValid, flanker: flankerValid },
        isNewBest: false,
        prevAnchorAvg: null
      };
      renderResult(state.lastResult);
      showView('result');
      return;
    }

    const isNewBest = index > data.best.dailyIndex && data.history.length > 0;
    if (index > data.best.dailyIndex) data.best.dailyIndex = index;
    if (chimpMax > data.best.chimpLevel) data.best.chimpLevel = chimpMax;
    if (rtMed && (!data.best.reactionMs || rtMed < data.best.reactionMs)) data.best.reactionMs = rtMed;
    if (f.total >= 5 && flAcc > data.best.flankerAcc) data.best.flankerAcc = flAcc;

    const sameAnchorPrev = data.history.filter(e => e.anchor === entry.anchor);
    data.history.push(entry);
    if (data.history.length > MAX_HISTORY) data.history = data.history.slice(-MAX_HISTORY);
    saveData();

    state.lastResult = {
      entry,
      incomplete: false,
      valid: { chimp: true, reaction: true, flanker: true },
      isNewBest,
      prevAnchorAvg: sameAnchorPrev.length ? Math.round(mean(sameAnchorPrev.map(e => e.index))) : null
    };
    renderResult(state.lastResult);
    showView('result');
  }

  function renderResult(res) {
    const { entry, incomplete, valid, isNewBest, prevAnchorAvg } = res;
    el('resultAnchorTag').textContent = anchorLabel(entry.anchor);
    el('resultPbBadge').hidden = incomplete || !isNewBest;
    el('resultShare').disabled = Boolean(incomplete);
    if (incomplete) {
      el('resultScore').textContent = '--';
      el('resultTier').textContent = tr('incompleteTitle');
      el('resultCompare').textContent = tr('incompleteDesc');
    } else {
      el('resultScore').textContent = String(entry.index);
      el('resultTier').textContent = tr(tierKey(entry.index));
      if (prevAnchorAvg !== null) {
        const diff = entry.index - prevAnchorAvg;
        const sign = diff > 0 ? '+' : '';
        el('resultCompare').textContent = tr('compareAnchor', {
          anchor: anchorLabel(entry.anchor),
          avg: prevAnchorAvg,
          diff: `${sign}${diff}`
        });
      } else {
        el('resultCompare').textContent = tr('firstAnchorNote');
      }
    }

    const vChimp = !incomplete || valid?.chimp;
    const vReaction = !incomplete || valid?.reaction;
    const vFlanker = !incomplete || valid?.flanker;

    el('resChimpVal').textContent = vChimp && entry.chimpLevel ? `Lv ${entry.chimpLevel}` : '--';
    el('resChimpSub').textContent = vChimp ? `${entry.chimpScore}/100` : tr('incompletePhase');
    el('resReactionVal').textContent = vReaction && entry.reactionMs ? `${entry.reactionMs} ms` : '--';
    el('resReactionSub').textContent = vReaction && entry.reactionMs ? `${entry.reactionScore}/100` : tr('incompletePhase');
    el('resFlankerVal').textContent = vFlanker ? `${entry.flankerAcc}%` : '--';
    if (!vFlanker) {
      el('resFlankerSub').textContent = tr('incompletePhase');
    } else if (entry.flankerMs > 0) {
      const costSign = entry.flankerCost >= 0 ? '+' : '';
      el('resFlankerSub').textContent = `${entry.flankerScore}/100 · ${costSign}${entry.flankerCost}ms`;
    } else {
      el('resFlankerSub').textContent = `${entry.flankerScore}/100`;
    }
  }

  el('resultShare').onclick = () => doShare(state.lastResult?.entry || null);
  el('resultHome').onclick = () => { showView('home'); renderHome(); };
  el('resultRetry').onclick = () => startDaily();

  // Export & safe two-step Clear with Undo
  el('exportData').onclick = () => {
    try {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.setAttribute('href', url);
      a.download = 'brain-pulse-data.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(tr('exported'));
    } catch {
      showToast(tr('copyFailed'));
    }
  };

  el('clearData').onclick = () => {
    const btn = el('clearData');
    if (!clearArmTimer) {
      btn.classList.add('armed');
      btn.textContent = tr('clearConfirm');
      clearArmTimer = setTimeout(() => {
        clearArmTimer = 0;
        btn.classList.remove('armed');
        btn.textContent = tr('clearHistory');
      }, 4000);
      return;
    }
    clearTimeout(clearArmTimer);
    clearArmTimer = 0;
    btn.classList.remove('armed');
    btn.textContent = tr('clearHistory');
    lastClearedSnapshot = JSON.stringify(data);
    data = createEmptyData();
    saveData();
    renderHome();
    showToast(tr('cleared'), tr('undo'), () => {
      if (!lastClearedSnapshot) return;
      try {
        data = JSON.parse(lastClearedSnapshot);
        saveData();
        renderHome();
      } catch {}
      lastClearedSnapshot = null;
    });
  };

  // Init
  el('progressBar').style.width = '0%';
  translate();
})();

;(() => {
  const b = typeof document !== 'undefined' && document.getElementById('helpShareApp');
  if (!b || b.dataset.boundShareApp) return;
  b.dataset.boundShareApp = '1';
  const L = {en:'Share this app','zh-TW':'分享這個 App','zh-CN':'分享这个 App',ja:'このアプリを共有',ko:'이 앱 공유하기',es:'Compartir esta app',pt:'Compartilhar este app',fr:'Partager cette app',de:'Diese App teilen',it:'Condividi questa app',ru:'Поделиться приложением',tr:'Bu uygulamayı paylaş',ar:'شارك هذا التطبيق',hi:'यह ऐप शेयर करें',bn:'এই অ্যাপটি শেয়ার করুন',id:'Bagikan aplikasi ini',vi:'Chia sẻ ứng dụng này',th:'แชร์แอปนี้',da:'Del denne app',fi:'Jaa tämä sovellus',nl:'Deel deze app',no:'Del denne appen',nb:'Del denne appen',pl:'Udostępnij tę aplikację',sv:'Dela den här appen',ms:'Kongsi aplikasi ini',tl:'Ibahagi ang app na ito',fil:'Ibahagi ang app na ito'};
  const syncLabel = () => {
    const lang = (document.documentElement.lang || 'en').trim();
    b.textContent = L[lang] || L[lang.split('-')[0]] || L.en;
  };
  syncLabel();
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(syncLabel).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }
  b.addEventListener('click', async () => {
    const u = (location.protocol === 'http:' || location.protocol === 'https:') ? (location.origin + location.pathname) : location.href;
    const title = document.title || '';
    try {
      if (navigator.share) { await navigator.share({ title, url: u }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(u); } catch { window.prompt('URL', u); }
  });
})();
