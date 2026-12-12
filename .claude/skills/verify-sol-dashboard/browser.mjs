// ヘッドレス Chrome を DevTools Protocol で操作する。依存パッケージなし。
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export async function openPage(url) {
  const profile = await mkdtemp(path.join(tmpdir(), 'verify-chrome-'));
  const chrome = spawn(
    CHROME,
    ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'],
    { stdio: 'ignore' },
  );
  let spawnError;
  chrome.on('error', (error) => (spawnError = error));
  const exited = new Promise((resolve) => chrome.once('close', resolve));

  async function close() {
    chrome.kill();
    await exited;
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  async function poll(probe, what, timeout = 10000) {
    const deadline = Date.now() + timeout;
    for (;;) {
      if (spawnError) throw spawnError;
      const value = await probe().catch(() => null);
      if (value) return value;
      if (Date.now() > deadline) throw new Error(`タイムアウト: ${what}`);
      await sleep(100);
    }
  }

  try {
    const port = await poll(
      async () => (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0],
      'Chrome の起動',
    );
    const target = await poll(
      async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'),
      'ページの取得',
    );
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
    const pending = new Map();
    const errors = [];
    let id = 0;
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description);
      if (message.method === 'Page.javascriptDialogOpening') {
        // 開いたままだと以降の評価が返らないので、記録して閉じる。
        errors.push(`dialog: ${message.params.message}`);
        send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
      }
      pending.get(message.id)?.(message);
    };
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`応答がない: ${method}`)), 10000);
        pending.set(++id, (m) => {
          clearTimeout(timer);
          if (m.error) reject(new Error(m.error.message));
          else resolve(m.result);
        });
        socket.send(JSON.stringify({ id, method, params }));
      });

    // ページ内で JavaScript の式を評価して値を返す。
    async function evaluate(expression) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    }

    async function loaded() {
      await poll(() => evaluate("!window.__old && document.readyState === 'complete'"), '読み込み');
    }

    await send('Runtime.enable');
    await send('Page.enable');
    const { errorText } = await send('Page.navigate', { url });
    if (errorText) throw new Error(`${url} を開けない: ${errorText}`);
    await poll(() => evaluate("location.href !== 'about:blank' && document.readyState === 'complete'"), '読み込み');

    return {
      errors,
      evaluate,
      // 式が真になるまで待つ。timeout はミリ秒。
      waitFor: (expression, timeout = 5000) => poll(() => evaluate(expression), expression, timeout),
      async reload() {
        await evaluate('window.__old = true');
        await send('Page.reload');
        await loaded();
      },
      async screenshot(file) {
        const { data } = await send('Page.captureScreenshot', { captureBeyondViewport: true });
        await writeFile(file, Buffer.from(data, 'base64'));
      },
      async close() {
        socket.close();
        await close();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
