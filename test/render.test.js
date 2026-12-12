import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { renderApp, renderApps, renderNotice, renderPlaceholder } from '../public/render.js';

const NOW = Date.parse('2026-01-01T12:00:00Z');
const ago = (minutes) => new Date(NOW - minutes * 60 * 1000).toISOString();

const task = (overrides) => ({
  id: 'T1', title: '骨組み', deps: [], status: 'todo', attempts: 0,
  commit: null, evidence: [], error: null, updatedAt: null, ...overrides,
});

const app = (overrides) => ({
  path: '/tmp/app-a', name: 'app-a', phase: 'ready', progress: { done: 0, total: 1 },
  updatedAt: null, tasks: [task()], warnings: [], ...overrides,
});

describe('renderApp', () => {
  const cases = [
    ['unplanned', '未計画', []],
    ['planned', '計画済み', ['todo']],
    ['ready', '着手可能', ['done', 'todo']],
    ['in_progress', '進行中', ['done', 'in_progress']],
    ['blocked', 'ブロック中', ['done', 'blocked']],
    ['done', '完了', ['done', 'done']],
  ];
  for (const [phase, text, statuses] of cases) {
    test(`phase ${phase} を描画する`, () => {
      const tasks = statuses.map((status, i) => task({ id: `T${i + 1}`, status }));
      const done = statuses.filter((status) => status === 'done').length;
      const html = renderApp(app({ phase, tasks, progress: { done, total: tasks.length } }), NOW);
      const percent = tasks.length ? (done / tasks.length) * 100 : 0;
      assert.ok(html.includes(`段階: <strong>${text}</strong>`));
      assert.ok(html.includes(`aria-valuenow="${percent}"`));
      assert.ok(html.includes(`${done} / ${tasks.length} タスク完了`));
      assert.equal(html.match(/<tr class="task /g)?.length ?? 0, tasks.length);
    });
  }

  test('依存、試行回数、コミット、ブロック理由、証拠、最終更新を出す', () => {
    const html = renderApp(app({
      updatedAt: ago(1),
      tasks: [task({
        status: 'blocked', deps: ['T0', 'T9'], attempts: 3, commit: 'abc1234', error: 'キーがない',
        evidence: [{ command: 'npm test', result: '成功' }], updatedAt: ago(1),
      })],
    }), NOW);
    for (const text of ['T0, T9', '3 回', 'abc1234', 'ブロック理由', 'キーがない', 'npm test', '成功', `datetime="${ago(1)}"`]) {
      assert.ok(html.includes(text), text);
    }
  });

  test('in_progress が 30 分以上更新されていなければ表示する', () => {
    const has = (overrides) => renderApp(app({ tasks: [task(overrides)] }), NOW).includes('30 分以上更新がありません');
    assert.equal(has({ status: 'in_progress', updatedAt: ago(30) }), true);
    assert.equal(has({ status: 'in_progress', updatedAt: ago(29) }), false);
    assert.equal(has({ status: 'in_progress', updatedAt: null }), false);
    assert.equal(has({ status: 'in_progress', updatedAt: 'いつか' }), false);
    assert.equal(has({ status: 'blocked', updatedAt: ago(60) }), false);
  });

  test('ファイル由来の文字列をエスケープする', () => {
    const evil = '<script>alert("x")</script>\'';
    const html = renderApp(app({
      name: evil, path: evil, updatedAt: evil,
      tasks: [task({
        id: evil, title: evil, deps: [evil], commit: evil, error: evil, updatedAt: evil,
        evidence: [{ command: evil, result: evil }],
      })],
    }), NOW);
    assert.ok(!html.includes('<script'));
    assert.ok(!html.includes('alert("x")'));
    assert.ok(html.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&#39;'));
  });
});

describe('renderNotice', () => {
  const view = (overrides) => ({ path: '/tmp/app-a', app: app(), error: null, keptWarnings: null, ...overrides });

  test('問題がなければ空', () => {
    assert.equal(renderNotice(view()), '');
  });

  test('取得の失敗と warnings をエスケープして出す', () => {
    assert.match(renderNotice(view({ error: '<b>' })), /取得に失敗しました: &lt;b&gt;。直前の表示を残しています/);
    assert.doesNotMatch(renderNotice(view({ app: null, error: 'x' })), /直前の表示/);
    const warnings = [{ file: '<i>', message: '<script>' }];
    const html = renderNotice(view({ app: app({ warnings }) }));
    assert.ok(html.includes('&lt;i&gt;') && html.includes('&lt;script&gt;'));
    assert.match(renderNotice(view({ keptWarnings: warnings })), /直前の表示を残しています/);
  });

  test('対象がないときと読み込み中の表示', () => {
    assert.match(renderPlaceholder({ path: null }), /絶対パスを入力/);
    assert.match(renderPlaceholder({ path: '/a', error: null }), /読み込み中/);
    assert.equal(renderPlaceholder({ path: '/a', error: 'x' }), '');
  });
});

describe('renderApps', () => {
  test('登録がなければ空、選択中だけを押下状態にする', () => {
    assert.equal(renderApps({ paths: [], selected: null }), '');
    const html = renderApps({ paths: ['/x/a', '/x/b'], selected: '/x/b' });
    assert.ok(html.includes('data-select="/x/a" aria-pressed="false"'));
    assert.ok(html.includes('data-select="/x/b" aria-pressed="true"'));
    assert.ok(html.includes('aria-label="a を登録から削除"'));
  });

  test('入力由来の文字列をエスケープする', () => {
    const evil = '/tmp/"><img src=x onerror=alert(1)>\'';
    const html = renderApps({ paths: [evil], selected: evil });
    assert.ok(!html.includes('<img'));
    assert.ok(!html.includes('"><'));
    assert.ok(html.includes('&quot;&gt;&lt;img src=x onerror=alert(1)&gt;&#39;'));
  });
});
