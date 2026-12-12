import { renderApp, renderNotice, renderPlaceholder } from './render.js';
import { createWatcher } from './watcher.js';

const form = document.querySelector('#path-form');
const input = document.querySelector('#path');
const notice = document.querySelector('#notice');
const dashboard = document.querySelector('#dashboard');

// 同じ内容では DOM を作り直さない(選択範囲が消え、警告が読み上げ直されるのを防ぐ)。
const drawn = new Map();
function setHtml(element, html) {
  if (drawn.get(element) === html) return;
  drawn.set(element, html);
  element.innerHTML = html;
}

const watcher = createWatcher({
  onChange(view) {
    setHtml(notice, renderNotice(view));
    setHtml(dashboard, view.app ? renderApp(view.app) : renderPlaceholder(view));
  },
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const path = input.value.trim();
  if (path) watcher.watch(path);
});
