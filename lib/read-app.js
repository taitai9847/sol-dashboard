import { lstat, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { parsePlan } from './parse-plan.js';

const STATE_FILE = '.sol/state.json';
const DEFAULT_PLAN = 'PLAN.md';
const STATUSES = ['todo', 'in_progress', 'done', 'blocked'];

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isMissing = (error) => error.code === 'ENOENT' || error.code === 'ENOTDIR';
const isOutside = (root, file) => {
  const relative = path.relative(root, file);
  return relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
};

async function readText(file) {
  // FIFO などは読み込みが終わらないので、通常のファイルだけを読む。
  if (!(await stat(file)).isFile()) throw new Error('通常のファイルではありません');
  return readFile(file, 'utf8');
}

// 戻り値の exists は「ファイルがあるか」、value は読めなければ null。
async function readState(root, warn) {
  let text;
  try {
    text = await readText(path.join(root, STATE_FILE));
  } catch (error) {
    if (isMissing(error)) return { exists: false, value: null };
    warn(STATE_FILE, `読めません: ${error.message}`);
    return { exists: true, value: null };
  }
  try {
    const value = JSON.parse(text.replace(/^﻿/, ''));
    if (isObject(value)) return { exists: true, value };
    warn(STATE_FILE, 'JSON がオブジェクトではありません');
  } catch (error) {
    warn(STATE_FILE, `JSON として読めません: ${error.message}`);
  }
  return { exists: true, value: null };
}

async function readPlan(root, name, required, warn) {
  const file = path.resolve(root, name);
  const outside = () => warn(name, '対象ディレクトリの外を指すので読みません');
  try {
    const realRoot = await realpath(root);
    const realFile = await realpath(file);
    if (isOutside(realRoot, realFile)) {
      outside();
      return { exists: true, plan: null };
    }
    return { exists: true, plan: parsePlan(await readText(realFile)) };
  } catch (error) {
    if (!isMissing(error)) {
      warn(name, `読めません: ${error.message}`);
      return { exists: true, plan: null };
    }
    if (isOutside(root, file)) outside();
    else if (await lstat(file).then(() => true, () => false)) warn(name, 'リンク先がありません');
    else if (required) warn(name, '計画ファイルがありません');
    else return { exists: false, plan: null };
    return { exists: true, plan: null };
  }
}

// null と省略は「値なし」。型が違う値は警告して捨てる。
function field(source, key, isValid, fallback, warn) {
  const value = source[key];
  if (value === undefined || value === null) return fallback;
  if (isValid(value)) return value;
  warn(`${key} の形が想定外です`);
  return fallback;
}

const isString = (value) => typeof value === 'string';
const isCount = (value) => Number.isInteger(value) && value >= 0;
const isEvidence = (value) => isObject(value) && isString(value.command) && isString(value.result);

function stateFields(entry, warn) {
  let source = entry ?? {};
  if (entry !== undefined) {
    if (!isObject(entry)) {
      warn('オブジェクトではありません');
      source = {};
    } else if (!STATUSES.includes(entry.status)) {
      warn(`status が想定外です: ${JSON.stringify(entry.status)}`);
    }
  }
  const evidence = field(source, 'evidence', Array.isArray, [], warn);
  if (!evidence.every(isEvidence)) warn('evidence に想定外の要素があります');
  return {
    status: STATUSES.includes(source.status) ? source.status : 'todo',
    attempts: field(source, 'attempts', isCount, 0, warn),
    commit: field(source, 'commit', isString, null, warn),
    evidence: evidence.filter(isEvidence).map(({ command, result }) => ({ command, result })),
    error: field(source, 'error', isString, null, warn),
    updatedAt: field(source, 'updatedAt', isString, null, warn),
  };
}

function buildTasks(plan, stateTasks, warn) {
  const titles = plan?.tasks ?? new Map();
  // Map にするのは、"constructor" のような id がプロトタイプを引かないようにするため。
  const entries = new Map(Object.entries(stateTasks));
  return [...new Set([...titles.keys(), ...entries.keys()])].map((id) => ({
    id,
    title: titles.get(id) ?? id,
    deps: plan?.deps?.get(id) ?? [],
    ...stateFields(entries.get(id), (message) => warn(STATE_FILE, `${id}: ${message}`)),
  }));
}

function phaseOf(planExists, stateExists, tasks) {
  if (!stateExists) return planExists ? 'planned' : 'unplanned';
  if (tasks.length > 0 && tasks.every((task) => task.status === 'done')) return 'done';
  if (tasks.some((task) => task.status === 'in_progress')) return 'in_progress';
  if (tasks.some((task) => task.status === 'blocked')) return 'blocked';
  return 'ready';
}

// dir がない、またはディレクトリでないときは例外(code は ENOENT か ENOTDIR)。
// それ以外の問題は例外にせず、warnings に入れる。
export async function readApp(dir) {
  const root = path.resolve(dir);
  if (!(await stat(root)).isDirectory()) {
    throw Object.assign(new Error(`ディレクトリではありません: ${root}`), { code: 'ENOTDIR' });
  }

  const warnings = [];
  const warn = (file, message) => warnings.push({ file, message });
  const state = await readState(root, warn);
  const stateWarn = (message) => warn(STATE_FILE, message);
  const source = state.value ?? {};

  const planName = field(source, 'plan', (v) => isString(v) && v !== '' && !v.includes('\0'), DEFAULT_PLAN, stateWarn);
  const { exists: planExists, plan } = await readPlan(root, planName, state.exists, warn);
  if (plan) {
    if (plan.tasks.size === 0) warn(planName, 'タスクの見出し(### <id>: <タイトル>)がありません');
    else if (!plan.deps) warn(planName, '依存関係の表がありません');
    for (const id of plan.duplicates) warn(planName, `タスク ${id} の見出しが重複しています`);
  }

  if (state.value && !isObject(source.tasks)) stateWarn('tasks がオブジェクトではありません');
  const tasks = buildTasks(plan, isObject(source.tasks) ? source.tasks : {}, warn);

  return {
    path: root,
    name: path.basename(root) || root,
    phase: phaseOf(planExists, state.exists, tasks),
    progress: { done: tasks.filter((task) => task.status === 'done').length, total: tasks.length },
    updatedAt: field(source, 'updatedAt', isString, null, stateWarn),
    tasks,
    warnings,
  };
}
