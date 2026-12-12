// API の応答と登録を HTML 文字列にする。DOM に依存しない。ファイル由来と入力由来の文字列はすべて escapeHtml を通す。
import { NODE, layoutGraph } from './graph.js';
import { appLabels } from './registry.js';

const PHASES = {
  unplanned: '未計画',
  planned: '計画済み',
  ready: '着手可能',
  in_progress: '進行中',
  blocked: 'ブロック中',
  done: '完了',
};
const STATUSES = { todo: '未着手', in_progress: '進行中', done: '完了', blocked: 'ブロック' };
const STALE_MS = 30 * 60 * 1000;
// 色だけに頼らず、形でも状態を区別する。色は CSS の currentColor。
const ICONS = {
  todo: '<circle cx="8" cy="8" r="6"/>',
  in_progress: '<circle cx="8" cy="8" r="6"/><circle class="fill" cx="8" cy="8" r="3"/>',
  done: '<circle class="fill" cx="8" cy="8" r="7"/><path class="mark" d="M5 8.2l2.1 2.1L11.2 6"/>',
  blocked: '<circle cx="8" cy="8" r="6"/><path d="M3.8 3.8l8.4 8.4"/>',
};
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ESCAPES[char]);

const label = (labels, key) => escapeHtml(Object.hasOwn(labels, key) ? labels[key] : key);

const pad = (number) => String(number).padStart(2, '0');

// 日時として読めない値は、そのまま表示する。
function time(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return escapeHtml(value);
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  return `<time datetime="${escapeHtml(value)}">${day} ${clock}</time>`;
}

const icon = (status) =>
  `<svg class="state-icon status-${escapeHtml(status)}" viewBox="0 0 16 16" aria-hidden="true">${Object.hasOwn(ICONS, status) ? ICONS[status] : ICONS.todo}</svg>`;

const isStale = (task, now) => task.status === 'in_progress' && now - Date.parse(task.updatedAt) >= STALE_MS;

// 帯と件数は、左から完了、進行中、ブロック、未着手の順。
const ORDER = ['done', 'in_progress', 'blocked', 'todo'];

function renderProgress({ progress: { done, total }, tasks }) {
  const percent = total ? Math.floor((done / total) * 100) : 0;
  const counts = ORDER.map((status) => [status, tasks.filter((task) => task.status === status).length]);
  const segments = counts
    .filter(([status, count]) => status !== 'todo' && count)
    .map(([status, count]) => `<span class="status-${status}" style="width:${(count / tasks.length) * 100}%"></span>`)
    .join('');
  const legend = counts
    .map(([status, count]) => `<li>${icon(status)} ${STATUSES[status]} <b>${count}</b></li>`)
    .join('');
  return `<div class="card progress">
<p class="progress-figure"><strong>${percent}%</strong> <span>${escapeHtml(done)} / ${escapeHtml(total)} タスク完了</span></p>
<div class="bar" role="progressbar" aria-label="進捗率" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}">${segments}</div>
<ul class="counts">${legend}</ul>
</div>`;
}

// 同じ情報は下の一覧にもあるので、線は飾りとして読み上げない。
function renderGraph(tasks, now) {
  const graph = layoutGraph(tasks);
  if (!graph) return '';
  const edges = graph.edges.map(({ path }) => `<path d="${path}"/>`).join('');
  const nodes = graph.nodes
    .map(({ task, x, y }) => {
      const stale = isStale(task, now);
      return `<li class="node status-${escapeHtml(task.status)}${stale ? ' stale-node' : ''}" title="${escapeHtml(task.title)}" style="left:${x}px;top:${y}px;width:${NODE.width}px;height:${NODE.height}px">
<p>${icon(task.status)}<b>${escapeHtml(task.id)}</b><span class="state">${stale ? '更新なし' : label(STATUSES, task.status)}</span></p>
<p class="node-title">${escapeHtml(task.title)}</p>
</li>`;
    })
    .join('');
  return `<section class="card">
<h3 class="card-title">依存マップ</h3>
<div class="graph" tabindex="0" role="region" aria-label="依存マップ">
<div class="graph-canvas" style="width:${graph.width}px;height:${graph.height}px">
<svg width="${graph.width}" height="${graph.height}" aria-hidden="true">${edges}</svg>
<ul>${nodes}</ul>
</div>
</div>
</section>`;
}

function renderEvidence(evidence) {
  if (evidence.length === 0) return '';
  const items = evidence
    .map(({ command, result }) => `<li><code>${escapeHtml(command)}</code><span>${escapeHtml(result)}</span></li>`)
    .join('');
  return `<div class="evidence"><span>証拠</span><ul>${items}</ul></div>`;
}

// data-label は、狭い画面で列見出しの代わりに出す。
const COLUMNS = ['状態', 'タスク', '依存', '試行', 'コミット', '最終更新'];

function renderTask(task, now) {
  const stale = isStale(task, now);
  const errorLabel = task.status === 'blocked' ? 'ブロック理由' : 'エラー';
  const cells = [
    `<span class="badge">${icon(task.status)}${label(STATUSES, task.status)}</span>`,
    `<p class="task-title"><span class="task-id">${escapeHtml(task.id)}</span> ${escapeHtml(task.title)}</p>
${stale ? '<p class="stale">30 分以上更新がありません。止まっていないか確認してください。</p>' : ''}
${task.error ? `<p class="error"><b>${errorLabel}</b> ${escapeHtml(task.error)}</p>` : ''}
${renderEvidence(task.evidence)}`,
    task.deps.length ? escapeHtml(task.deps.join(', ')) : 'なし',
    `${escapeHtml(task.attempts)} 回`,
    task.commit ? `<code>${escapeHtml(task.commit)}</code>` : 'なし',
    task.updatedAt ? time(task.updatedAt) : 'なし',
  ];
  return `<tr class="task status-${escapeHtml(task.status)}${stale ? ' stale-row' : ''}">${cells
    .map((cell, i) => `<td data-label="${COLUMNS[i]}">${cell}</td>`)
    .join('')}</tr>`;
}

export function renderApp(app, now = Date.now()) {
  const tasks = app.tasks.length
    ? `<table class="tasks">
<thead><tr>${COLUMNS.map((name) => `<th scope="col">${name}</th>`).join('')}</tr></thead>
<tbody>${app.tasks.map((task) => renderTask(task, now)).join('\n')}</tbody>
</table>`
    : '<p class="empty">タスクはまだありません。</p>';
  return `<section class="summary">
<div class="title-row">
<h2>${escapeHtml(app.name)}</h2>
<p class="phase phase-${escapeHtml(app.phase)}">段階: <strong>${label(PHASES, app.phase)}</strong></p>
</div>
<p class="meta"><code>${escapeHtml(app.path)}</code></p>
<p class="meta">最終更新: ${app.updatedAt ? time(app.updatedAt) : 'なし'}</p>
</section>
${renderProgress(app)}
${renderGraph(app.tasks, now)}
<section class="card">
<h3 class="card-title">タスク</h3>
${tasks}
</section>`;
}

export function renderPlaceholder({ path, error }) {
  if (!path) return '<p class="empty">アプリの絶対パスを入力すると、開発状況を表示します。</p>';
  return error ? '' : '<p class="empty">読み込み中です。</p>';
}

// 切り替えと削除のボタン。registry は registry.js の形。
export function renderApps({ paths, selected }) {
  if (paths.length === 0) return '';
  const labels = appLabels(paths);
  const items = paths.map((path, i) => {
    const value = escapeHtml(path);
    const name = escapeHtml(labels[i]);
    return `<li>
<button type="button" class="app-select" data-select="${value}" aria-pressed="${path === selected}" title="${value}">${name}</button>
<button type="button" class="app-remove" data-remove="${value}" aria-label="${name} を登録から削除" title="登録から削除">×</button>
</li>`;
  });
  return `<ul>${items.join('')}</ul>`;
}

// view は watcher.js が組み立てる。
export function renderNotice({ app, error, keptWarnings }) {
  let heading = '';
  let warnings = app?.warnings ?? [];
  if (error) {
    heading = `取得に失敗しました: ${escapeHtml(error)}${app ? '。直前の表示を残しています。' : ''}`;
  } else if (keptWarnings) {
    heading = '.sol/state.json を正しく読めません。直前の表示を残しています。';
    warnings = keptWarnings;
  } else if (warnings.length) {
    heading = '読み取りで問題がありました。';
  }
  if (!heading) return '';
  const items = warnings
    .map(({ file, message }) => `<li><code>${escapeHtml(file)}</code> ${escapeHtml(message)}</li>`)
    .join('');
  return `<div class="warning"><p><strong>警告</strong> ${heading}</p>${items ? `<ul>${items}</ul>` : ''}</div>`;
}
