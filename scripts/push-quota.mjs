// LINE の「今月の送信数」と「月の上限」を表示するスクリプト（数字だけを表示する）。
// 使い方：node --env-file=.env.local scripts/push-quota.mjs
//
// テストの前後で実行し、validate（形だけ確かめる API）が通数に数えられていないことを確かめるのに使う。
// 公式ドキュメント上、consumption の totalUsage は概算で、配信予約の分を含むことがある。
//
// 終わり方は process.exit() ではなく process.exitCode を使う（Windows で fetch の後始末中に落ちることがあるため）。
const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;

async function getJson(path) {
  const res = await fetch(`https://api.line.me${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`${path} が ${res.status} を返しました`);
  return res.json();
}

async function main() {
  if (!token) {
    console.error("LINE_CHANNEL_ACCESS_TOKEN が読めません。--env-file=.env.local を付けて実行してください。");
    return false;
  }
  const quota = await getJson("/v2/bot/message/quota");
  const consumption = await getJson("/v2/bot/message/quota/consumption");
  const limit = quota.type === "limited" ? `${quota.value} 通` : "上限なし";
  console.log(`LINE 今月の送信数：${consumption.totalUsage} 通 / 月の上限：${limit}`);
  return true;
}

try {
  process.exitCode = (await main()) ? 0 : 1;
} catch (error) {
  console.error("NG", error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
