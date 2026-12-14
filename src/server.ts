import { join } from 'node:path';
import { readdir, stat } from 'node:fs/promises';

/**
 * Minimal Bun HTTP server.
 *
 * Serves the frontend: the TypeScript game code is bundled for the browser
 * at startup (Bun.build) and kept in memory, so no separate build step or
 * artifacts on disk are required.
 *
 *   NODE_ENV=development bun src/server.ts  -> readable bundle + sourcemaps
 *   NODE_ENV=production  bun src/server.ts  -> minified bundle
 */

const DEV = process.env.NODE_ENV !== 'production';
const PORT = Number(process.env.PORT ?? 3000);
const ROOT = join(import.meta.dir, '..');
const SRC_DIR = join(ROOT, 'src');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function mimeFor(path: string): string {
  const dot = path.lastIndexOf('.');
  return (dot >= 0 && MIME[path.slice(dot)]) || 'application/octet-stream';
}

interface MemAsset {
  body: ArrayBuffer;
  type: string;
}

const assets = new Map<string, MemAsset>();
let lastBuild = 0;

/** Bundles the browser entry once; kept in memory, no disk artifacts needed. */
async function buildClient(): Promise<void> {
  const result = await Bun.build({
    entrypoints: [join(SRC_DIR, 'main.ts')],
    outdir: join(ROOT, '.build'),
    target: 'browser',
    format: 'esm',
    minify: !DEV,
    sourcemap: DEV ? 'linked' : 'none',
  });

  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error('client build failed');
  }

  assets.clear();
  for (const output of result.outputs) {
    const name = output.path.slice(output.path.lastIndexOf('/') + 1);
    assets.set(`/assets/${name}`, {
      body: await output.arrayBuffer(),
      type: mimeFor(name),
    });
  }
  lastBuild = Date.now();
}

async function newestMtime(dir: string): Promise<number> {
  let newest = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = await newestMtime(path);
      if (nested > newest) newest = nested;
    } else {
      const st = await stat(path);
      if (st.mtimeMs > newest) newest = st.mtimeMs;
    }
  }
  return newest;
}

/** In dev, rebuild on demand when any source file is newer than the bundle. */
async function refreshClientIfNeeded(): Promise<void> {
  if (!DEV) return;
  try {
    if ((await newestMtime(SRC_DIR)) > lastBuild) await buildClient();
  } catch (err) {
    console.error('Rebuild failed, serving previous bundle:', err);
  }
}

await buildClient();

const NOT_FOUND_BODY = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>404 — Neon Drift</title>
<style>
  body { background:#05030e; color:#d7f7ff; font-family:system-ui,sans-serif;
         display:flex; align-items:center; justify-content:center; height:100vh; margin:0; }
  h1 { color:#00e5ff; text-shadow:0 0 12px #00e5ff; letter-spacing:.1em; }
  a { color:#ff2d78; }
</style></head>
<body><main><h1>404</h1><p>This road leads nowhere. <a href="/">Back to Neon Drift</a></p></main></body>
</html>`;

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const { pathname } = new URL(req.url);

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405 });
    }

    if (pathname === '/' || pathname === '/index.html') {
      return new Response(Bun.file(join(ROOT, 'public/index.html')), {
        headers: { 'content-type': MIME['.html'], 'cache-control': 'no-cache' },
      });
    }

    if (pathname === '/styles/main.css') {
      return new Response(Bun.file(join(ROOT, 'src/styles/main.css')), {
        headers: { 'content-type': MIME['.css'], 'cache-control': 'no-cache' },
      });
    }

    if (DEV && pathname.startsWith('/assets/')) await refreshClientIfNeeded();
    const hit = assets.get(pathname);
    if (hit) {
      return new Response(hit.body, {
        headers: {
          'content-type': hit.type,
          'cache-control': DEV ? 'no-cache' : 'public, max-age=300',
        },
      });
    }

    return new Response(NOT_FOUND_BODY, {
      status: 404,
      headers: { 'content-type': MIME['.html'] },
    });
  },
});

console.log(
  `Neon Drift ${DEV ? 'dev' : 'production'} server running at http://localhost:${server.port}`,
);