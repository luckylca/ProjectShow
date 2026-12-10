// Node.js 22+ and installed Chrome. No npm dependencies.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { promises as fs, createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve, sep, extname } from 'node:path';

const root = import.meta.dirname;
const scratch = await fs.mkdtemp(join(tmpdir(), 'projectshow-swiss-'));
const output = process.env.SCREENSHOT_DIR || join(scratch, 'screenshots');
const downloads = join(scratch, 'downloads');
await Promise.all([fs.mkdir(output, { recursive: true }), fs.mkdir(downloads)]);
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.mp4': 'video/mp4', '.md': 'text/markdown; charset=utf-8' };
const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/\/$/, '/index.html'));
    if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    const stat = await fs.stat(path);
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
    const headers = { 'Content-Type': mime[extname(path)] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 };
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(path, { start, end }).pipe(res);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/`;
const chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-extensions', '--no-first-run',
  '--disable-background-networking', '--remote-debugging-port=0', '--remote-allow-origins=*',
  '--user-data-dir=' + join(scratch, 'profile'), '--window-size=1440,1000', base
], { stdio: 'ignore', windowsHide: true });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws, seq = 0;
const pending = new Map();
const errors = [];
function check(ok, label) { assert.ok(ok, label); console.log('PASS', label); }
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
  return response.result?.value;
}
async function until(fn, label) {
  for (let i = 0; i < 80; i++) { if (await fn()) return; await delay(100); }
  throw new Error('Timed out: ' + label);
}
async function go(page) {
  await send('Page.navigate', { url: base + page });
  await until(() => evaluate(`location.href === ${JSON.stringify(base + page)} && document.readyState !== 'loading' && document.documentElement.classList.contains('js-ready')`), 'page ready: ' + page);
}
async function viewport(width, height) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await delay(100);
}
async function click(selector) {
  const box = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({block:'center',behavior:'instant'}); const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...box });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...box });
}
async function key(key, code = key) {
  const windowsVirtualKeyCode = { Escape: 27, Tab: 9, Enter: 13 }[key] || 0;
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode });
}
async function screenshot(name, full = true) {
  await evaluate("document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))");
  const { cssContentSize } = await send('Page.getLayoutMetrics');
  const params = { format: 'png', captureBeyondViewport: full };
  if (full) params.clip = { x: 0, y: 0, width: cssContentSize.width, height: cssContentSize.height, scale: 1 };
  const result = await send('Page.captureScreenshot', params);
  const path = join(output, name);
  await fs.writeFile(path, Buffer.from(result.data, 'base64'));
  console.log('SCREENSHOT', path);
}
try {
  let port;
  await until(async () => {
    try { port = Number((await fs.readFile(join(scratch, 'profile', 'DevToolsActivePort'), 'utf8')).split('\n')[0]); return !!port; }
    catch { if (chrome.exitCode !== null) throw new Error('Chrome exited'); return false; }
  }, 'Chrome startup');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', event => {
    const msg = JSON.parse(event.data);
    const call = pending.get(msg.id);
    if (call) { clearTimeout(call.timer); pending.delete(msg.id); if (msg.error) call.reject(new Error(JSON.stringify(msg.error))); else call.resolve(msg.result); }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text);
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await go('index.html');
  await viewport(1440, 1000);
  check(await evaluate("document.querySelectorAll('.project-row').length === 5 && document.querySelectorAll('.document-row').length === 2"), 'five real projects and two converted documents render');
  for (const [filter, expected] of [['embedded', 2], ['robotics', 3], ['vision', 1], ['embodied', 1], ['all', 5]]) {
    await click(`[data-filter-group="projects"] [data-filter="${filter}"]`);
    check(await evaluate(`document.querySelectorAll('.project-row:not([hidden])').length === ${expected} && document.getElementById('project-count').textContent.startsWith('${String(expected).padStart(2,'0')}')`), `project filter ${filter} updates rows and count`);
  }
  await click('[data-filter-group="documents"] [data-filter="MD"]');
  check(await evaluate("document.querySelectorAll('.document-row:not([hidden])').length === 2"), 'document format filter retains both Markdown notes');
  await evaluate("scrollTo({top:0,behavior:'instant'})");
  await screenshot('portfolio-desktop.png');

  for (let id = 1; id <= 2; id++) {
    await click(`[data-document="${id}"]`);
    const reader = id === 1 ? 'proxy-recap' : 'pi05-robotwin';
    check(await evaluate(`document.querySelector('dialog').open && document.getElementById('preview-project').getAttribute('href').endsWith('docs/${reader}.html') && document.getElementById('preview-download').hasAttribute('download')`), `document ${id} opens with correct reading and download links`);
    check(await evaluate("document.activeElement.closest('dialog') !== null"), 'native dialog moves focus inside');
    if (id === 1) {
      for (let tab = 0; tab < 5; tab++) {
        await key('Tab');
        check(await evaluate("document.activeElement === document.body || document.activeElement.closest('dialog') !== null"), 'Tab cannot reach background controls while modal is open');
      }
      await screenshot('portfolio-document-preview.png', false);
      await click('#preview-download');
      await until(async () => (await fs.readdir(downloads)).some(f => f.endsWith('.md')), 'Markdown download');
      const downloaded = (await fs.readdir(downloads)).find(f => f.endsWith('.md'));
      check((await fs.readFile(join(downloads, downloaded))).equals(await fs.readFile(join(root, 'docs', 'proxy-recap.md'))), 'downloaded Markdown exactly matches converted document');
    }
    await key('Escape');
    await until(() => evaluate("!document.querySelector('dialog').open"), 'Escape closes modal');
    check(await evaluate(`document.activeElement.dataset.document === '${id}'`), 'closing dialog restores trigger focus');
  }
  await click('[data-document="2"]');
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, x: 5, y: 5 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, x: 5, y: 5 });
  check(await evaluate("!document.querySelector('dialog').open"), 'backdrop click dismisses dialog');

  for (const width of [320, 375, 390, 680, 768, 1024, 1440]) {
    await viewport(width, width < 500 ? 844 : 1000);
    check(await evaluate('document.documentElement.scrollWidth <= innerWidth'), `homepage has no horizontal overflow at ${width}px`);
  }
  await viewport(390, 844);
  await evaluate("scrollTo({top:0,behavior:'instant'})");
  await screenshot('portfolio-mobile.png');
  await click('.project-row[href="project2.html"]');
  await until(() => evaluate("location.pathname.endsWith('project2.html') && document.querySelector('.detail-hero') !== null"), 'project link navigation');
  check(true, 'project index link navigates to actual detail page');

  for (let id = 1; id <= 5; id++) {
    await go(`project${id}.html`);
    await until(() => evaluate("[...document.querySelectorAll('video')].every(v=>v.readyState >= 1 && !v.error)"), `project ${id} video metadata`);
    await evaluate("Promise.all([...document.querySelectorAll('video')].map(async v=>{ v.muted=true; await v.play(); }))");
    await until(() => evaluate("[...document.querySelectorAll('video')].every(v=>v.currentTime > 0 && !v.error)"), `project ${id} actual video playback`);
    await evaluate("document.querySelectorAll('video').forEach(v=>{v.pause();v.currentTime=0;})");
    check(true, `project ${id} videos decode and play successfully`);
    for (const width of [320, 390, 768, 1440]) {
      await viewport(width, width < 500 ? 844 : 1000);
      check(await evaluate('document.documentElement.scrollWidth <= innerWidth'), `project ${id} has no horizontal overflow at ${width}px`);
    }
    check(await evaluate("[...document.querySelectorAll('video')].every(v=>v.controls && v.hasAttribute('playsinline'))"), `project ${id} retains playable native video controls`);
    check(await evaluate(`document.querySelector('.next-project').getAttribute('href') === 'project${id % 5 + 1}.html'`), `project ${id} links to next project`);
    if (id === 2) await screenshot('portfolio-project-desktop.png');
    if (id === 1) {
      await viewport(390, 844);
      await screenshot('portfolio-project-mobile.png');
      await evaluate("scrollTo({top:500,behavior:'instant'})");
      await until(() => evaluate("!document.querySelector('.back-top').hidden"), 'back-to-top visible');
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await click('.back-top');
      await until(() => evaluate('scrollY === 0'), 'back-to-top');
      check(await evaluate("getComputedStyle(document.documentElement).scrollBehavior === 'auto'"), 'reduced-motion preference respected');
    }
  }
  await go('index.html');
  await send('Emulation.setScriptExecutionDisabled', { value: true });
  await send('Page.reload');
  await until(() => evaluate("document.readyState === 'complete' && !document.documentElement.classList.contains('js-ready')"), 'no-JavaScript reload');
  check(await evaluate("[...document.querySelectorAll('.no-js-download')].every(a=>getComputedStyle(a).display!=='none') && document.querySelectorAll('.project-row:not([hidden])').length===5"), 'no-JavaScript fallback exposes all projects and original downloads');
  check(errors.length === 0, 'no browser JavaScript exceptions: ' + errors.join(', '));
  console.log('All Swiss portfolio browser checks passed.');
} finally {
  if (ws) ws.close();
  chrome.kill();
  server.closeAllConnections();
  server.close();
}
