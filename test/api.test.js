import assert from 'node:assert/strict';
import { lstat, mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createServer } from '../server.js';

async function start(options) {
  const server = createServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (query) => {
    const res = await fetch(`${base}/api/app${query}`);
    return { status: res.status, type: res.headers.get('content-type'), body: await res.json() };
  };
  return { server, get };
}

const query = (dir) => `?path=${encodeURIComponent(dir)}`;

// ディレクトリ配下の全要素の、名前、更新時刻、内容。
async function snapshot(dir) {
  const names = ['.', ...(await readdir(dir, { recursive: true }))].sort();
  return Promise.all(
    names.map(async (name) => {
      const file = path.join(dir, name);
      const info = await lstat(file);
      return { name, mtime: info.mtimeMs, content: info.isFile() ? await readFile(file, 'utf8') : null };
    }),
  );
}

describe('GET /api/app', () => {
  let dir;
  let app;
  let original;
  before(async () => {
    // 空白、&、+、# と日本語を含むパスも、そのまま渡ることを確かめる。
    dir = await mkdtemp(path.join(tmpdir(), 'sol api &+#? 日本語-'));
    await mkdir(path.join(dir, '.sol'));
    await writeFile(path.join(dir, 'PLAN.md'), '# 計画\n\n### T1: 最初\n');
    await writeFile(path.join(dir, '.sol', 'state.json'), JSON.stringify({ tasks: { T1: { status: 'done' } } }));
    original = await snapshot(dir);
    app = await start();
  });
  after(async () => {
    app.server.close();
    await rm(dir, { recursive: true, force: true });
  });

  // どのテストの後でも、対象のファイルは最初のままであること。
  const assertUnchanged = async () => assert.deepEqual(await snapshot(dir), original);

  test('絶対パスは 200 でアプリの状態を返す', async () => {
    const res = await app.get(query(dir));
    assert.equal(res.status, 200);
    assert.match(res.type, /^application\/json/);
    assert.equal(res.body.path, dir);
    assert.equal(res.body.name, path.basename(dir));
    assert.equal(res.body.phase, 'done');
    assert.deepEqual(res.body.progress, { done: 1, total: 1 });
    assert.equal(res.body.tasks[0].title, '最初');
    await assertUnchanged();
  });

  test('path がない、空、相対パス、NUL を含むパスは 400', async () => {
    const relative = path.relative(process.cwd(), dir);
    const queries = ['', '?path=', '?other=1', query('.'), query(relative), query(`${dir}\0`)];
    for (const value of queries) {
      const res = await app.get(value);
      assert.equal(res.status, 400, value);
      assert.match(res.type, /^application\/json/);
      assert.equal(typeof res.body.error, 'string', value);
    }
    await assertUnchanged();
  });

  test('存在しないディレクトリと、ファイルを指すパスは 404', async () => {
    const paths = [
      path.join(dir, 'missing'),
      path.join(dir, 'PLAN.md'),
      path.join(dir, 'PLAN.md', 'child'),
      path.join(dir, 'x'.repeat(300)),
    ];
    for (const target of paths) {
      const res = await app.get(query(target));
      assert.equal(res.status, 404, target);
      assert.equal(typeof res.body.error, 'string', target);
    }
    await assertUnchanged();
  });
});

describe('GET /api/app の想定外の例外', () => {
  let app;
  before(async () => {
    app = await start({
      readApp: async () => {
        throw new Error('boom');
      },
    });
  });
  after(() => app.server.close());

  test('500 と { error } を返し、サーバーは応答し続ける', async (t) => {
    const log = t.mock.method(console, 'error', () => {});
    for (let i = 0; i < 2; i++) {
      const res = await app.get(query('/anywhere'));
      assert.equal(res.status, 500);
      assert.equal(typeof res.body.error, 'string');
    }
    assert.equal(log.mock.callCount(), 2);
  });
});
