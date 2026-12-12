---
name: verify-sol-dashboard
description: sol-dashboard の変更を実際に動かして確かめるとき。サーバーの起動と停止、サンプルアプリの作成、ヘッドレス Chrome での画面操作を行う。
---

# verify-sol-dashboard

コマンドは、確認したいコードのリポジトリ直下(worktree ならその直下)で実行する。必要なのは Node.js 24.2 以上と `curl`、画面の確認には Google Chrome。

## 1. 準備と起動

シェルの変数は呼び出しをまたぐと消えることがある。最初に出力される `WORK=...` を控え、以降の各コマンドの先頭で設定し直す。

```sh
WORK=$(mktemp -d "${TMPDIR:-/tmp}/verify-sol.XXXXXX")
echo "WORK=$WORK"
PORT=0 nohup node server.js > "$WORK/server.log" 2>&1 &
echo $! > "$WORK/server.pid"
for i in $(seq 50); do grep -q http "$WORK/server.log" && break; sleep 0.1; done
cat "$WORK/server.log"
```

`PORT=0` は空きポートを使う指定。ログの `sol-dashboard: http://127.0.0.1:<port>/` が接続先になる。以降は次で取り出す。

```sh
URL=$(grep -o 'http://127.0.0.1:[0-9]*' "$WORK/server.log")
```

利用者と同じ起動方法は `npm start`(ポート 4321)。起動方法そのものを変えた場合だけ、それも確かめる。停止しやすいように、ふだんは `node server.js` を直接起動する。

## 2. サンプルアプリ

```sh
SKILL=$PWD/.claude/skills/verify-sol-dashboard
node "$SKILL/sample.mjs" create "$WORK/app-a"
node "$SKILL/sample.mjs" create "$WORK/app-b"   # 切り替えの確認用
```

初期状態は 4 タスクで、T1 `done`、T2 `in_progress`、T3 `blocked`(理由あり)、T4 `todo`(タイトルに `<script>` を含む)。`phase` は `in_progress`、進捗は 1/4。

状態の書き換え:

```sh
node "$SKILL/sample.mjs" set "$WORK/app-a" T2 done                          # 2/4、phase は blocked になる
node "$SKILL/sample.mjs" set "$WORK/app-a" T2 in_progress 2020-01-01T00:00:00Z  # 30 分以上更新がない状態
```

ほかの `phase` は、`set` の組み合わせと、`.sol/state.json`(`planned`)や `PLAN.md` も含めた削除(`unplanned`)で作る。

## 3. 機能の一覧

| 機能 | 操作 | 合格 | 実装 |
|---|---|---|---|
| A. 起動と 1 ページの配信 | `GET /` | 200、`text/html`、見出し `sol-dashboard` | T1 で実装済み |
| B. アクセス制限 | 不正な `Host`、`public/` の外のパス | 403、404 | T1 で実装済み |
| C. API | `GET /api/app?path=` | 200 と中核の型。相対パス 400、ないディレクトリ 404 | T4 で実装済み |
| D. ダッシュボード | パスを入力して「表示」 | 段階、進捗、タスク、ブロック理由、証拠、最終更新が出る | T5 で実装済み |
| E. 自動更新 | `state.json` を書き換える | 再読み込みなしで 5 秒以内に表示が変わる | T5 で実装済み |
| F. アプリの切り替え | 2 つ登録してトグル | 表示が入れ替わり、再読み込み後も残る | **未実装(T6)** |

未実装の手順(F)は `PLAN.md` の記述から書いたもので、一度も通していない。実装されたら、実際の URL、要素、文言に合わせて直し、表の「実装」を更新する。未実装の間は失敗するのが正しい。

## 4. 確認手順

### A. 起動と配信(実装済み)

```sh
curl -sS -o "$WORK/index.html" -w '%{http_code} %{content_type}\n' "$URL/"   # 200 text/html; charset=utf-8
grep '<h1>' "$WORK/index.html"
```

画面として開いて確かめる場合:

```sh
cat > "$WORK/a.mjs" <<'EOF'
const { openPage } = await import(`${process.env.SKILL}/browser.mjs`);
const page = await openPage(process.env.URL);
try {
  console.log(await page.evaluate("document.querySelector('h1').textContent"));
  await page.screenshot(`${process.env.WORK}/a.png`);
  console.log('errors:', page.errors);
} finally {
  await page.close();
}
EOF
SKILL=$SKILL URL=$URL WORK=$WORK node "$WORK/a.mjs"
```

合格は、`sol-dashboard` が出力され、`errors` が空。`$WORK/a.png` を Read で開いて見た目も確かめる。

### B. アクセス制限(実装済み)

```sh
curl -sS -o /dev/null -w '%{http_code}\n' -H 'Host: example.com' "$URL/"          # 403
curl -sS -o /dev/null -w '%{http_code}\n' --path-as-is "$URL/%2e%2e/server.js"   # 404
```

### C. API(実装済み)

```sh
find "$WORK/app-a" -type f -exec shasum {} + | sort > "$WORK/before.sum"
curl -sS -w '\n%{http_code}\n' "$URL/api/app?path=$WORK/app-a"         # 200。phase=in_progress、progress={done:1,total:4}
curl -sS -w '\n%{http_code}\n' "$URL/api/app?path=relative/dir"        # 400 と { error }
curl -sS -w '\n%{http_code}\n' "$URL/api/app?path=$WORK/no-such-dir"   # 404 と { error }
find "$WORK/app-a" -type f -exec shasum {} + | sort | diff "$WORK/before.sum" -   # 差分なし
```

`$WORK` に空白などの URL で使えない文字があれば、`curl -G --data-urlencode "path=..."` を使う。

### D・E. ダッシュボードと自動更新(実装済み)

要素は、入力欄 `#path`、フォーム `#path-form`、警告 `#notice`、表示 `#dashboard`。進捗率は `[role=progressbar]` の `aria-valuenow`。新しい `app-a`(2 の初期状態)を使う。

```sh
cat > "$WORK/de.mjs" <<'EOF'
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const { openPage } = await import(`${process.env.SKILL}/browser.mjs`);
const { SKILL, URL: url, WORK } = process.env;
const dir = `${WORK}/app-a`;
const set = (...args) => execFileSync('node', [`${SKILL}/sample.mjs`, 'set', dir, ...args]);
const page = await openPage(url);
const submit = (value) => page.evaluate(`document.querySelector('#path').value = ${JSON.stringify(value)}; document.querySelector('#path-form').requestSubmit()`);
const percent = "document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')";
const noticeHas = (words) => `document.querySelector('#notice').innerText.includes('${words}')`;
async function wait(label, expression) {
  await page.waitFor(expression, 5000);
  console.log('OK', label);
}
try {
  await submit(dir);
  await wait('表示', "document.body.innerText.includes('一覧を表示する')");
  console.log(await page.evaluate('document.body.innerText'));
  await page.screenshot(`${WORK}/d.png`);
  await page.evaluate('window.__marker = 1');
  set('T2', 'done');
  await wait('done で 25% から 50%', `${percent} === '50'`);
  console.log('再読み込みなし:', await page.evaluate('window.__marker === 1'));
  set('T2', 'in_progress', '2020-01-01T00:00:00Z');
  await wait('30 分の警告', "document.body.innerText.includes('30 分以上更新がありません')");
  writeFileSync(`${dir}/.sol/state.json`, '{broken');
  await wait('壊れた state.json の警告', noticeHas('直前の表示を残しています'));
  console.log('進捗率は直前のまま:', await page.evaluate(percent));
  await page.screenshot(`${WORK}/e.png`);
  await submit(`${WORK}/no-such-dir`);
  await wait('404 の警告', noticeHas('ディレクトリがありません'));
  console.log('前のアプリの表示なし:', await page.evaluate("!document.body.innerText.includes('一覧を表示する')"));
  await submit(`${WORK}/app-b`);
  await wait('app-b に切り替え', "document.querySelector('h2')?.textContent === 'app-b'");
  console.log('errors:', page.errors);
} finally {
  await page.close();
}
EOF
SKILL=$SKILL URL=$URL WORK=$WORK node "$WORK/de.mjs"
```

合格は次のすべて。

- `OK` が 6 行。`再読み込みなし` と `前のアプリの表示なし` が `true`、`進捗率は直前のまま` が `25`。
- 出力された画面の文字に、段階(進行中)、`25%` と `1 / 4`、4 タスク、T3 のブロック理由、T1 の証拠、最終更新がある。`<script>` は文字として表示され、`errors` が空(`dialog:` がない)。
- `$WORK/d.png`(通常)と `$WORK/e.png`(警告あり)を Read で開き、崩れがないことを確かめる。大きすぎて開けない場合は `sips -Z 800 -s format jpeg -s formatOptions 50 "$WORK/d.png" --out "$WORK/d.jpg"` で縮小する。

### F. アプリの切り替え(未実装: T6)

1. `app-a` と `app-b` を登録し、トグルで切り替えて、表示中のアプリ名が入れ替わることを見る。
2. `await page.reload()` の後も、登録と選択が残ることを見る。
3. 同じパス(末尾 `/` 付きを含む)を再登録しても増えないこと、削除できることを見る。

`openPage` は毎回新しいプロファイルを使うので、`localStorage` は呼び出しごとに空になる。保存の確認は 1 回の `openPage` の中で行う。

## 5. 後片付け

自分で起動したサーバーを、控えた PID だけを指定して止める。`pkill` やポート指定の一括停止は使わない(別の worktree のサーバーを止めてしまう)。

```sh
kill "$(cat "$WORK/server.pid")"
rm -rf "${WORK:?}"
```

ブラウザは `page.close()` で終了し、一時プロファイルも消える。

## 画面の自動操作について(2026-12-12 に調査)

**できる。** Google Chrome をヘッドレスで起動し、Node 組み込みの `WebSocket` で DevTools Protocol を使う(`browser.mjs`)。依存パッケージは増えない。

`openPage(url)` が返すもの: `evaluate(式)`、`waitFor(式, ミリ秒)`、`reload()`、`screenshot(ファイル)`、`close()`、`errors`(未捕捉の例外と、自動で閉じたダイアログ)。Chrome の場所が違う場合は `CHROME_BIN` で指定する。

調査時のほかの手段:

- Playwright、Selenium: コマンドも Node のグローバルパッケージも Python モジュールもない(ブラウザのキャッシュだけがある)。
- `safaridriver`: コマンドはあるが、試していない。
- エージェントのブラウザ操作ツール、computer-use ツール: 調査したセッションでは使えなかった。使えるセッションでは、それを使ってもよい。

確かめられないこと:

- Chrome 以外(Safari、Firefox)での動き。
- 実際のキーボードとマウスでの操作感。`evaluate` による操作は、要素が隠れていたり重なっていたりしても成功するので、見た目はスクリーンショットで確かめる。
- ヘッドレスではないウィンドウでの表示。非表示タブでのポーリングの間引き。
