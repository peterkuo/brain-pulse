// Lightweight Brain Pulse smoke test (zero external deps, uses Node WebSocket + Edge/Chrome CDP).
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isAllowedPreviewFile } from './preview.mjs';

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml'
};

function findBrowser() {
  const list = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ];
  return list.find(p => existsSync(p)) || null;
}

function serve(root) {
  return new Promise(res => {
    const server = createServer((req, resHttp) => {
      const p = new URL(req.url, 'http://127.0.0.1').pathname;
      const f = p === '/' ? 'index.html' : p.slice(1);
      if (!isAllowedPreviewFile(f)) { resHttp.writeHead(404).end(); return; }
      try {
        const data = readFileSync(resolve(root, f));
        resHttp.writeHead(200, { 'Content-Type': types[extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        resHttp.end(data);
      } catch { resHttp.writeHead(404).end(); }
    });
    server.listen(0, '127.0.0.1', () => res({ server, url: `http://127.0.0.1:${server.address().port}/` }));
  });
}

async function run() {
  const browserPath = findBrowser();
  if (!browserPath) { console.log('SKIP smoke: no Chromium browser found'); return; }
  const root = resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const { server, url } = await serve(root);
  const profile = mkdtempSync(resolve(tmpdir(), 'bp-smoke-'));
  const port = 9300 + Math.floor(Math.random() * 400);
  const proc = spawn(browserPath, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'
  ], { stdio: 'ignore' });

  const errors = [];
  let ws;
  try {
    let target;
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/json/list`);
        const list = await r.json();
        target = list.find(t => t.type === 'page');
        if (target?.webSocketDebuggerUrl) break;
      } catch {}
      await new Promise(r => setTimeout(r, 150));
    }
    if (!target) throw Error('CDP endpoint did not start');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0;
    const pending = new Map();
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        const { r, j } = pending.get(m.id);
        pending.delete(m.id);
        m.error ? j(Error(m.error.message)) : r(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') {
        errors.push('pageerror: ' + (m.params.exceptionDetails?.text || 'error'));
      } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        errors.push('console.error: ' + (m.params.args || []).map(a => a.value || a.description).join(' '));
      }
    };
    const send = (method, params = {}) => new Promise((r, j) => {
      const mid = ++id;
      pending.set(mid, { r, j });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
    const ev = async expr => {
      const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (res.exceptionDetails) throw Error(res.exceptionDetails.text);
      return res.result?.value;
    };

    await send('Runtime.enable');
    await send('Page.enable');

    // 1. Desktop 1280x800 & Mobile 390x844 RWD + core flows
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url });
    await new Promise(r => setTimeout(r, 400));
    const deskCheck = await ev(`({
      title: document.title,
      ver: document.getElementById('version')?.textContent,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      cta: Boolean(document.getElementById('startDaily'))
    })`);
    if (!/^v\d{3}/.test(deskCheck.ver || '') || deskCheck.overflow || !deskCheck.cta) {
      errors.push('desktop check failed: ' + JSON.stringify(deskCheck));
    }

    // Seed sample history via localStorage and reload to verify chart + persistence
    await ev(`localStorage.setItem('brain-pulse.data', JSON.stringify({
      schemaVersion: 1,
      prefs: { anchor: 'post-coffee', chimpMode: 'classic', sound: false, rangeDays: 30 },
      best: { chimpLevel: 7, chimpStreak: 4, reactionMs: 228, flankerAcc: 95, dailyIndex: 84 },
      history: [
        { ts: Date.now() - 86400000 * 3, anchor: 'wake', index: 68, chimpLevel: 5, chimpScore: 60, reactionMs: 295, reactionScore: 69, flankerAcc: 85, flankerMs: 520, flankerCost: 48, flankerScore: 76 },
        { ts: Date.now() - 86400000, anchor: 'pre-coffee', index: 74, chimpLevel: 6, chimpScore: 71, reactionMs: 268, reactionScore: 77, flankerAcc: 90, flankerMs: 490, flankerCost: 42, flankerScore: 75 },
        { ts: Date.now(), anchor: 'post-coffee', index: 84, chimpLevel: 7, chimpScore: 83, reactionMs: 228, reactionScore: 89, flankerAcc: 95, flankerMs: 440, flankerCost: 34, flankerScore: 81 }
      ]
    }))`);
    await send('Page.reload');
    await new Promise(r => setTimeout(r, 350));
    const persisted = await ev(`({
      score: document.getElementById('homeScore')?.textContent,
      pts: document.querySelectorAll('#trendChart circle').length,
      r30: document.getElementById('range30')?.getAttribute('aria-pressed'),
      anchor: document.querySelector('[data-anchor="post-coffee"]')?.getAttribute('aria-pressed'),
      wakeAvg: document.getElementById('avgWakeVal')?.textContent,
      preAvg: document.getElementById('avgPreCoffeeVal')?.textContent,
      postAvg: document.getElementById('avgPostCoffeeVal')?.textContent,
      delta: document.getElementById('coffeeDeltaBadge')?.textContent,
      deltaHidden: document.getElementById('coffeeDeltaBadge')?.hidden
    })`);
    if (persisted.score !== '84' || persisted.pts !== 3 || persisted.r30 !== 'true' || persisted.anchor !== 'true'
      || persisted.wakeAvg !== '68' || persisted.preAvg !== '74' || persisted.postAvg !== '84'
      || persisted.delta !== '+10' || persisted.deltaHidden !== false) {
      errors.push('persistence check failed: ' + JSON.stringify(persisted));
    }

    // 2. Mobile 390x844 + Chimp Rush interaction
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await new Promise(r => setTimeout(r, 200));
    const mobOverflow = await ev(`document.documentElement.scrollWidth > window.innerWidth + 1`);
    if (mobOverflow) errors.push('mobile home overflow');
    await ev(`document.getElementById('practiceChimp').click()`);
    await new Promise(r => setTimeout(r, 200));
    const chimpCheck = await ev(`({
      tiles: document.querySelectorAll('#chimpGrid .chimp-tile').length,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1
    })`);
    if (chimpCheck.tiles !== 4 || chimpCheck.overflow) errors.push('chimp solo failed: ' + JSON.stringify(chimpCheck));
    // Tap tile 1 -> others must become masked
    await ev(`(() => { const t1 = [...document.querySelectorAll('.chimp-tile')].find(b => b.dataset.num === '1'); t1.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, cancelable:true})); })()`);
    await new Promise(r => setTimeout(r, 80));
    const maskedCount = await ev(`document.querySelectorAll('.chimp-tile.masked').length`);
    if (maskedCount !== 3) errors.push('chimp hide-on-1 expected 3 masked tiles, got ' + maskedCount);
    await ev(`document.getElementById('abortSession').click()`);

    // 3. Reaction solo + Flanker solo
    await ev(`document.getElementById('practiceReaction').click()`);
    await new Promise(r => setTimeout(r, 150));
    if (!(await ev(`!document.getElementById('stageReaction').hidden`))) errors.push('reaction stage hidden');
    await ev(`document.getElementById('abortSession').click()`);

    await ev(`document.getElementById('practiceFlanker').click()`);
    await new Promise(r => setTimeout(r, 150));
    const arrowCount = await ev(`document.querySelectorAll('#flankerArrows .flanker-arrow').length`);
    if (arrowCount !== 5) errors.push('flanker expected 5 arrows, got ' + arrowCount);
    await ev(`document.getElementById('flankerRight').dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, cancelable:true}))`);
    await new Promise(r => setTimeout(r, 80));
    const fStat = await ev(`document.getElementById('stageStat').textContent`);
    if (!fStat.startsWith('1/')) errors.push('flanker stat did not advance: ' + fStat);
    await ev(`document.getElementById('abortSession').click()`);

    // 4. Daily 60s flow starts with active timer and progress bar
    await ev(`document.getElementById('startDaily').click()`);
    await new Promise(r => setTimeout(r, 250));
    const dailyTimer = await ev(`document.getElementById('sessionTimer').textContent`);
    if (!/\d+s/.test(dailyTimer)) errors.push('daily timer missing: ' + dailyTimer);
    await ev(`document.getElementById('abortSession').click()`);

    // 5. Offline file:// check
    const offlineUrl = pathToFileURL(resolve(root, 'offline.html')).href;
    await send('Page.navigate', { url: offlineUrl });
    await new Promise(r => setTimeout(r, 250));
    const offlineOk = await ev(`Boolean(document.getElementById('startDaily')) && !document.getElementById('update')`);
    if (!offlineOk) errors.push('offline.html failed check');

    if (errors.length) {
      console.error('FAIL brain-pulse smoke:\n - ' + errors.join('\n - '));
      process.exitCode = 1;
    } else {
      console.log('PASS brain-pulse smoke: desktop 1280x800, mobile 390x844, Chimp/Reaction/Flanker/Daily, localStorage reload, offline file://, 0 console/page errors.');
    }
  } finally {
    try { ws?.close(); } catch {}
    try { proc.kill(); } catch {}
    server.close();
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
  }
}

run();
