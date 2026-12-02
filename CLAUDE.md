# 美容室LINE自動応答bot

美容室向けの LINE 自動応答 bot と、オーナー用の管理画面。
仕様は [docs/requirements.md](docs/requirements.md)、作業計画は [docs/wbs.md](docs/wbs.md) を正とする。

@AGENTS.md

## 技術構成
- Next.js 16（App Router / Cache Components 有効）+ TypeScript（strict）+ Tailwind CSS v4
- パッケージ管理：**pnpm**（npm / yarn は使わない）
- DB・認証：Supabase
- LINE：Messaging API（`@line/bot-sdk`）
- ホスティング：Vercel（開発は Hobby）
- AI：**練習では Gemini API（無料枠・`@google/genai`）を使用**。本番は Claude API（requirements.md 5章）
  - AI を呼ぶのは `src/lib/ai.ts` だけ。プロンプトなど AI の種類に関係ない部分は `src/lib/answer-prompt.ts` に置き、差し替えるときは `ai.ts` だけ書き換える
  - モデル名はコードに書かず、環境変数 `GEMINI_MODEL` で指定する
  - **`GEMINI_MODEL` を変えるときの注意**：`ai.ts` は `thinkingLevel: MINIMAL` を指定している（`gemini-3.5-flash-lite` で確認済み。`thinkingBudget: 0` はこのモデルでは 400 エラー）。
    使える値はモデルごとに違い、新しいモデルで MINIMAL が使えないと **全部の返事が混雑時の定型文（ai_unavailable）になる**。
    モデルを変えたら、ログに `[ai] ... status=400` が出ていないか確認し、出ていたら thinkingConfig をそのモデルに合わせる
  - 無料枠は送った内容が Google に使われるため、実際のお客様の情報を送らない
  - Node.js は **24.x に固定**（package.json の `engines`）。手元と Vercel をそろえるため。`>=22` のような範囲指定だと、新しいメジャー版が出たとき Vercel で自動的に上がってしまう。`@google/genai` 3.x の条件（22 以上）も満たす

## よく使うコマンド
- `pnpm dev`：開発サーバー（http://localhost:3000）
- `pnpm lint`：ESLint
- `pnpm build`：本番ビルド（型チェックも行われる）
- コードを変えたら、完了と報告する前に `pnpm lint` と `pnpm build` を通す

## パッケージを追加・更新するとき
- `pnpm add` などの出力に **「Ignored build scripts: 〇〇」** が出ていないか必ず確かめる。手元では警告のように見えても、Vercel ではインストールが `ERR_PNPM_IGNORED_BUILDS` で失敗する
  - 出ていたら、そのパッケージのビルドスクリプト（package.json の `scripts` の `postinstall` など）の中身を読み、必要かどうかを判断する
  - 判断した結果を `pnpm-workspace.yaml` の `allowBuilds` に `true`（動かす）/ `false`（動かさない）で書き、理由をコメントに残す（pnpm 11 以降の書き方。古い `onlyBuiltDependencies` などは使えない）
- push する前に、手元で **`pnpm install --frozen-lockfile`** を実行し、終了コード 0 になることを確かめる（Vercel と同じ条件でインストールが通るかの確認）

## 手元でのテスト（LINE の通数・テストデータ）
- オーナーへの Push は無料枠（月 200 通）を使う。手元のテストは **`LINE_PUSH_DRY_RUN=true`** で起動して行う（validate API で形だけ確かめ、送らない。通数に数えられないことを 2026-12-02 に確認済み）
- 質問のテストは `scripts/ask-test.mjs`（テスト用ユーザー `Utest-local-script` で送る）。終わったら `--cleanup` で記録を消す
- dry-run でも `push_counts`（月の送信数）は数える。本番と共通の行なので、テストの前の値を控え、終わったら必ず戻す
- LINE 側の実際の送信数は `scripts/push-quota.mjs` で確かめる
- 開発サーバーを止めるときは、`pnpm` だけでなく中の Next.js 本体（`start-server.js`）が残っていないか確かめる（Windows では残ることがある）

## フォルダ構成
- `src/app/`：画面（`page.tsx`）と API（`api/<名前>/route.ts`）
- `src/lib/`：LINE・Supabase・環境変数などの共通処理
- `supabase/migrations/`：DB の SQL。`pnpm dlx supabase migration new <名前>` で作る（`YYYYMMDDHHMMSS_<名前>.sql`）。適用済みのファイルは書き換えず、変更は新しいファイルで行う
- `scripts/`：ローカル確認用のスクリプト
- `docs/`：要件・計画などの資料

## 命名規則
| 対象 | 規則 | 例 |
|---|---|---|
| ファイル・フォルダ | kebab-case | `line-client.ts` |
| React コンポーネント | PascalCase | `FaqList` |
| 変数・関数 | camelCase | `replyText` |
| 定数 | UPPER_SNAKE_CASE | `MAX_PUSH_PER_MONTH` |
| 型・インターフェース | PascalCase | `MenuItem` |
| DB テーブル | snake_case・複数形 | `menu_items` |
| DB カラム | snake_case | `line_user_id` |
| 環境変数 | UPPER_SNAKE_CASE | `LINE_CHANNEL_SECRET` |

## コーディング規約
- `any` は使わない。外から来るデータ（Webhook の本文など）は型を確認してから使う
- サーバーだけで使うコード（秘密情報を扱うもの）の先頭には `import "server-only";` を書く
- 環境変数は `process.env` を直接読まず、`src/lib/env.ts` 経由で読む
- Cache Components 有効のため、route segment config の `runtime` / `dynamic` / `revalidate` は書かない
- エラーは握りつぶさず `console.error` でログに出す。ただし秘密情報やメッセージ本文全体はログに出さない
- コメントは日本語で、「なぜそうしたか」を書く
- 管理画面の表示文言は、オーナー（非エンジニア）向けに専門用語を使わない（requirements.md F3-8）
- 小さく作って動作確認しながら進める。要件にない機能は足さない

## 秘密情報の扱い
- APIキー・トークン・パスワードは **`.env.local` にだけ** 書く。コード・コミット・ログ・ドキュメントに書かない
- `.env.local` は `.gitignore` 済み。GitHub に上げてよいのはキー名だけを書いた `.env.example`
- 環境変数を追加したら `.env.example` にもキー名と取得場所のコメントを追加する
- `NEXT_PUBLIC_` を付けた変数はブラウザに公開される。公開してよい値にだけ付ける
  （`SUPABASE_SERVICE_ROLE_KEY`・LINE のシークレット・トークンには絶対に付けない）
- Vercel では「Environment Variables」に同じ値を登録する
- Claude は `.env.local` の中身を読んだり表示したりしない。値の確認が必要なときはユーザーに聞く
- コミットの前に `git status` で `.env.local` などの秘密情報ファイルが含まれていないか確認する

## 個人情報
- 保存するのは LINE の表示名・ユーザーID・メッセージ本文のみ（requirements.md 4章）
- メッセージ履歴は保存から6か月で削除する
