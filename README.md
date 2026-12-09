# Haru no Hi

Higurashi Realtime API を使った音声会話のサンプルです。ブラウザでシナリオを読み進めると、ハルと音声で会話できます。
HaruのAPI申請及びデモは次のURLからご確認頂けます。
https://haru.higurashi.ai/

## 通話の流れ

- ブラウザは WebRTC の SDP offer を作り、ログイン後に `/api/voice/offer` へ送ります。
- 通話を管理する Cloudflare Worker は `POST /v1/realtime/calls` に SDP offer とセッション設定を送ります。選んだシナリオの会話設定は `session.instructions` に渡します。API キーは通話用 Worker に保管します。
- ブラウザは返された SDP answer を設定し、モデルと音声を送受信します。`oai-events` データチャネルから受け取ったモデルの発話を字幕に表示します。
- Worker はアカウントごとの通話を管理し、終了時には Higurashi Realtime API の hangup エンドポイントを呼びます。

API を呼び出す処理は `worker/providers/higurashi.ts` に、ブラウザで接続を開く処理は `src/voice/webrtc.ts` にあります。

## ローカルで動かす

Node.js 22.12 以降をインストールし、Higurashi の API キーを用意します。

```sh
npm ci
cp .dev.vars.example .dev.vars
```

Auth0 で Regular Web Application を作成し、Google 接続を有効にします。トークンエンドポイントの認証方式には Client Secret (Post)、ID トークンの署名方式には RS256 を選びます。Allowed Callback URLs に `http://localhost:8787/api/auth/callback`、Allowed Logout URLs に `http://localhost:8787/` を登録します。[Auth0 の Google 接続設定](https://developer.auth0.com/resources/labs/authentication/google-social-connection-to-login)

`.dev.vars` に次の値を設定します。

| 変数 | 設定する値 |
| --- | --- |
| `HIGURASHI_API_KEY` | Higurashi API のキー |
| `AUTH0_DOMAIN` | Auth0 のホスト名 |
| `AUTH0_CLIENT_ID` | Auth0 アプリケーションのクライアント ID |
| `AUTH0_CLIENT_SECRET` | Auth0 アプリケーションのクライアントシークレット |
| `AUTH0_CONNECTION` | Google 接続の名前。既定の名前は `google-oauth2` |
| `AUTH0_ALLOWED_ORIGINS` | アプリのオリジン。ローカルでは `http://localhost:8787` |
| `AUTH0_ALLOWED_EMAILS` | ログインを許可する Google アカウントのメールアドレス。複数の場合はカンマで区切ります |
| `SESSION_SECRET` | セッションの暗号化に使う値。以下のコマンドで生成します |

メールドメイン単位で許可する場合は、`AUTH0_ALLOWED_EMAIL_DOMAINS` にドメインを設定できます。

一般公開する場合は、`AUTH0_ALLOW_ALL_GOOGLE_USERS` を `true` に設定します。メールアドレスの確認が済んだ Google アカウントでログインできます。Google Cloud でも、OAuth アプリのユーザーの種類を External に設定して公開します。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

通話用 Worker と Pages を別々のターミナルで起動します。

```sh
npm run dev:calls
```

```sh
npm run dev
```

ブラウザで [http://localhost:8787/](http://localhost:8787/) を開き、シナリオを選んで Google でログインします。

モデル、リージョン、登録済みのボイスを指定する場合は、通話用 Worker に `HIGURASHI_MODEL`、`HIGURASHI_REGION`、`HIGURASHI_VOICE_ID` を設定します。ローカルでは `.dev.vars` に記入します。

## Cloudflare にデプロイする

`wrangler.jsonc` の `vars` に Auth0 のドメイン、クライアント ID、接続名、許可オリジン、対象ユーザーの設定を記入します。Auth0 にはデプロイ先の `/api/auth/callback` と `/` の URL を登録します。

Wrangler にログインします。初回は通話用 Worker をデプロイし、Pages プロジェクトを作成してから、それぞれのシークレットを登録します。

```sh
npm run build
npx wrangler deploy -c wrangler.calls.jsonc
npx wrangler secret put HIGURASHI_API_KEY -c wrangler.calls.jsonc
npx wrangler pages project create harunohi-example --production-branch main
npx wrangler pages secret put AUTH0_CLIENT_SECRET --project-name harunohi-example
npx wrangler pages secret put SESSION_SECRET --project-name harunohi-example
npx wrangler pages deploy --branch main
```

サイトへのアクセス制御を維持するため、Pages Functions の設定では Fail closed を選びます。設定済みの Worker と Pages は `npm run deploy` で更新できます。[Pages Functions のルーティング](https://developers.cloudflare.com/pages/functions/routing/#fail-open--closed)
