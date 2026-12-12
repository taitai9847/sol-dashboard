import { addApp, loadRegistry, removeApp, saveRegistry, selectApp } from './registry.js';
import { renderApp, renderApps, renderNotice, renderPlaceholder } from './render.js';
import { createWatcher } from './watcher.js';

const form = document.querySelector('#path-form');
const input = document.querySelector('#path');
const apps = document.querySelector('#apps');
const notice = document.querySelector('#notice');
const dashboard = document.querySelector('#dashboard');
const toggle = document.querySelector('#sidebar-toggle');
const sidebarBody = document.querySelector('#sidebar-body');

const SIDEBAR_KEY = 'sol-dashboard.sidebar';

function showSidebar(open) {
  sidebarBody.hidden = !open;
  document.body.classList.toggle('sidebar-closed', !open);
  toggle.ariaExpanded = String(open);
  toggle.ariaLabel = toggle.title = open ? '左ペインを閉じる' : '左ペインを開く';
}

toggle.addEventListener('click', () => {
  const open = sidebarBody.hidden;
  showSidebar(open);
  try {
    localStorage.setItem(SIDEBAR_KEY, open ? 'open' : 'closed');
  } catch {
    // 保存できなくても、開閉はできる。
  }
});

try {
  showSidebar(localStorage.getItem(SIDEBAR_KEY) !== 'closed');
} catch {
  // 読めなければ開いたままにする。
}

// 同じ内容では DOM を作り直さない(選択範囲が消え、警告が読み上げ直されるのを防ぐ)。
const drawn = new Map();
function setHtml(element, html) {
  if (drawn.get(element) === html) return;
  drawn.set(element, html);
  element.innerHTML = html;
}

function show(view) {
  setHtml(notice, renderNotice(view));
  // 描き直しても、依存マップの横スクロールは保つ。
  const left = dashboard.querySelector('.graph')?.scrollLeft ?? 0;
  setHtml(dashboard, view.app ? renderApp(view.app) : renderPlaceholder(view));
  const graph = dashboard.querySelector('.graph');
  if (graph) graph.scrollLeft = left;
}

const watcher = createWatcher({ onChange: show });
let registry = loadRegistry(localStorage);

function update(next) {
  registry = next;
  saveRegistry(localStorage, registry);
  setHtml(apps, renderApps(registry));
}

// 選択中のアプリを表示する。登録がなければ、最初の画面に戻す。
function open() {
  if (registry.selected) {
    watcher.watch(registry.selected);
  } else {
    watcher.stop();
    show({ path: null, app: null, error: null, keptWarnings: null });
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const next = addApp(registry, input.value);
  if (next === registry) return;
  update(next);
  input.value = '';
  open();
});

apps.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const { select, remove } = button.dataset;
  if (select === registry.selected) return;
  const previous = registry.selected;
  update(remove === undefined ? selectApp(registry, select) : removeApp(registry, remove));
  // ボタンを作り直したので、キーボードの位置を戻す。
  (apps.querySelector('[aria-pressed="true"]') ?? input).focus();
  if (registry.selected !== previous) open();
});

update(registry);
open();
