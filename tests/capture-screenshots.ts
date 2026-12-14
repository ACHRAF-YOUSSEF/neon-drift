/** Captures the six deliverable screenshots against the running server. */
const CDP_PORT = Number(process.env.CDP_PORT ?? 9222);
const GAME_URL = process.env.GAME_URL ?? 'http://localhost:3000/';
const OUT = process.env.OUT ?? '/tmp/opencode/nd-final';
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const version = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).json()) as {
  webSocketDebuggerUrl: string;
};
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise<void>((res, rej) => { ws.onopen = () => res(); ws.onerror = () => rej(new Error('ws')); });

let msgId = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
ws.onmessage = (ev) => {
  const msg = JSON.parse(String(ev.data));
  if (msg.id !== undefined) {
    const p = pending.get(msg.id);
    if (p) { pending.delete(msg.id); msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result); }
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
const shot = async (name: string): Promise<void> => {
  const r = await s('Page.captureScreenshot', { format: 'png' });
  await Bun.write(`${OUT}/${name}.png`, Buffer.from(r.data, 'base64'));
};

await s('Page.enable');
await s('Runtime.enable');
await s('Emulation.setDeviceMetricsOverride', { width: 520, height: 900, deviceScaleFactor: 2, mobile: false });
await s('Page.navigate', { url: GAME_URL });
await sleep(900);
await evalJs(`localStorage.clear()`);
await s('Page.navigate', { url: GAME_URL });
await sleep(1100);

// 1. Menu
await shot('01-menu');

// 2. Gameplay with traffic on screen
await evalJs(`window.__neonDrift.start()`);
await sleep(3200);
await shot('02-gameplay');

// 3+4. Game over with credits breakdown, then the garage (from game over)
await evalJs(`(() => { const g = window.__neonDrift; g.distance = 2600; g.score = 4200; g.orbsCollected = 6; })()`);
await sleep(120);
await evalJs(`window.__neonDrift.gameOver()`);
await sleep(600);
await shot('03-gameover-credits');

await evalJs(`document.querySelector('#btn-garage-over').click()`);
await sleep(500);
await shot('04-garage');

// locked vehicle + unaffordable purchase feedback
await evalJs(`document.querySelector('#garage-next').click()`);
await sleep(250);
await evalJs(`document.querySelector('#garage-action').click()`);
await sleep(400);
await shot('05-garage-locked');
await evalJs(`document.querySelector('#garage-back').click()`);
await sleep(300);

// 5. Audio settings from the menu
await evalJs(`document.querySelector('#btn-audio').click()`);
await sleep(400);
await shot('06-audio-settings');

console.log('shots written to', OUT);
ws.close();
process.exit(0);