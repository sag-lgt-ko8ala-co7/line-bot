// ローカルで Webhook の署名検証を確かめるスクリプト。
// 使い方：pnpm dev を起動した状態で  node --env-file=.env.local scripts/sign-test.mjs
// .env.local の LINE_CHANNEL_SECRET で正しい署名を作って送り、200 が返るか確認する。
// あわせて、わざと間違えた署名で 401 が返るかも確認する。
// LINE の「検証」と同じく events は空なので、返信は送られない。
import { createHmac } from "node:crypto";

const url = process.argv[2] ?? "http://localhost:3000/api/webhook";
const secret = process.env.LINE_CHANNEL_SECRET;
if (!secret) {
  console.error("LINE_CHANNEL_SECRET が読めません。--env-file=.env.local を付けて実行してください。");
  process.exit(1);
}

const body = JSON.stringify({ destination: "Utest", events: [] });
const sign = (text) => createHmac("sha256", secret).update(text).digest("base64");

async function send(label, signature, expected) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-line-signature": signature },
    body,
  });
  const ok = res.status === expected;
  console.log(`${ok ? "OK " : "NG "} ${label}: ${res.status}（期待値 ${expected}）`);
  return ok;
}

const results = [
  await send("正しい署名", sign(body), 200),
  await send("間違った署名", sign(body + "x"), 401),
];
// process.exit() だと Windows で fetch の後始末中に落ちることがあるため exitCode で終える
process.exitCode = results.every(Boolean) ? 0 : 1;
