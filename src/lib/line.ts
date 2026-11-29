import "server-only";

import { messagingApi, validateSignature } from "@line/bot-sdk";

import { getLineEnv } from "@/lib/env";

let client: messagingApi.MessagingApiClient | undefined;

/** LINE Messaging API のクライアント。1回作ったものを使い回す */
export function getLineClient(): messagingApi.MessagingApiClient {
  client ??= new messagingApi.MessagingApiClient({
    channelAccessToken: getLineEnv().channelAccessToken,
  });
  return client;
}

/**
 * Webhook の署名を確認する。LINE から本当に届いたリクエストかどうかを見分けるため。
 * body は JSON に変換する前の「受け取ったままの文字列」を渡すこと（変換すると署名が合わなくなる）。
 * 中身は「チャネルシークレットで body の HMAC-SHA256 を計算し、Base64 にしてヘッダーと比べる」処理。
 */
export function isValidLineSignature(body: string, signature: string | null): boolean {
  if (!signature) return false;
  return validateSignature(body, getLineEnv().channelSecret, signature);
}
