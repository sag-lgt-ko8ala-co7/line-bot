import "server-only";

import { randomUUID } from "node:crypto";

import { HTTPFetchError } from "@line/bot-sdk";

import { getOwnerEnv, isPushDryRun } from "@/lib/env";
import { getLineClient } from "@/lib/line";
import {
  claimLimitNotice,
  currentYearMonthJst,
  releasePush,
  reservePush,
} from "@/lib/push-quota";
import { buildEscalationNotice, PUSH_LIMIT_NOTICE } from "@/lib/replies";

/** 通知の結果（escalations.notify_status と同じ値） */
export type NotifyStatus = "sent" | "failed" | "skipped_limit" | "dry_run";

type PushResult = "sent" | "dry_run" | "failed";

/**
 * オーナーに Push を 1 通送る。
 * - dry-run のときは送らず、LINE の validate API でメッセージの形だけを確かめる
 * - 二重送信を防ぐため X-Line-Retry-Key を付け、通信エラー・5xx のときだけ同じキーで 1 回やり直す
 *   （同じキーなら LINE 側で 2 回目は送られず 409 が返る＝前回が届いている）
 */
async function pushToOwner(text: string): Promise<PushResult> {
  const client = getLineClient();
  const messages = [{ type: "text" as const, text }];

  if (isPushDryRun()) {
    try {
      await client.validatePush({ messages });
      return "dry_run";
    } catch (error) {
      logPushError("validate", error);
      return "failed";
    }
  }

  const to = getOwnerEnv().ownerUserId;
  const retryKey = randomUUID();
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await client.pushMessage({ to, messages }, retryKey);
      return "sent";
    } catch (error) {
      if (error instanceof HTTPFetchError && error.status === 409) return "sent";
      // やり直してよいのは、届いたか分からない場合（通信エラー・LINE 側の 5xx）だけ。
      // 400（宛先の間違いなど）・429（月の上限）はやり直しても同じなので、すぐ失敗にする
      const retryable = !(error instanceof HTTPFetchError) || error.status >= 500;
      logPushError(`push attempt=${attempt}`, error);
      if (!retryable) break;
    }
  }
  return "failed";
}

function logPushError(label: string, error: unknown): void {
  const status = error instanceof HTTPFetchError ? error.status : "-";
  const message = error instanceof Error ? error.message.slice(0, 200) : String(error);
  console.error(`[notify] ${label} に失敗しました status=${status}`, message);
}

/**
 * 答えられなかった質問をオーナーに通知する（F2-1 / F2-5）。
 * 例外は投げず、結果だけを返す（お客様への返信はもう済んでいるので、ここで止めない）。
 */
export async function notifyOwnerOfEscalation(params: {
  displayName: string | null;
  question: string;
  receivedAt: Date;
  /** 通知が届いたらかける一時停止の期限。通知文にも書くので、呼ぶ側で 1 回だけ計算して渡す */
  pauseUntil: Date;
}): Promise<NotifyStatus> {
  const yearMonth = currentYearMonthJst();

  let reserved: number | null;
  try {
    reserved = await reservePush(yearMonth);
  } catch (error) {
    // 数えられないまま送ると上限を超えるおそれがあるので、送らない
    console.error("[notify] 送信数を数えられないため通知しません", errorMessage(error));
    return "failed";
  }

  if (reserved === null) {
    console.log(`[notify] status=skipped_limit month=${yearMonth}`);
    await sendLimitNoticeOnce(yearMonth);
    return "skipped_limit";
  }

  let result: PushResult;
  try {
    result = await pushToOwner(buildEscalationNotice(params));
  } catch (error) {
    // OWNER_LINE_USER_ID が無いなど、送る前の失敗
    console.error("[notify] 通知の準備に失敗しました", errorMessage(error));
    result = "failed";
  }

  if (result === "failed") {
    await releaseQuietly(yearMonth);
  }
  console.log(`[notify] status=${result} month=${yearMonth} count=${result === "failed" ? reserved - 1 : reserved}`);
  return result;
}

/** 「上限に達しました」を今月 1 回だけ送る。失敗しても、もう送らない（何度も試して通数を使わないため） */
async function sendLimitNoticeOnce(yearMonth: string): Promise<void> {
  let claimed: boolean;
  try {
    claimed = await claimLimitNotice(yearMonth);
  } catch (error) {
    console.error("[notify] 上限のお知らせを確認できませんでした", errorMessage(error));
    return;
  }
  if (!claimed) return;

  let result: PushResult;
  try {
    result = await pushToOwner(PUSH_LIMIT_NOTICE);
  } catch (error) {
    console.error("[notify] 上限のお知らせの準備に失敗しました", errorMessage(error));
    result = "failed";
  }
  if (result === "failed") {
    await releaseQuietly(yearMonth);
  }
  console.log(`[notify] limit_notice=${result} month=${yearMonth}`);
}

async function releaseQuietly(yearMonth: string): Promise<void> {
  try {
    await releasePush(yearMonth);
  } catch (error) {
    console.error("[notify] 送信数を戻せませんでした", errorMessage(error));
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 200) : String(error);
}
