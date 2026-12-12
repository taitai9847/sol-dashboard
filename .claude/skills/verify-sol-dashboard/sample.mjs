// 確認用のサンプルアプリ(PLAN.md と .sol/state.json)を作り、状態を書き換える。
//   node sample.mjs create <dir>
//   node sample.mjs set <dir> <taskId> <status> [updatedAt(ISO 8601)]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

const TASKS = [
  { id: 'T1', title: '骨組みを作る', deps: 'なし', status: 'done', attempts: 1, commit: 'abc1234',
    evidence: [{ command: 'npm test', result: '3 件すべて成功' }] },
  { id: 'T2', title: '一覧を表示する', deps: 'T1', status: 'in_progress', attempts: 1 },
  { id: 'T3', title: '外部 API をつなぐ', deps: 'T1', status: 'blocked', attempts: 3,
    error: 'API キーがなく、接続テストが 3 回失敗した' },
  { id: 'T4', title: '<script>alert(1)</script> を含むタイトル', deps: 'T2、T3', status: 'todo', attempts: 0 },
];

function plan(name) {
  return `# 計画: ${name}

## 目的
確認用のサンプル。

## 依存関係
| id | 依存 | 触るファイル(予定) | 並列可 |
|---|---|---|---|
${TASKS.map((t) => `| ${t.id} | ${t.deps} | \`src/\` | — |`).join('\n')}

## タスク
${TASKS.map((t) => `### ${t.id}: ${t.title}\n- 目的: サンプル。`).join('\n\n')}
`;
}

function state() {
  const at = now();
  const tasks = TASKS.map((t) => {
    const started = t.status === 'todo' ? null : at;
    return [t.id, {
      status: t.status, attempts: t.attempts, commit: t.commit ?? null, evidence: t.evidence ?? [],
      error: t.error ?? null, baseCommit: null, branch: null, worktree: null,
      startedAt: started, updatedAt: started,
    }];
  });
  return { version: 1, plan: 'PLAN.md', baseBranch: 'main', updatedAt: at, tasks: Object.fromEntries(tasks) };
}

const [command, dir, taskId, status, updatedAt] = process.argv.slice(2);
const stateFile = dir && path.join(dir, '.sol', 'state.json');
const writeState = (value) => writeFile(stateFile, `${JSON.stringify(value, null, 2)}\n`);

if (command === 'create' && dir) {
  await mkdir(path.join(dir, '.sol'), { recursive: true });
  // 既存のファイルは上書きしない(実在のアプリを指定した場合の保護)。
  await writeFile(path.join(dir, 'PLAN.md'), plan(path.basename(path.resolve(dir))), { flag: 'wx' });
  await writeFile(stateFile, `${JSON.stringify(state(), null, 2)}\n`, { flag: 'wx' });
  console.log(path.resolve(dir));
} else if (command === 'set' && dir && ['todo', 'in_progress', 'done', 'blocked'].includes(status)) {
  const value = JSON.parse(await readFile(stateFile, 'utf8'));
  if (!value.tasks[taskId]) throw new Error(`タスクがない: ${taskId}`);
  value.updatedAt = updatedAt ?? now();
  Object.assign(value.tasks[taskId], { status, updatedAt: value.updatedAt });
  await writeState(value);
  console.log(`${taskId} -> ${status}`);
} else {
  console.error('使い方: sample.mjs create <dir> | set <dir> <taskId> <todo|in_progress|done|blocked> [updatedAt]');
  process.exit(1);
}
