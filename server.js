import { readFile, realpath } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

const HOST = '127.0.0.1';
const ALLOWED_HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/i;
const PUBLIC_DIR = path.join(import.meta.dirname, 'public');
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

async function readPublicFile(publicDir, url) {
  try {
    const pathname = decodeURIComponent(url.split('?')[0]);
    const root = await realpath(publicDir);
    const file = await realpath(path.join(root, pathname === '/' ? 'index.html' : pathname));
    if (!file.startsWith(root + path.sep)) return null;
    return { body: await readFile(file), type: CONTENT_TYPES[path.extname(file)] };
  } catch {
    return null;
  }
}

export function createServer({ publicDir = PUBLIC_DIR } = {}) {
  return http.createServer(async (req, res) => {
    if (!ALLOWED_HOST.test(req.headers.host ?? '')) return send(res, 403, 'Forbidden');
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method Not Allowed');
    const file = await readPublicFile(publicDir, req.url);
    if (!file) return send(res, 404, 'Not Found');
    send(res, 200, file.body, file.type ?? 'application/octet-stream');
  });
}

if (import.meta.main) {
  const port = Number(process.env.PORT || 4321);
  const server = createServer();
  server.listen(port, HOST, () => {
    console.log(`sol-dashboard: http://${HOST}:${server.address().port}/`);
  });
}
