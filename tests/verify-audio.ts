/** Procedural audio smoke + lifecycle test over CDP: context creation,
 *  engine uniqueness, hidden-tab silence, suspend/resume, bfcache/freeze
 *  handling, dispose guarantees and server independence. */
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

// Instrument WebAudio before any gesture: count contexts, oscillator starts/
// stops and context closes so lifecycle behaviour is observable from tests.
await evalJs(`(() => {
  window.__spy = { contexts: 0, oscCreated: 0, oscStarted: 0, oscStopped: 0, bufStarted: 0, closes: 0 };
  const Orig = window.AudioContext;
  const Wrapped = function (...args) {
    const ctx = new Orig(...args);
    window.__spy.contexts++;
    return ctx;
  };
  Wrapped.prototype = Orig.prototype;
  window.AudioContext = Wrapped;
  const origCreateOsc = Orig.prototype.createOscillator;
  Orig.prototype.createOscillator = function (...args) {
    const osc = origCreateOsc.apply(this, args);
    window.__spy.oscCreated++;
    const start = osc.start.bind(osc);
    const stop = osc.stop.bind(osc);
    osc.start = (...a) => { window.__spy.oscStarted++; return start(...a); };
    osc.stop = (...a) => { window.__spy.oscStopped++; return stop(...a); };
    return osc;
  };
  const origCreateBuf = Orig.prototype.createBufferSource;
  Orig.prototype.createBufferSource = function (...args) {
    const src = origCreateBuf.apply(this, args);
    const start = src.start.bind(src);
    src.start = (...a) => { window.__spy.bufStarted++; return start(...a); };
    return src;
  };
  const origClose = Orig.prototype.close;
  Orig.prototype.close = function (...args) { window.__spy.closes++; return origClose.apply(this, args); };
})()`);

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

// ---- lifecycle: hidden-tab silence, hard stops, dispose ----

// Simulated background tab: hidden → pause + suspend + block playback.
await evalJs(`(() => {
  Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
})()`);
await sleep(300);
check('hidden tab pauses the game', (await evalJs(`window.__neonDrift.state`)) === 'paused');
check('hidden tab suspends the audio context', (await evalJs(`window.__neonDrift.audio.ctx.state`)) === 'suspended');
check('hidden tab hard-stops the engine', (await evalJs(`window.__neonDrift.audio.engine === null && window.__neonDrift.audio.isSilenced === true`)) === true);
check('no tracked sources left after hide', (await evalJs(`window.__neonDrift.audio.liveSourceCount`)) === 0);

// Delayed one-shots are blocked while hidden — they can never fire in the background.
await evalJs(`window.__neonDrift.audio.play('gameover', 0.55); window.__neonDrift.audio.play('orb');`);
await sleep(150);
check('delayed one-shots blocked while hidden', (await evalJs(`window.__neonDrift.audio.liveSourceCount`)) === 0);

// Back to visible: no auto-resume of audio or engine without a gesture.
await evalJs(`(() => {
  Object.defineProperty(document, 'hidden', { get: () => false, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
})()`);
await sleep(300);
check('no auto-resume without a gesture', (await evalJs(`window.__neonDrift.audio.ctx.state`)) === 'suspended');
check('engine stays stopped without a gesture', (await evalJs(`window.__neonDrift.audio.engine === null`)));

// A user gesture resumes the context; gameplay (and the drone) only return with the player.
await evalJs(`document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))`);
await sleep(350);
check('gesture resumes the context', (await evalJs(`window.__neonDrift.audio.ctx.state`)) === 'running');
check('game stays paused until the player acts', (await evalJs(`window.__neonDrift.state`)) === 'paused');

// stopAll() hard-kills the engine rig and even one-shots queued for the future
// (checked synchronously so the game loop cannot interleave a rebuild).
await evalJs(`window.__neonDrift.resume()`);
await sleep(700);
check('engine rebuilt once gameplay returns', (await evalJs(`window.__neonDrift.audio.engine !== null && window.__neonDrift.audio.engine.stopped === false`)));
const stoppedBefore = await evalJs(`window.__spy.oscStopped`);
check('stopAll kills engine + queued one-shots', (await evalJs(`(() => {
  const a = window.__neonDrift.audio;
  a.play('orb', 0.55);
  a.stopAll();
  return a.engine === null && a.liveSourceCount === 0;
})()`)) === true);
check('stopAll stopped the oscillator sources', (await evalJs(`window.__spy.oscStopped`)) >= stoppedBefore + 2);
check('repeated stopAll is idempotent', (await evalJs(`(() => { try { window.__neonDrift.audio.stopAll(); window.__neonDrift.audio.stopAll(); return true; } catch { return false; } })()`)) === true);

// suspend()/resume() API: blocks and restores playback deterministically.
await evalJs(`window.__neonDrift.audio.suspend()`);
await sleep(250);
check('suspend() suspends the context', (await evalJs(`window.__neonDrift.audio.ctx.state`)) === 'suspended');
check('suspend() blocks new playback', (await evalJs(`window.__neonDrift.audio.isSilenced === true`)) === true);
check('play/updateEngine are no-ops while suspended', (await evalJs(`(() => { const a = window.__neonDrift.audio; a.play('click'); a.updateEngine(1); return a.liveSourceCount === 0 && a.engine === null; })()`)) === true);
await evalJs(`window.__neonDrift.audio.resume()`);
await sleep(300);
check('resume() restores the context', (await evalJs(`window.__neonDrift.audio.ctx.state`)) === 'running');
check('resume() clears the silence flag', (await evalJs(`window.__neonDrift.audio.isSilenced === false`)) === true);

// Engine uniqueness: rapid stop/rebuild cycles never duplicate the rig, and
// the whole session uses exactly one AudioContext.
await evalJs(`(() => {
  const a = window.__neonDrift.audio;
  for (let i = 0; i < 5; i++) { a.updateEngine(0.6); a.stopEngine(); }
  a.updateEngine(0.6);
  return true;
})()`);
await sleep(700);
check('rapid engine cycles keep a single rig', (await evalJs(`window.__neonDrift.audio.liveSourceCount`)) <= 2);
check('exactly one AudioContext for the session', (await evalJs(`window.__spy.contexts`)) === 1);

// bfcache entry (pagehide persisted): silence now, but the page stays restorable.
await evalJs(`window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))`);
await sleep(250);
check('bfcache pagehide silences audio', (await evalJs(`window.__neonDrift.audio.isSilenced === true`)) === true);
check('bfcache pagehide keeps the context open', (await evalJs(`window.__neonDrift.audio.ctx !== null && window.__neonDrift.audio.ctx.state !== 'closed'`)) === true);
check('bfcache pagehide leaves the page restorable', (await evalJs(`typeof window.__neonDrift === 'object' && window.__neonDrift !== null && window.__neonDrift.destroyed === false`)) === true);

// Freeze API event: same silence guarantee (feature-detected handler).
await evalJs(`window.__neonDrift.audio.resume()`);
await sleep(200);
await evalJs(`document.dispatchEvent(new Event('freeze'))`);
await sleep(250);
check('freeze event silences audio', (await evalJs(`window.__neonDrift.audio.isSilenced === true`)) === true);

// Permanent teardown: dispose is idempotent, closes the context, and blocks
// every path back to playback.
const oscBeforeDispose = await evalJs(`window.__spy.oscStarted`);
check('repeated destroy() is idempotent', (await evalJs(`(() => {
  const g = window.__neonDrift;
  try { g.destroy(); g.destroy(); return true; } catch { return false; }
})()`)) === true);
await sleep(300);
check('dispose() closed the context', (await evalJs(`window.__spy.closes`)) >= 1);
check('audio refs cleared after dispose', (await evalJs(`window.__neonDrift.audio.ctx === null && window.__neonDrift.audio.disposed === true`)) === true);
check('no playback or re-init after dispose', (await evalJs(`(() => {
  const a = window.__neonDrift.audio;
  a.play('click');
  a.playSound('gameover', 0.55);
  a.updateEngine(1);
  a.startEngine();
  a.initialize();
  a.resume();
  return a.liveSourceCount === 0;
})()`)) === true);
await sleep(700);
check('delayed callbacks cannot recreate playback', (await evalJs(`window.__spy.oscStarted`)) === oscBeforeDispose);
check('still exactly one AudioContext after teardown', (await evalJs(`window.__spy.contexts`)) === 1);

// Test B (automated proxy): closing the tab must not affect the Bun server.
await send('Target.closeTarget', { targetId });
check('server still serving after the tab closes', (await fetch(GAME_URL)).ok);

check('no console/page errors', errors.length === 0, errors);
console.log(`\n${pass} passed, ${fail} failed`);
ws.close();
process.exit(fail === 0 ? 0 : 1);