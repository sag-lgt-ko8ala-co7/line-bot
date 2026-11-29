import type { webhook } from "@line/bot-sdk";

import { getLineClient, isValidLineSignature } from "@/lib/line";

/** ブラウザで開いたとき用の生存確認 */
export function GET() {
  return new Response("LINE webhook endpoint is running.");
}

/** LINE Messaging API からの Webhook を受け取る */
export async function POST(request: Request) {
  // 署名の確認には「受け取ったままの本文」が必要なので、JSON にする前に文字列で取る
  const body = await request.text();
  const signature = request.headers.get("x-line-signature");

  if (!isValidLineSignature(body, signature)) {
    console.error("[webhook] 署名が一致しません。LINE 以外からのリクエストの可能性があります");
    return new Response("Invalid signature", { status: 401 });
  }

  let payload: webhook.CallbackRequest;
  try {
    payload = JSON.parse(body) as webhook.CallbackRequest;
  } catch {
    console.error("[webhook] 本文が JSON として読めません");
    return new Response("Bad request", { status: 400 });
  }

  // 個人情報を出さないよう、本文ではなくイベントの種類だけをログに出す
  const kinds = payload.events.map((event) =>
    event.type === "message" ? `message:${event.message.type}` : event.type,
  );
  console.log(`[webhook] 受信 ${payload.events.length} 件`, kinds);

  // 全イベントの返信が終わってから 200 を返す（Vercel は応答後に処理が止まることがあるため）
  await Promise.all(payload.events.map(handleEvent));

  // 返信に失敗しても 200 を返す。エラーを返すと LINE が再送し、二重に返信してしまう恐れがあるため
  return new Response("OK");
}

/** テキスト以外（スタンプ・画像など）への定型文（F1-7） */
const NON_TEXT_REPLY = "申し訳ありません、テキストでお送りください。";

/** 1件のイベントを処理する。1件の失敗が他のイベントに影響しないよう、ここでエラーを受け止める */
async function handleEvent(event: webhook.Event): Promise<void> {
  // 返信するのはメッセージだけ。友だち追加（follow）などは何もしない
  if (event.type !== "message" || !event.replyToken) return;

  // 再送されたイベントは、前回すでに返信している可能性があるので返信しない
  if (event.deliveryContext.isRedelivery) return;

  const text = event.message.type === "text" ? event.message.text : NON_TEXT_REPLY;

  try {
    // Reply API の返信は、無料枠の通数に数えられない
    await getLineClient().replyMessage({
      replyToken: event.replyToken,
      messages: [{ type: "text", text }],
    });
  } catch (error) {
    // 本文は出さず、エラーの内容だけを出す
    console.error("[webhook] 返信に失敗しました", error instanceof Error ? error.message : error);
  }
}
