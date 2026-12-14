/**
 * Responsive-layout verification for Neon Drift.
 *
 * Checks, in a real headless Chromium over CDP:
 *  - the garage layout across a viewport matrix (desktop + mobile sizes):
 *    no horizontal overflow, heading not clipped, action buttons inside the
 *    info card and always reachable, two-column layout kept when there is
 *    room and stacked when there is not;
 *  - touch controls are state-driven: visible only while a race is running,
 *    hidden (and non-interactive) on menu / garage / audio / paused /
 *    game-over screens, restored on resume.
 */

const CDP_PORT = Number(process.env.CDP_PORT ?? 9222);
const GAME_URL = process.env.GAME_URL ?? 'http://localhost:3000/';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail?: string): void {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

// ---------------------------------------------------------------- CDP client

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
const eventWaiters: Array<{ method: string; resolve: (params: any) => void }> = [];
const consoleErrors: string[] = [];
const pageErrors: string[] = [];

ws.onmessage = (ev: MessageEvent) => {
  const msg = JSON.parse(String(ev.data)) as {
    id?: number;
    method?: string;
    params?: any;
    result?: any;
    error?: any;
  };
  if (msg.id !== undefined) {
    const p = pending.get(msg.id);
    if (p) {
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    }
    return;
  }
  if (msg.method) {
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params?.exceptionDetails;
      pageErrors.push(d?.text ?? 'unknown exception');
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
      consoleErrors.push(JSON.stringify(msg.params?.args?.map((a: any) => a.value ?? a.description)));
    }
    if (msg.method === 'Log.entryAdded' && msg.params?.entry?.level === 'error') {
      consoleErrors.push(msg.params.entry.text);
    }
    for (let i = eventWaiters.length - 1; i >= 0; i--) {
      if (eventWaiters[i].method === msg.method) {
        const w = eventWaiters.splice(i, 1)[0];
        w.resolve(msg.params);
      }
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

function waitForEvent(method: string, timeoutMs = 10000): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), timeoutMs);
    eventWaiters.push({
      method,
      resolve: (p) => {
        clearTimeout(timer);
        resolve(p);
      },
    });
  });
}

// ---------------------------------------------------------------- session

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const s = (method: string, params: Record<string, unknown> = {}) => send(method, params, sessionId);

const evalJs = async <T = any>(expression: string): Promise<T> => {
  const r = await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails));
  return r.result?.value as T;
};

await s('Page.enable');
await s('Runtime.enable');
await s('Log.enable');

const setViewport = async (width: number, height: number, mobile: boolean): Promise<void> => {
  await s('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile,
  });
  await s('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 });
};

const reload = async (): Promise<void> => {
  await s('Page.navigate', { url: GAME_URL });
  await waitForEvent('Page.loadEventFired');
  await sleep(700);
};

const openGarage = async (): Promise<void> => {
  await evalJs(`document.querySelector('#btn-garage').click()`);
  await sleep(350);
};

const touchDisplay = (): Promise<string> =>
  evalJs(`getComputedStyle(document.querySelector('#touch-controls')).display`);

// ---------------------------------------------------------------- part 1: garage layout matrix

interface GarageProbe {
  docOverflowX: number;          // documentElement.scrollWidth - innerWidth
  overlayOverflowX: number;      // garage.scrollWidth - garage.clientWidth
  overlayScrollable: boolean;    // content taller than the stage
  headingTopGap: number;         // heading top relative to stage top (>= ~0 ok)
  actionInsideInfo: boolean;     // both action buttons within the info card
  actionInsideStage: boolean;    // ... and within the stage
  backReachable: boolean;        // after scrolling, BACK is on-screen and hittable
  direction: string;             // garage-body flex-direction
  sideBySide: boolean;           // canvas and info actually beside each other
  canvasFits: boolean;           // preview canvas within the stage width
}

const probeGarage = async (): Promise<GarageProbe> => {
  return evalJs<GarageProbe>(`(async () => {
    const q = (sel) => document.querySelector(sel);
    const stage = q('#stage').getBoundingClientRect();
    const overlay = q('#garage');
    const body = q('.garage-body');
    const info0 = q('.garage-info').getBoundingClientRect();
    const canvas = q('#garage-canvas').getBoundingClientRect();
    const heading = q('#garage .overlay-title').getBoundingClientRect();
    const action0 = q('#garage-action').getBoundingClientRect();
    const back0 = q('#garage-back').getBoundingClientRect();
    const inside = (r, o, tol = 0.5) =>
      r.left >= o.left - tol && r.right <= o.right + tol &&
      r.top >= o.top - tol && r.bottom <= o.bottom + tol;

    // Scroll to the bottom so the action buttons are reachable if the
    // content is taller than the stage; then re-measure everything (the
    // overlay scrolls inside the stage, so rect positions change).
    overlay.scrollTop = overlay.scrollHeight;
    await new Promise((r) => setTimeout(r, 60));
    const info1 = q('.garage-info').getBoundingClientRect();
    const backAfter = q('#garage-back').getBoundingClientRect();
    const actionAfter = q('#garage-action').getBoundingClientRect();
    const midX = (backAfter.left + backAfter.right) / 2;
    const midY = (backAfter.top + backAfter.bottom) / 2;
    const hit = document.elementFromPoint(midX, midY);
    const backReachable =
      backAfter.bottom <= stage.bottom + 0.5 && backAfter.top >= stage.top - 0.5 &&
      !!hit && (hit === q('#garage-back') || q('#garage-back').contains(hit));

    overlay.scrollTop = 0;

    return {
      docOverflowX: document.documentElement.scrollWidth - window.innerWidth,
      overlayOverflowX: overlay.scrollWidth - overlay.clientWidth,
      overlayScrollable: overlay.scrollHeight > overlay.clientHeight + 1,
      headingTopGap: heading.top - stage.top,
      actionInsideInfo: inside(action0, info0) && inside(back0, info0),
      // Measured at the bottom scroll position: once scrolled into view the
      // buttons must sit fully inside the stage and inside the info card.
      actionInsideStage: inside(actionAfter, stage) && inside(backAfter, stage)
        && inside(actionAfter, info1) && inside(backAfter, info1),
      backReachable,
      direction: getComputedStyle(body).flexDirection,
      sideBySide: canvas.right <= info0.left + 0.5 && info0.top < stage.bottom,
      canvasFits: canvas.left >= stage.left && canvas.right <= stage.right,
    };
  })()`);
};

const VIEWPORTS: Array<{ w: number; h: number; mobile: boolean; label: string; expectColumns: boolean }> = [
  { w: 1920, h: 1080, mobile: false, label: '1920x1080', expectColumns: true },
  { w: 1366, h: 768, mobile: false, label: '1366x768', expectColumns: false },
  { w: 1024, h: 768, mobile: false, label: '1024x768', expectColumns: false },
  { w: 768, h: 1024, mobile: false, label: '768x1024', expectColumns: false },
  { w: 430, h: 932, mobile: true, label: '430x932', expectColumns: false },
  { w: 390, h: 844, mobile: true, label: '390x844', expectColumns: false },
  { w: 387, h: 878, mobile: true, label: '387x878', expectColumns: false },
  { w: 360, h: 800, mobile: true, label: '360x800', expectColumns: false },
  { w: 320, h: 700, mobile: true, label: '320x700', expectColumns: false },
];

await reload();

for (const vp of VIEWPORTS) {
  await setViewport(vp.w, vp.h, vp.mobile);
  await sleep(250); // let resize() re-letterbox the stage
  await openGarage();
  const p = await probeGarage();

  const dirOk = vp.expectColumns ? p.direction === 'row' : p.direction === 'column';
  check(
    `garage ${vp.label}: ${vp.expectColumns ? 'two columns' : 'single column'}`,
    dirOk && (vp.expectColumns ? p.sideBySide : !p.sideBySide),
    `flex-direction=${p.direction}`,
  );
  check(`garage ${vp.label}: no horizontal page overflow`, p.docOverflowX <= 1, `overflow=${p.docOverflowX}px`);
  check(`garage ${vp.label}: no horizontal overflow in overlay`, p.overlayOverflowX <= 1, `overflow=${p.overlayOverflowX}px`);
  check(`garage ${vp.label}: heading not clipped`, p.headingTopGap >= -0.5, `gap=${p.headingTopGap.toFixed(1)}px`);
  check(`garage ${vp.label}: action buttons inside info card`, p.actionInsideInfo);
  check(`garage ${vp.label}: action buttons inside stage`, p.actionInsideStage);
  check(`garage ${vp.label}: BACK reachable`, p.backReachable);
  check(`garage ${vp.label}: preview fits width`, p.canvasFits);
  await evalJs(`document.querySelector('#garage-back').click()`);
  await sleep(150);
}

// ---------------------------------------------------------------- part 2: touch-control visibility

await setViewport(390, 844, true);
await reload();

check('menu: touch controls hidden', (await touchDisplay()) === 'none');
check(
  'menu: no invisible touch interception',
  await evalJs(`(() => {
    const btn = document.querySelector('.touch-btn');
    const r = btn.getBoundingClientRect();
    // Even with layout boxes at 0 size while hidden, the container must not
    // receive pointer events: nothing may be hit at the touch area.
    const hit = document.elementFromPoint(Math.max(r.left + r.width / 2, 1), Math.max(r.top + r.height / 2, 1));
    return !hit || !hit.closest || !hit.closest('#touch-controls');
  })()`),
);

await openGarage();
check('garage: touch controls hidden', (await touchDisplay()) === 'none');
await evalJs(`document.querySelector('#garage-back').click()`);
await sleep(150);

await evalJs(`document.querySelector('#btn-audio').click()`);
await sleep(200);
check('audio: touch controls hidden', (await touchDisplay()) === 'none');
await evalJs(`document.querySelector('#audio-back').click()`);
await sleep(150);

await evalJs(`window.__neonDrift.start()`);
await sleep(400);
check('playing: touch controls visible', (await touchDisplay()) === 'flex');
check('playing: touch controls not aria-hidden',
  (await evalJs(`document.querySelector('#touch-controls').getAttribute('aria-hidden')`)) === 'false');

await evalJs(`window.__neonDrift.pause()`);
await sleep(200);
check('paused: touch controls hidden', (await touchDisplay()) === 'none');

await evalJs(`window.__neonDrift.resume()`);
await sleep(300);
check('resumed: touch controls restored', (await touchDisplay()) === 'flex');

await evalJs(`window.__neonDrift.gameOver()`);
await sleep(300);
check('game over: touch controls hidden', (await touchDisplay()) === 'none');

await evalJs(`document.querySelector('#btn-restart').click()`);
await sleep(400);
check('restart: touch controls restored', (await touchDisplay()) === 'flex'
  && (await evalJs(`window.__neonDrift.state`)) === 'playing');

// Touch input still works while controls are visible.
await evalJs(`window.__neonDrift.player.x = 240`);
const xBefore = await evalJs(`window.__neonDrift.player.x`);
const leftBtn = await evalJs(`(() => {
  const r = document.querySelector('[data-action="left"]').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);
await s('Input.dispatchTouchEvent', {
  type: 'touchStart',
  touchPoints: [{ x: leftBtn.x, y: leftBtn.y }],
});
await sleep(350);
await s('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
const xAfter = await evalJs(`window.__neonDrift.player.x`);
check('touch steering works during play', xAfter < xBefore, `x ${xBefore} -> ${xAfter}`);

// ---------------------------------------------------------------- summary

check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
check('no page exceptions', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

await send('Target.closeTarget', { targetId });
ws.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} responsive checks passed`);
if (failed.length) {
  console.log('FAILED:');
  for (const f of failed) console.log(` - ${f.name}${f.detail ? ` (${f.detail})` : ''}`);
  process.exit(1);
}