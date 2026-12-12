import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { addApp, appLabels, loadRegistry, removeApp, saveRegistry, selectApp } from '../public/registry.js';

const empty = { paths: [], selected: null };
const register = (...paths) => paths.reduce(addApp, empty);

function memoryStorage(value = null) {
  let saved = value;
  return { getItem: () => saved, setItem: (key, next) => (saved = next) };
}

describe('登録と削除', () => {
  test('登録した順に並び、最後に登録したものを選ぶ', () => {
    assert.deepEqual(register('/a', '/b'), { paths: ['/a', '/b'], selected: '/b' });
  });

  test('同じパスは、末尾の / や前後の空白があっても重複しない', () => {
    assert.deepEqual(register('/a', '/b', ' /a// '), { paths: ['/a', '/b'], selected: '/a' });
    assert.deepEqual(register('/a/').paths, ['/a']);
    assert.deepEqual(register('/', '//').paths, ['/']);
    assert.deepEqual(register('/x/a', '/x//a').paths, ['/x/a']);
  });

  test('絶対パスでなければ登録しない', () => {
    for (const value of ['', '  ', 'a/b', './a']) assert.equal(addApp(empty, value), empty, value);
  });

  test('選択は登録済みのパスだけ', () => {
    const registry = register('/a', '/b');
    assert.equal(selectApp(registry, '/a').selected, '/a');
    assert.equal(selectApp(registry, '/no'), registry);
  });

  test('削除すると、選択中なら隣を選び、なくなれば null', () => {
    const registry = register('/a', '/b', '/c');
    assert.deepEqual(removeApp(selectApp(registry, '/b'), '/b'), { paths: ['/a', '/c'], selected: '/c' });
    assert.deepEqual(removeApp(registry, '/c'), { paths: ['/a', '/b'], selected: '/b' });
    assert.deepEqual(removeApp(registry, '/a'), { paths: ['/b', '/c'], selected: '/c' });
    assert.deepEqual(removeApp(register('/a'), '/a'), empty);
    assert.equal(removeApp(registry, '/no'), registry);
  });
});

describe('保存と復元', () => {
  test('保存した登録と選択を復元する', () => {
    const storage = memoryStorage();
    const registry = selectApp(register('/a', '/b'), '/a');
    saveRegistry(storage, registry);
    assert.deepEqual(loadRegistry(storage), registry);
  });

  test('壊れた保存値は、登録なしになる', () => {
    for (const value of [null, '', '{broken', 'null', '1', '"/a"', '[]', '{}', '{"paths":"/a"}']) {
      assert.deepEqual(loadRegistry(memoryStorage(value)), empty, String(value));
    }
  });

  test('壊れた要素は捨て、重複と不正な選択を直す', () => {
    const value = JSON.stringify({ paths: [1, null, 'rel', '/a/', '/a', {}, '/b'], selected: '/gone' });
    assert.deepEqual(loadRegistry(memoryStorage(value)), { paths: ['/a', '/b'], selected: '/a' });
  });

  test('storage が例外を投げても続けられる', () => {
    const fail = () => {
      throw new Error('denied');
    };
    const storage = { getItem: fail, setItem: fail };
    assert.deepEqual(loadRegistry(storage), empty);
    saveRegistry(storage, register('/a'));
  });
});

describe('appLabels', () => {
  test('フォルダ名を使い、同じ名前には親フォルダ名を添える', () => {
    assert.deepEqual(appLabels(['/x/app', '/y/app', '/y/other']), ['app (x)', 'app (y)', 'other']);
  });

  test('親フォルダ名も同じなら、区別できるところまでさかのぼる', () => {
    assert.deepEqual(appLabels(['/a/w/app', '/b/w/app']), ['app (a/w)', 'app (b/w)']);
    assert.deepEqual(appLabels(['/app', '/x/app']), ['app (/app)', 'app (x)']);
    assert.deepEqual(appLabels(['/']), ['/']);
  });
});
