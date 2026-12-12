# sol-dashboard

sol で開発中のアプリの進捗を表示するローカル Web アプリ。今は見出しだけのページを返す骨組みの段階。

Node.js 24.2 以上が必要。依存パッケージはない。

```sh
npm start              # http://127.0.0.1:4321/
PORT=5000 npm start    # ポートを変える
npm test
```

`127.0.0.1` で待ち受け、`Host` が `127.0.0.1` か `localhost` でないリクエストには 403 を返す。
