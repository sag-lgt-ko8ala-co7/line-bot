import type { webhook } from "@line/bot-sdk";

import { answerQuestion } from "@/lib/ai";
import { getOwnerEnv } from "@/lib/env";
import { isPaused, saveEscalation } from "@/lib/escalations";
import { getPublishedFaqs } from "@/lib/faqs";
import { getLineClient, isValidLineSignature } from "@/lib/line";
import { saveMessageLog, type ReplyKind } from "@/lib/message-log";
import { notifyOwnerOfEscalation } from "@/lib/owner-notify";
import {
  AI_UNAVAILABLE_REPLY,
  CANNOT_ANSWER_REPLY,
  NON_TEXT_REPLY,
  RESERVATION_GUIDE,
} from "@/lib/replies";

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

  // 全イベントの処理が終わってから 200 を返す（Vercel は応答後に処理が止まることがあるため）
  await Promise.all(payload.events.map(handleEvent));

  // 返信や記録に失敗しても 200 を返す。エラーを返すと LINE が再送し、二重に返信してしまう恐れがあるため
  return new Response("OK");
}

/** 1件のイベントを処理する。1件の失敗が他のイベントに影響しないよう、ここでエラーを受け止める */
async function handleEvent(event: webhook.Event): Promise<void> {
  // 返信するのはメッセージだけ。友だち追加（follow）などは何もしない
  if (event.type !== "message" || !event.replyToken) return;

  // 再送されたイベントは、前回すでに返信している可能性があるので返信しない
  if (event.deliveryContext.isRedelivery) return;

  const userId = event.source?.userId;
  const receivedAt = new Date(event.timestamp);
  const question = event.message.type === "text" ? event.message.text : null;
  // 表示名は返信と同時に取りに行き、返信を遅らせない
  const displayNamePromise = userId ? getDisplayName(userId) : Promise.resolve(null);

  // オーナーに通知したお客様には、一定時間 bot は何も返さない（F1-9）。
  // オーナーがチャットで返事をしている間に、bot が割り込まないため。AI も呼ばない（無料枠を使わない）
  if (userId && (await isPaused(userId))) {
    console.log("[webhook] reply_kind=paused");
    await saveMessageLog({
      lineUserId: userId,
      displayName: await displayNamePromise,
      messageType: event.message.type,
      body: question,
      botReply: null,
      replyKind: "paused",
      receivedAt,
    });
    return;
  }

  const { text, kind } =
    question !== null
      ? await decideReply(question)
      : { text: NON_TEXT_REPLY, kind: "non_text" as const };

  console.log(`[webhook] reply_kind=${kind}`);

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

  if (!userId) return;
  const displayName = await displayNamePromise;
  // bot_reply には「返そうとした文」を記録する。返信に失敗したかどうかは上のログで分かる
  const messageId = await saveMessageLog({
    lineUserId: userId,
    displayName,
    messageType: event.message.type,
    body: question,
    botReply: text,
    replyKind: kind,
    receivedAt,
  });

  // 答えられなかった質問だけオーナーに通知する（F2）。AI が使えなかったとき（ai_unavailable）は通知しない。
  // お客様への返信はもう済んでいるので、通知が失敗してもお客様には影響しない
  if (kind === "cannot_answer" && question !== null) {
    await escalate({ messageId, userId, displayName, question, receivedAt });
  }
}

/** オーナーに通知し、届いたらこのお客様への自動返信を一時停止する（F2 / F1-9） */
async function escalate(params: {
  messageId: string | null;
  userId: string;
  displayName: string | null;
  question: string;
  receivedAt: Date;
}): Promise<void> {
  let pauseMinutes: number;
  try {
    pauseMinutes = getOwnerEnv().pauseMinutes;
  } catch (error) {
    // OWNER_LINE_USER_ID が無いなど。通知できないので一時停止もしない
    console.error("[webhook] オーナー通知の設定がありません", error instanceof Error ? error.message : error);
    if (params.messageId) {
      await saveEscalation({
        messageId: params.messageId,
        lineUserId: params.userId,
        notifyStatus: "failed",
        pauseUntil: new Date(),
      });
    }
    return;
  }

  // 停止の期限は通知文にも書くので、ここで 1 回だけ決める
  const pauseUntil = new Date(Date.now() + pauseMinutes * 60_000);
  const notifyStatus = await notifyOwnerOfEscalation({
    displayName: params.displayName,
    question: params.question,
    receivedAt: params.receivedAt,
    pauseUntil,
  });

  if (!params.messageId) {
    // messages に記録できていないと escalations も作れず、一時停止もかからない
    console.error("[webhook] メッセージの記録が無いため、未回答の記録と一時停止ができません");
    return;
  }
  await saveEscalation({
    messageId: params.messageId,
    lineUserId: params.userId,
    notifyStatus,
    pauseUntil,
  });
}

/** テキストへの返信文と、その種類を決める */
async function decideReply(question: string): Promise<{ text: string; kind: ReplyKind }> {
  let faqs;
  try {
    faqs = await getPublishedFaqs();
  } catch (error) {
    // FAQ が読めないと正しく答えられないので、AI を呼ばずに混雑時の文を返す
    console.error("[webhook] FAQ を読めませんでした", error instanceof Error ? error.message : error);
    return { text: AI_UNAVAILABLE_REPLY, kind: "ai_unavailable" };
  }

  const result = await answerQuestion(question, faqs);
  if (!result.ok) {
    return { text: AI_UNAVAILABLE_REPLY, kind: "ai_unavailable" };
  }

  switch (result.kind) {
    case "answered":
      return { text: result.reply, kind: "answered" };
    case "reservation":
      // 予約案内は決まった文面をそのまま返す（AI に書かせない）
      return { text: RESERVATION_GUIDE, kind: "reservation" };
    case "cannot_answer":
      return { text: CANNOT_ANSWER_REPLY, kind: "cannot_answer" };
  }
}

/** LINE の表示名を取る。取れなくても処理は続ける（ブロックされている場合など） */
async function getDisplayName(userId: string): Promise<string | null> {
  try {
    const profile = await getLineClient().getProfile(userId);
    return profile.displayName;
  } catch {
    return null;
  }
}
