// 1 つのパスを繰り返し取得して、画面に出す内容(view)を組み立てる。DOM に依存しない。
// view = { path, app, error, keptWarnings }

const STATE_FILE = '.sol/state.json';

const hasStateWarning = (app) => app.warnings.some((warning) => warning.file === STATE_FILE);

const emptyView = (path) => ({ path, app: null, error: null, keptWarnings: null });

// state.json が読めない応答は、正しく読めた直前の表示があればそれを残す。
export function receiveApp(view, app) {
  if (hasStateWarning(app) && view.app && !hasStateWarning(view.app)) {
    return { ...view, error: null, keptWarnings: app.warnings };
  }
  return { ...view, app, error: null, keptWarnings: null };
}

function describeError(error) {
  if (error.name === 'TimeoutError') return 'サーバーから応答がありません';
  if (error.name === 'TypeError') return 'サーバーに接続できません';
  return error.message;
}

export function createWatcher({
  onChange,
  fetch = (...args) => globalThis.fetch(...args),
  interval = 2000,
  timeout = 10000,
}) {
  let view = emptyView(null);
  let controller = null;
  let timer = null;

  async function request(path, signal) {
    const response = await fetch(`/api/app?path=${encodeURIComponent(path)}`, {
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body) throw new Error(body?.error ?? `HTTP ${response.status}`);
    return body;
  }

  async function poll(path, signal) {
    let next;
    try {
      const app = await request(path, signal);
      next = () => receiveApp(view, app);
    } catch (error) {
      next = () => ({ ...view, error: describeError(error), keptWarnings: null });
    }
    // 切り替え後に届いた、前のパスの応答は捨てる。
    if (signal.aborted) return;
    view = next();
    timer = setTimeout(poll, interval, path, signal);
    onChange(view);
  }

  function stop() {
    controller?.abort();
    clearTimeout(timer);
  }

  // 表示対象を切り替える。前のパスの表示は残さない。
  function watch(path) {
    stop();
    controller = new AbortController();
    view = emptyView(path);
    onChange(view);
    poll(path, controller.signal);
  }

  return { watch, stop };
}
