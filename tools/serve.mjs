#!/usr/bin/env node
/**
 * tools/serve.mjs — zero-dependency static server for local preview.
 *
 *   node tools/serve.mjs [port]        (default port 8080, binds 0.0.0.0)
 *
 * The site is pure static files, so any static server works
 * (`python3 -m http.server`, `npx serve`, nginx, GitHub Pages…). This one
 * exists so `npm start` needs no downloads.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2] || process.env.PORT || 8080);
const HOST = '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

/** Tiny health probe — handy when a proxy reports 502 and you need to know
 *  whether the fault is the server or the tunnel in front of it. */
function health(req, res) {
  const body = JSON.stringify({ ok: true, service: 'linkvault-static', uptime: Math.round(process.uptime()) });
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname === '/__health') return health(req, res);

    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';

    // Contain the request inside the project root (no ../ escapes).
    const filePath = resolve(join(ROOT, normalize(pathname)));
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403).end('Forbidden');
      return;
    }

    let target = filePath;
    const info = await stat(target).catch(() => null);
    if (!info) {
      // Pretty URLs: /bookmarks → bookmarks.html
      const asHtml = filePath + '.html';
      const htmlInfo = await stat(asHtml).catch(() => null);
      if (htmlInfo) target = asHtml;
      else {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h1>404</h1><p><a href="/index.html">Back to LinkVault</a></p>');
        return;
      }
    } else if (info.isDirectory()) {
      target = join(filePath, 'index.html');
    }

    const body = await readFile(target);
    const type = MIME[extname(target).toLowerCase()] || 'application/octet-stream';

    if (res.writableEnded || res.destroyed) return; // client/proxy went away
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': body.length,
      // Never cache during development — the language/theme switches reload pages.
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (err) {
    // A proxy (or a browser) closing the connection mid-response is normal
    // churn, not a server fault — swallow it instead of crashing the process.
    if (res.destroyed || res.writableEnded || err.code === 'ECONNRESET' || err.code === 'EPIPE') return;
    try {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal error: ' + err.message);
    } catch { /* headers already sent */ }
    console.error(`500 ${req.method} ${req.url} — ${err.message}`);
  }
});

// Survive socket-level errors (aborted previews, half-open tunnels) so one
// dropped connection can never take the whole server down.
server.on('clientError', (err, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  else socket.destroy();
});
server.on('connection', (socket) => { socket.on('error', () => {}); });
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use — nothing to do.`);
    process.exit(1);
  }
  console.error('server error:', err.message);
});

server.listen(PORT, HOST, () => {
  console.log(`LinkVault → http://${HOST}:${PORT}/ (root: ${ROOT})`);
  console.log(`Health probe: http://${HOST}:${PORT}/__health`);
  console.log('Sign in against the live API, or use “Continue in demo mode”.');
});
