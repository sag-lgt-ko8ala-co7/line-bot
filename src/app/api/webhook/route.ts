import type { webhook } from "@line/bot-sdk";

import { isValidLineSignature } from "@/lib/line";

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

  return new Response("OK");
}
