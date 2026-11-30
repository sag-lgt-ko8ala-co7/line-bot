import "server-only";

/**
 * 環境変数をまとめて読むところ。process.env を直接読まず、ここを通す。
 * 値が無いときは、どの変数が足りないか分かるエラーで止める（値そのものはエラーに出さない）。
 * 読むのは関数を呼んだとき。そのため、ビルド時に値が無くてもビルドは失敗しない。
 */
function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `環境変数 ${name} が設定されていません。.env.local（Vercel では Environment Variables）を確認してください。`,
    );
  }
  return value;
}

export function getLineEnv() {
  return {
    channelSecret: required("LINE_CHANNEL_SECRET"),
    channelAccessToken: required("LINE_CHANNEL_ACCESS_TOKEN"),
  };
}

export function getSupabaseEnv() {
  return {
    url: required("NEXT_PUBLIC_SUPABASE_URL"),
    serviceRoleKey: required("SUPABASE_SERVICE_ROLE_KEY"),
  };
}

/** 練習用の Gemini。本番で Claude に差し替えるときは、ここと src/lib/ai.ts を変える */
export function getAiEnv() {
  return {
    apiKey: required("GEMINI_API_KEY"),
    model: required("GEMINI_MODEL"),
  };
}
