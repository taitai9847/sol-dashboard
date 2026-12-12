import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { createWatcher, receiveApp } from '../public/watcher.js';

const app = (name, warnings = []) => ({ name, warnings });
const stateWarning = [{ file: '.sol/state.json', message: '壊れている' }];
const reply = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });

describe('receiveApp', () => {
  const empty = { path: '/a', app: null, error: null, keptWarnings: null };

  test('state.json の警告があれば直前の表示を残し、直れば置き換える', () => {
    const good = receiveApp(empty, app('good'));
    const kept = receiveApp(good, app('broken', stateWarning));
    assert.equal(kept.app.name, 'good');
    assert.deepEqual(kept.keptWarnings, stateWarning);
    const recovered = receiveApp(kept, app('new'));
    assert.equal(recovered.app.name, 'new');
    assert.equal(recovered.keptWarnings, null);
  });

  test('正しく読めた表示がなければ、警告つきの最新を表示する', () => {
    const first = receiveApp(empty, app('first', stateWarning));
    assert.equal(first.app.name, 'first');
    assert.equal(receiveApp(first, app('second', stateWarning)).app.name, 'second');
  });

  test('ほかのファイルの警告は表示を更新する', () => {
    const good = receiveApp(empty, app('good'));
    assert.equal(receiveApp(good, app('new', [{ file: 'PLAN.md', message: 'x' }])).app.name, 'new');
  });
});

// 応答を手動で返す fetch。
function setup(options) {
  const calls = [];
  const views = [];
  const fetch = (url, { signal }) =>
    new Promise((resolve, reject) => calls.push({ url, signal, resolve, reject }));
  const watcher = createWatcher({ fetch, onChange: (view) => views.push(view), interval: 1, ...options });
  return { watcher, calls, views };
}

async function until(condition) {
  for (let i = 0; i < 1000 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 1));
  assert.ok(condition());
}

describe('createWatcher', () => {
  test('取得を繰り返し、失敗しても直前の表示を残す', async () => {
    const { watcher, calls, views } = setup();
    watcher.watch('/a b+c');
    assert.equal(calls[0].url, '/api/app?path=%2Fa%20b%2Bc');
    calls[0].resolve(reply(app('a')));
    await until(() => calls.length === 2);
    calls[1].reject(new TypeError('fetch failed'));
    await until(() => calls.length === 3);
    assert.equal(views.at(-1).app.name, 'a');
    assert.equal(views.at(-1).error, 'サーバーに接続できません');
    calls[2].resolve(reply({ error: 'ディレクトリがありません' }, 404));
    await until(() => calls.length === 4);
    assert.equal(views.at(-1).app.name, 'a');
    assert.equal(views.at(-1).error, 'ディレクトリがありません');
    watcher.stop();
  });

  test('切り替えると前の表示を消し、遅れて届いた前の応答は捨てる', async () => {
    const { watcher, calls, views } = setup();
    watcher.watch('/a');
    calls[0].resolve(reply(app('a')));
    await until(() => calls.length === 2);
    watcher.watch('/b');
    assert.equal(calls[1].signal.aborted, true);
    assert.deepEqual(views.at(-1), { path: '/b', app: null, error: null, keptWarnings: null });
    const count = views.length;
    calls[1].resolve(reply(app('a-late')));
    await tick();
    assert.equal(views.length, count);
    calls[2].resolve(reply({ error: 'x' }, 500));
    await until(() => views.length > count);
    assert.equal(views.at(-1).app, null);
    watcher.stop();
  });

  test('stop の後は取得も通知もしない', async () => {
    const { watcher, calls, views } = setup();
    watcher.watch('/a');
    watcher.stop();
    calls[0].resolve(reply(app('a')));
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(views.length, 1);
    assert.equal(calls.length, 1);
  });
});
