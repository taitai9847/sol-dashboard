import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { readApp } from '../lib/read-app.js';

// sol の kickoff/plan-template.md と同じ書式。
const PLAN = `# 計画: sample

## 目的
サンプル

## 決定事項
### API: これはタスクではない

## 依存関係
\`\`\`
T1 ──► T2 ──► T3
\`\`\`

| id | 依存 | 触るファイル(予定) | 並列可 |
|---|---|---|---|
| T1 | なし | プロジェクト全体 | — |
| T2 | T1 | \`lib/\` | T3 と可 |
| T3 | T1、T2(取り込み後) | | 不可 |

## タスク
<進捗と証拠はここに書かない。\`/sol:build\` が \`.sol/state.json\` に記録する>

### T1: 骨組み
- 目的:
- 完了条件(実行で合否が出る形):
  - 単体: <コマンドと、通る条件>

\`\`\`
### T9: コードブロックの中の例
\`\`\`

### T2: 解析
### T3: 画面

## 止まる条件
- 同じタスクで 3 回失敗したら、止まって報告する。
`;

const task = (status, extra = {}) => ({
  status,
  attempts: 0,
  commit: null,
  evidence: [],
  error: null,
  baseCommit: null,
  branch: null,
  worktree: null,
  startedAt: null,
  updatedAt: null,
  ...extra,
});

const state = (statuses, extra = {}) => ({
  version: 1,
  plan: 'PLAN.md',
  baseBranch: 'main',
  updatedAt: '2026-01-02T03:04:05Z',
  tasks: Object.fromEntries(Object.entries(statuses).map(([id, status]) => [id, task(status)])),
  ...extra,
});

const dirs = [];
after(() => Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true }))));

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), 'sol-dashboard-'));
  dirs.push(dir);
  return dir;
}

// stateValue が文字列なら、そのまま state.json に書く。
async function app({ plan, stateValue } = {}) {
  const dir = await tempDir();
  if (plan !== undefined) await writeFile(path.join(dir, 'PLAN.md'), plan);
  if (stateValue !== undefined) {
    await mkdir(path.join(dir, '.sol'));
    const text = typeof stateValue === 'string' ? stateValue : JSON.stringify(stateValue);
    await writeFile(path.join(dir, '.sol', 'state.json'), text);
  }
  return dir;
}

const warnedFiles = (result) => [...new Set(result.warnings.map((w) => w.file))];

describe('phase', () => {
  const cases = [
    ['unplanned', {}],
    ['planned', { plan: PLAN }],
    ['done', { plan: PLAN, stateValue: state({ T1: 'done', T2: 'done', T3: 'done' }) }],
    ['in_progress', { plan: PLAN, stateValue: state({ T1: 'done', T2: 'blocked', T3: 'in_progress' }) }],
    ['blocked', { plan: PLAN, stateValue: state({ T1: 'done', T2: 'blocked' }) }],
    ['ready', { plan: PLAN, stateValue: state({ T1: 'done' }) }],
  ];
  for (const [phase, files] of cases) {
    test(phase, async () => {
      const result = await readApp(await app(files));
      assert.equal(result.phase, phase);
      assert.deepEqual(result.warnings, []);
    });
  }

  test('タスクが 1 つもなければ done にしない', async () => {
    assert.equal((await readApp(await app({ stateValue: state({}) }))).phase, 'ready');
  });
});

describe('中核の型', () => {
  test('計画のみなら、全タスクが todo', async () => {
    const dir = await app({ plan: PLAN });
    const todo = { status: 'todo', attempts: 0, commit: null, evidence: [], error: null, updatedAt: null };
    assert.deepEqual(await readApp(`${dir}/`), {
      path: dir,
      name: path.basename(dir),
      phase: 'planned',
      progress: { done: 0, total: 3 },
      updatedAt: null,
      tasks: [
        { id: 'T1', title: '骨組み', deps: [], ...todo },
        { id: 'T2', title: '解析', deps: ['T1'], ...todo },
        { id: 'T3', title: '画面', deps: ['T1', 'T2'], ...todo },
      ],
      warnings: [],
    });
  });

  test('state.json の値を読み、片方にしかないタスクも出す', async () => {
    const evidence = [{ command: 'npm test', result: '1 passed' }];
    const stateValue = state({ T1: 'done' });
    stateValue.tasks.T1 = task('done', { attempts: 2, commit: 'abc', evidence, error: null, updatedAt: 'x' });
    stateValue.tasks.constructor = task('blocked', { error: '失敗' });
    const result = await readApp(await app({ plan: PLAN, stateValue }));

    assert.equal(result.updatedAt, '2026-01-02T03:04:05Z');
    assert.deepEqual(result.progress, { done: 1, total: 4 });
    assert.deepEqual(result.tasks[0], {
      id: 'T1', title: '骨組み', deps: [], status: 'done', attempts: 2, commit: 'abc', evidence, error: null, updatedAt: 'x',
    });
    assert.equal(result.tasks[1].status, 'todo');
    assert.deepEqual(
      [result.tasks[3].id, result.tasks[3].title, result.tasks[3].error],
      ['constructor', 'constructor', '失敗'],
    );
  });

  test('BOM と CRLF の計画も読める', async () => {
    const result = await readApp(await app({ plan: `﻿${PLAN.replaceAll('\n', '\r\n')}` }));
    assert.deepEqual(result.tasks.map((t) => t.title), ['骨組み', '解析', '画面']);
    assert.deepEqual(result.tasks[2].deps, ['T1', 'T2']);
  });

  test('state.json の plan が指すファイルを読む', async () => {
    const dir = await app({ plan: PLAN, stateValue: state({}, { plan: 'docs/other.md' }) });
    await mkdir(path.join(dir, 'docs'));
    await writeFile(path.join(dir, 'docs', 'other.md'), PLAN.replace('骨組み', '別の計画'));
    assert.equal((await readApp(dir)).tasks[0].title, '別の計画');
  });
});

describe('壊れた入力は warnings に入れる', () => {
  for (const [label, text] of [['構文エラー', '{"tasks": '], ['空', ''], ['null', 'null'], ['配列', '[]']]) {
    test(`state.json が${label}`, async () => {
      const result = await readApp(await app({ plan: PLAN, stateValue: text }));
      assert.deepEqual(warnedFiles(result), ['.sol/state.json']);
      assert.equal(result.phase, 'ready');
      assert.equal(result.updatedAt, null);
      assert.equal(result.tasks.length, 3);
    });
  }

  test('state.json の値の形が想定外', async () => {
    const stateValue = {
      plan: 5,
      updatedAt: 1,
      tasks: {
        T1: null,
        T2: { status: 'finished', attempts: '1', commit: {}, evidence: [null, 'ok'], error: [] },
        T3: { status: 'done', evidence: 'ok' },
      },
    };
    const result = await readApp(await app({ plan: PLAN, stateValue }));
    assert.deepEqual(warnedFiles(result), ['.sol/state.json']);
    assert.equal(result.updatedAt, null);
    assert.deepEqual(result.tasks.map((t) => t.status), ['todo', 'todo', 'done']);
    assert.deepEqual([result.tasks[1].attempts, result.tasks[1].commit, result.tasks[1].evidence], [0, null, []]);
  });

  test('tasks がオブジェクトでない', async () => {
    const result = await readApp(await app({ plan: PLAN, stateValue: { tasks: [] } }));
    assert.deepEqual(warnedFiles(result), ['.sol/state.json']);
    assert.equal(result.tasks.length, 3);
  });

  test('state.json がディレクトリ', async () => {
    const dir = await app({ plan: PLAN });
    await mkdir(path.join(dir, '.sol', 'state.json'), { recursive: true });
    assert.deepEqual(warnedFiles(await readApp(dir)), ['.sol/state.json']);
  });

  test('PLAN.md がディレクトリや FIFO でも止まらない', async () => {
    const dir = await app();
    await mkdir(path.join(dir, 'PLAN.md'));
    const fifo = await app();
    execFileSync('mkfifo', [path.join(fifo, 'PLAN.md')]);
    for (const target of [dir, fifo]) {
      const result = await readApp(target);
      assert.equal(result.phase, 'planned');
      assert.deepEqual(warnedFiles(result), ['PLAN.md']);
    }
  });

  test('計画の形が想定外', async () => {
    assert.deepEqual(warnedFiles(await readApp(await app({ plan: '# メモ\n' }))), ['PLAN.md']);
    const result = await readApp(await app({ plan: '## タスク\n### T1: a\n### T1: b\n' }));
    assert.equal(result.warnings.length, 2);
    assert.deepEqual(result.tasks.map((t) => t.title), ['a']);
  });

  test('state.json があるのに計画がない', async () => {
    const result = await readApp(await app({ stateValue: state({ T1: 'done' }) }));
    assert.deepEqual(warnedFiles(result), ['PLAN.md']);
    assert.equal(result.phase, 'done');
  });
});

describe('対象ディレクトリの外の計画は読まない', () => {
  async function outsidePlan() {
    const file = path.join(await tempDir(), 'PLAN.md');
    await writeFile(file, PLAN);
    return file;
  }

  async function assertNotRead(dir, name) {
    const result = await readApp(dir);
    assert.deepEqual(warnedFiles(result), [name]);
    assert.match(result.warnings[0].message, /外/);
    assert.deepEqual(result.tasks.map((t) => t.title), ['T1']);
  }

  test('plan が相対パスや絶対パスで外を指す', async () => {
    const outside = await outsidePlan();
    for (const plan of [`../${path.basename(path.dirname(outside))}/PLAN.md`, outside, '../missing.md']) {
      await assertNotRead(await app({ stateValue: state({ T1: 'todo' }, { plan }) }), plan);
    }
  });

  test('ファイルのシンボリックリンクが外を指す', async () => {
    const dir = await app({ stateValue: state({ T1: 'todo' }) });
    await symlink(await outsidePlan(), path.join(dir, 'PLAN.md'));
    await assertNotRead(dir, 'PLAN.md');
  });

  test('途中のディレクトリのシンボリックリンクが外を指す', async () => {
    const dir = await app({ stateValue: state({ T1: 'todo' }, { plan: 'docs/PLAN.md' }) });
    await symlink(path.dirname(await outsidePlan()), path.join(dir, 'docs'));
    await assertNotRead(dir, 'docs/PLAN.md');
  });

  test('対象ディレクトリ自体がリンクなら、中の計画は読む', async () => {
    const link = path.join(await tempDir(), 'link');
    await symlink(await app({ plan: PLAN }), link);
    const result = await readApp(link);
    assert.deepEqual(result.warnings, []);
    assert.equal(result.tasks.length, 3);
  });
});

test('ディレクトリでなければ例外', async () => {
  const dir = await app({ plan: PLAN });
  await assert.rejects(readApp(path.join(dir, 'missing')), { code: 'ENOENT' });
  await assert.rejects(readApp(path.join(dir, 'PLAN.md')), { code: 'ENOTDIR' });
});
