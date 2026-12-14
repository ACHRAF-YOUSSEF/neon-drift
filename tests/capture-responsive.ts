/**
 * Captures the deliverable screenshots for the responsive-layout work:
 *  - desktop garage at 1366x768 and 1024x768
 *  - mobile garage at 390x844 and 387x878 (top of the scroll)
 *  - mobile garage scrolled so info + action buttons are fully visible
 *  - mobile gameplay with the touch controls active
 *
 * Run against dev (:3000) or prod (:3001) via GAME_URL; output dir via SHOTS.
 */

const CDP_PORT = Number(process.env.CDP_PORT ?? 9222);
const GAME_URL = process.env.GAME_URL ?? 'http://localhost:3000/';
const SHOTS = process.env.SHOTS ?? '/tmp/opencode/nd-responsive';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const version = (await (
  await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)
).json()) as { webSocketDebuggerUrl: string };

const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise<void>((resolve, reject) => {
  ws.onopen = () => resolve();
  ws.onerror = () => reject(new Error('CDP websocket failed'));
});

let msgId = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
ws.onmessage = (ev: MessageEvent) => {
  const msg = JSON.parse(String(ev.data)) as { id?: number; result?: any; error?: any };
  if (msg.id !== undefined) {
    const p = pending.get(msg.id);
    if (p) {
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    }
  }
};

function send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<any> {
  const id = ++msgId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
}

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const s = (method: string, params: Record<string, unknown> = {}) => send(method, params, sessionId);
const evalJs = async (expression: string): Promise<any> =>
  (await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;

await s('Page.enable');
await s('Runtime.enable');

const { mkdir } = await import('node:fs/promises');
await mkdir(SHOTS, { recursive: true });

const shot = async (name: string): Promise<void> => {
  const r = await s('Page.captureScreenshot', { format: 'png' });
  await Bun.write(`${SHOTS}/${name}.png`, Buffer.from(r.data, 'base64'));
  console.log(`saved ${name}.png`);
};

const setViewport = async (width: number, height: number, mobile: boolean): Promise<void> => {
  await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await s('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 });
};

await s('Page.navigate', { url: GAME_URL });
await sleep(1200);

// --- desktop garage
await setViewport(1366, 768, false);
await sleep(300);
await evalJs(`document.querySelector('#btn-garage').click()`);
await sleep(400);
await shot('garage-1366x768');

await setViewport(1024, 768, false);
await sleep(300);
await shot('garage-1024x768');

// --- mobile garage (top of scroll)
await setViewport(390, 844, true);
await sleep(300);
await shot('garage-390x844-top');

await setViewport(387, 878, true);
await sleep(300);
await shot('garage-387x878-top');

// --- mobile garage scrolled to info + actions
await setViewport(390, 844, true);
await sleep(300);
await evalJs(`(() => { const g = document.querySelector('#garage'); g.scrollTop = g.scrollHeight; })()`);
await sleep(250);
await shot('garage-390x844-actions');
await evalJs(`document.querySelector('#garage').scrollTop = 0`);
await evalJs(`document.querySelector('#garage-back').click()`);
await sleep(250);

// --- mobile gameplay with touch controls
await evalJs(`window.__neonDrift.start()`);
await sleep(600);
await shot('gameplay-390x844-touch');

await send('Target.closeTarget', { targetId });
ws.close();
console.log('done');