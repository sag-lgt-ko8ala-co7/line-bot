import "server-only";

import { ApiError, GoogleGenAI, ThinkingLevel } from "@google/genai";

import {
  ANSWER_JSON_SCHEMA,
  buildSystemPrompt,
  parseAnswerOutput,
  type AnswerKind,
} from "@/lib/answer-prompt";
import { getAiEnv } from "@/lib/env";
import type { Faq } from "@/lib/faqs";

/**
 * AI を呼ぶのはこのファイルだけ。練習では Gemini API（無料枠）を使う。
 * 本番で Claude API に差し替えるときは、answerQuestion の中身だけを書き換える
 * （引数と戻り値の形はそのまま。指示文や JSON の形は answer-prompt.ts を共通で使う）。
 */

export type AiFailureReason = "rate_limited" | "timeout" | "invalid_output" | "error";

export type AiResult =
  | { ok: true; kind: AnswerKind; reply: string }
  | { ok: false; reason: AiFailureReason };

/**
 * AI の返事を待つ上限。LINE の返信トークンはすぐ使う必要があり、返信は 10 秒以内が目標のため。
 * Gemini の httpOptions.timeout はサーバー側の締め切りとして送られ、10 秒未満は受け付けられない。
 * そのため、こちら側で abortSignal を使って打ち切る。
 */
const AI_TIMEOUT_MS = 8000;

let client: GoogleGenAI | undefined;

function getClient(): GoogleGenAI {
  client ??= new GoogleGenAI({
    apiKey: getAiEnv().apiKey,
    httpOptions: {
      // SDK の初期設定では 429・5xx のとき最大 5 回、最大 60 秒待ってやり直す。
      // それでは返信に間に合わず、無料枠の回数も減るので、やり直さない。
      retryOptions: { attempts: 1 },
    },
  });
  return client;
}

/** お客様の質問に、FAQ だけを根拠に答える */
export async function answerQuestion(question: string, faqs: Faq[]): Promise<AiResult> {
  try {
    const response = await getClient().models.generateContent({
      model: getAiEnv().model,
      contents: question,
      config: {
        systemInstruction: buildSystemPrompt(faqs),
        responseMimeType: "application/json",
        responseJsonSchema: ANSWER_JSON_SCHEMA,
        // 考える時間を最小にして速く返す（gemini-3.5-flash-lite で確認済み。thinkingBudget: 0 は 400 エラーになる）
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        abortSignal: AbortSignal.timeout(AI_TIMEOUT_MS),
      },
    });

    const output = parseAnswerOutput(response.text);
    if (!output) {
      console.error("[ai] AI の返事の形が正しくありません");
      return { ok: false, reason: "invalid_output" };
    }
    return { ok: true, ...output };
  } catch (error) {
    const reason = toFailureReason(error);
    // 原因が分かるよう、ステータスとメッセージの先頭だけを出す（質問文は出さない）
    const status = error instanceof ApiError ? error.status : undefined;
    const message = error instanceof Error ? error.message.slice(0, 200) : String(error);
    console.error(`[ai] AI の呼び出しに失敗しました reason=${reason} status=${status ?? "-"}`, message);
    return { ok: false, reason };
  }
}

function toFailureReason(error: unknown): AiFailureReason {
  // 無料枠の回数上限（1 分あたり・1 日あたり）を超えると 429 RESOURCE_EXHAUSTED が返る
  if (error instanceof ApiError && error.status === 429) return "rate_limited";
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return "timeout";
  }
  return "error";
}
