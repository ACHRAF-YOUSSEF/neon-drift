/** Procedural audio smoke test over CDP. */
const CDP_PORT = Number(process.env.CDP_PORT ?? 9222);
const GAME_URL = process.env.GAME_URL ?? 'http://localhost:3000/';
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, extra?: unknown): void => {
  if (ok) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}`, extra === undefined ? '' : JSON.stringify(extra)); }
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
    errors.push(String(msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text));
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
const key = async (k: string, code: string, vk: number) => {
  await s('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk });
  await s('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk });
};

await s('Page.enable');
await s('Runtime.enable');
await s('Emulation.setDeviceMetricsOverride', { width: 520, height: 900, deviceScaleFactor: 2, mobile: false });
await s('Page.navigate', { url: GAME_URL });
await sleep(900);
await evalJs(`localStorage.clear()`);
await s('Page.navigate', { url: GAME_URL });
await sleep(900);

// No context before any gesture.
check('no AudioContext before gesture', (await evalJs(`window.__neonDrift.audio.ctx`)) === null);

// Real key gesture creates + resumes it.
await key('Enter', 'Enter', 13);
await sleep(300);
const state = await evalJs(`window.__neonDrift.audio.ctx ? window.__neonDrift.audio.ctx.state : 'none'`);
check('AudioContext created on gesture', state !== 'none' && state !== 'null', state);
check('context running after gesture', state === 'running', state);

// Engine drone exists while playing, stops on pause.
await evalJs(`window.__neonDrift.start()`);
await sleep(500);
check('engine rig running while playing', (await evalJs(`window.__neonDrift.audio.engine !== null`)));
await s('Input.dispatchKeyEvent', { type: 'keyDown', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 });
await sleep(1200);
const freqBoost = await evalJs(`window.__neonDrift.audio.engine.osc.frequency.value`);
await s('Input.dispatchKeyEvent', { type: 'keyUp', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 });
await sleep(1800);
const freqIdle = await evalJs(`window.__neonDrift.audio.engine.osc.frequency.value`);
check('engine pitch reacts to speed', freqBoost > freqIdle, { freqBoost, freqIdle });
await key('p', 'KeyP', 80);
await sleep(300);
check('engine stopped on pause', (await evalJs(`window.__neonDrift.audio.engine === null`)));
await evalJs(`window.__neonDrift.resume()`);
await sleep(300);
check('engine restarts on resume', (await evalJs(`window.__neonDrift.audio.engine !== null`)));

// One-shots never throw, even while muted.
const playOk = await evalJs(`(() => { try { const a = window.__neonDrift.audio; for (const n of ['click','startup','orb','collision','boost','purchase','unlock','error','gameover','pause']) a.play(n); return true; } catch { return false; } })()`);
check('all one-shots fire without throwing', playOk);

// Settings panel: mute toggle persists to the save.
await key('p', 'KeyP', 80);
await sleep(200);
await evalJs(`document.querySelector('#btn-audio-pause').click()`);
await sleep(200);
await evalJs(`document.querySelector('#tg-mute').click()`);
await sleep(150);
check('mute persisted in save', (await evalJs(`window.__neonDrift.saveData.audio.muted`)) === true);
check('mute persisted to localStorage', String(await evalJs(`JSON.parse(localStorage.getItem('neon-drift-save-v2')).audio.muted`)) === 'true');
check('toggle UI reflects mute', (await evalJs(`document.querySelector('#tg-mute').getAttribute('aria-checked')`)) === 'true');
await evalJs(`document.querySelector('#tg-mute').click()`);
await sleep(150);
check('toggle UI reflects unmute', (await evalJs(`document.querySelector('#tg-mute').getAttribute('aria-checked')`)) === 'false');

// Master slider persists.
await evalJs(`(() => { const el = document.querySelector('#vol-master'); el.value = '35'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await sleep(150);
check('master volume persisted', Math.abs((await evalJs(`window.__neonDrift.saveData.audio.master`)) - 0.35) < 1e-9);

await evalJs(`document.querySelector('#audio-back').click()`);
await sleep(150);
await evalJs(`window.__neonDrift.resume()`);
await sleep(500);
check('engine running before toggle test', (await evalJs(`window.__neonDrift.audio.engine !== null`)));

// Engine toggle off keeps the drone silent live.
await key('p', 'KeyP', 80);
await sleep(200);
await evalJs(`document.querySelector('#btn-audio-pause').click()`);
await sleep(200);
await evalJs(`document.querySelector('#tg-engine').click()`);
await sleep(150);
check('engine toggle UI off', (await evalJs(`document.querySelector('#tg-engine').getAttribute('aria-checked')`)) === 'false');
await evalJs(`document.querySelector('#audio-back').click()`);
await sleep(150);
await evalJs(`window.__neonDrift.resume()`);
await sleep(500);
check('engine stays off after toggle', (await evalJs(`window.__neonDrift.audio.engine === null`)));

// Engine toggle on brings the drone back.
await key('p', 'KeyP', 80);
await sleep(200);
await evalJs(`document.querySelector('#btn-audio-pause').click()`);
await sleep(200);
await evalJs(`document.querySelector('#tg-engine').click()`);
await sleep(150);
await evalJs(`document.querySelector('#audio-back').click()`);
await sleep(150);
await evalJs(`window.__neonDrift.resume()`);
await sleep(500);
check('engine returns after re-enable', (await evalJs(`window.__neonDrift.audio.engine !== null`)));

check('no console/page errors', errors.length === 0, errors);
console.log(`\n${pass} passed, ${fail} failed`);
ws.close();
process.exit(fail === 0 ? 0 : 1);