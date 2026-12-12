import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createServer } from '../server.js';

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

// fetch は Host を上書きできず、パスの ".." も正規化するので、http.request を使う。
function get(port, requestPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: requestPath, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
    });
    req.on('error', reject);
    req.end();
  });
}

// http.request は空の Host を既定値に置き換えるので、生のリクエストを送る。
function statusLine(port, request) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => socket.write(request));
    let response = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => (response += chunk));
    socket.on('end', () => resolve(response.split('\r\n')[0]));
    socket.on('error', reject);
  });
}

describe('server', () => {
  const server = createServer();
  let port;
  before(async () => (port = await listen(server)));
  after(() => server.close());

  test('GET / は 200 の HTML を返す', async () => {
    const res = await get(port, '/');
    assert.equal(res.status, 200);
    assert.match(res.type, /^text\/html/);
    assert.match(res.body, /<h1>sol-dashboard<\/h1>/);
  });

  test('Host が localhost なら 200', async () => {
    assert.equal((await get(port, '/', { Host: `localhost:${port}` })).status, 200);
  });

  test('不正な Host は 403', async () => {
    for (const host of ['example.com', '127.0.0.1.example.com', 'localhost.example.com', 'evil@localhost']) {
      assert.equal((await get(port, '/', { Host: host })).status, 403, `Host: ${host}`);
    }
  });

  test('Host が空か欠けていれば 403', async () => {
    for (const request of ['GET / HTTP/1.1\r\nHost: \r\nConnection: close\r\n\r\n', 'GET / HTTP/1.0\r\n\r\n']) {
      assert.match(await statusLine(port, request), / 403 /, JSON.stringify(request));
    }
  });

  test('public/ の外を指すパスは 404', async () => {
    const paths = [
      '/../server.js',
      '/%2e%2e/server.js',
      '/..%2fserver.js',
      '/..%2Fpackage.json',
      '/%2e%2e%2f%2e%2e%2fetc%2fpasswd',
      '/%00',
      '/%',
    ];
    for (const requestPath of paths) {
      assert.equal((await get(port, requestPath)).status, 404, requestPath);
    }
  });
});

describe('public/ 内のシンボリックリンク', () => {
  let dir;
  let server;
  let port;
  before(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'sol-dashboard-'));
    await mkdir(path.join(dir, 'public'));
    await writeFile(path.join(dir, 'secret.txt'), 'secret');
    await symlink(path.join(dir, 'secret.txt'), path.join(dir, 'public', 'link.txt'));
    server = createServer({ publicDir: path.join(dir, 'public') });
    port = await listen(server);
  });
  after(async () => {
    server.close();
    await rm(dir, { recursive: true, force: true });
  });

  test('public/ の外を指すリンクは 404', async () => {
    assert.equal((await get(port, '/link.txt')).status, 404);
  });
});
