/** Garage integration smoke test over CDP against the dev server. */
const CDP_PORT = Number(process.env.CDP_PORT ?? 9222);
const GAME_URL = process.env.GAME_URL ?? 'http://localhost:3000/';
const OUT = process.env.OUT ?? '/tmp/opencode/nd-shots3';
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, extra?: unknown): void => {
  if (ok) {
    pass++;
    console.log(`  ok  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name}`, extra === undefined ? '' : JSON.stringify(extra));
  }
};

const version = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).json()) as {
  webSocketDebuggerUrl: string;
};
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise<void>((res, rej) => { ws.onopen = () => res(); ws.onerror = () => rej(new Error('ws')); });

let msgId = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
const errors: string[] = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(String(ev.data));
  if (msg.id !== undefined) {
    const p = pending.get(msg.id);
    if (p) { pending.delete(msg.id); msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result); }
  } else if (msg.method === 'Runtime.exceptionThrown') {
    errors.push(JSON.stringify(msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text));
  } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    errors.push(msg.params.args?.map((a: any) => a.value ?? a.description).join(' '));
  }
};
const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string) =>
  new Promise<any>((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const s = (m: string, p: Record<string, unknown> = {}) => send(m, p, sessionId);
const evalJs = async (expression: string) => {
  const r = await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails));
  return r.result?.value;
};
const shot = async (name: string) => {
  const r = await s('Page.captureScreenshot', { format: 'png' });
  await Bun.write(`${OUT}/${name}.png`, Buffer.from(r.data, 'base64'));
};

await s('Page.enable');
await s('Runtime.enable');
await s('Emulation.setDeviceMetricsOverride', { width: 520, height: 900, deviceScaleFactor: 2, mobile: false });

await s('Page.navigate', { url: GAME_URL });
await sleep(1000);
// Deterministic starting state.
await evalJs(`localStorage.clear()`);
await s('Page.navigate', { url: GAME_URL });
await sleep(1000);

// --- open garage from menu
await evalJs(`document.querySelector('#btn-garage').click()`);
await sleep(300);
check('garage visible', await evalJs(`document.querySelector('#garage').classList.contains('visible')`));
check('starter shown first', (await evalJs(`document.querySelector('#garage-name').textContent`)) === 'Street Runner');
check('starter SELECTED', (await evalJs(`document.querySelector('#garage-status').textContent`)) === 'SELECTED');
check('action disabled when selected', await evalJs(`document.querySelector('#garage-action').disabled`));

// --- browse to a locked vehicle
await evalJs(`document.querySelector('#garage-next').click()`);
await sleep(200);
check('next vehicle is Neon GT', (await evalJs(`document.querySelector('#garage-name').textContent`)) === 'Neon GT');
check('locked status shows price', (await evalJs(`document.querySelector('#garage-status').textContent`)).includes('500'));
check('poor styling when unaffordable', await evalJs(`document.querySelector('#garage-status').className.includes('poor')`));

// --- failed purchase must not deduct
await shot('garage-locked');
await evalJs(`document.querySelector('#garage-action').click()`);
await sleep(300);
check('insufficient-credits feedback', (await evalJs(`document.querySelector('#garage-feedback').textContent`)).includes('Not enough credits'));
check('balance untouched', (await evalJs(`window.__neonDrift.credits`)) === 0);
check('not owned after failed purchase', !(await evalJs(`window.__neonDrift.ownedVehicles.includes('neon-gt')`)));

// --- grant credits via the live save reference, then purchase
await evalJs(`window.__neonDrift.saveData.credits = 600`);
await evalJs(`document.querySelector('#garage-action').click()`);
await sleep(400);
check('credits deducted', (await evalJs(`window.__neonDrift.credits`)) === 100);
check('vehicle owned', await evalJs(`window.__neonDrift.ownedVehicles.includes('neon-gt')`));
check('purchased car auto-selected', (await evalJs(`window.__neonDrift.selectedVehicle`)) === 'neon-gt');
check('action now Selected+disabled', (await evalJs(`document.querySelector('#garage-action').textContent`)) === 'Selected' && (await evalJs(`document.querySelector('#garage-action').disabled`)));
await shot('garage-selected');

// --- Escape closes garage back to menu
await evalJs(`document.querySelector('#garage-back').click()`);
await sleep(200);
check('back returns to menu', await evalJs(`document.querySelector('#menu').classList.contains('visible') && !document.querySelector('#garage').classList.contains('visible')`));
check('menu credits updated', (await evalJs(`document.querySelector('#menu-credits').textContent`)).includes('100'));

// --- Escape key also works; Space must not leak into the game
await evalJs(`document.querySelector('#btn-garage').click()`);
await sleep(200);
await s('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await s('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await sleep(200);
check('Escape closes garage', await evalJs(`!document.querySelector('#garage').classList.contains('visible')`));
await evalJs(`document.querySelector('#btn-garage').click()`);
await sleep(200);
await s('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await s('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await sleep(300);
check('Space ignored while garage open', (await evalJs(`window.__neonDrift.state`)) === 'menu');
await evalJs(`document.querySelector('#garage-back').click()`);
await sleep(200);

// --- persistence across reload
await s('Page.navigate', { url: GAME_URL });
await sleep(1000);
check('credits persisted', (await evalJs(`window.__neonDrift.credits`)) === 100);
check('selection persisted', (await evalJs(`window.__neonDrift.selectedVehicle`)) === 'neon-gt');
await evalJs(`document.querySelector('#btn-garage').click()`);
await sleep(300);
check('garage opens on selected vehicle', (await evalJs(`document.querySelector('#garage-name').textContent`)) === 'Neon GT');
check('persisted vehicle SELECTED', (await evalJs(`document.querySelector('#garage-status').textContent`)) === 'SELECTED');
await evalJs(`document.querySelector('#garage-back').click()`);

// --- pause screen: audio button + menu button
await evalJs(`window.__neonDrift.start()`);
await sleep(400);
await evalJs(`window.__neonDrift.state === 'playing'`);
await s('Input.dispatchKeyEvent', { type: 'keyDown', key: 'p', code: 'KeyP', windowsVirtualKeyCode: 80 });
await s('Input.dispatchKeyEvent', { type: 'keyUp', key: 'p', code: 'KeyP', windowsVirtualKeyCode: 80 });
await sleep(200);
check('paused overlay', await evalJs(`document.querySelector('#paused').classList.contains('visible')`));
await evalJs(`document.querySelector('#btn-audio-pause').click()`);
await sleep(200);
check('audio overlay from pause', await evalJs(`document.querySelector('#audio').classList.contains('visible')`));
await evalJs(`document.querySelector('#audio-back').click()`);
await sleep(200);
check('audio back returns to pause', await evalJs(`document.querySelector('#paused').classList.contains('visible')`));
await evalJs(`document.querySelector('#btn-menu-pause').click()`);
await sleep(200);
check('menu from pause', await evalJs(`document.querySelector('#menu').classList.contains('visible')`));

check('no console/page errors', errors.length === 0, errors);

console.log(`\n${pass} passed, ${fail} failed`);
ws.close();
process.exit(fail === 0 ? 0 : 1);