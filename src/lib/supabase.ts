import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { getSupabaseEnv } from "@/lib/env";

let client: SupabaseClient | undefined;

/**
 * サーバー専用の Supabase クライアント（service_role キー）。
 * RLS を通らずに読み書きできる強い権限なので、ブラウザ側のコードからは絶対に使わない。
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (!client) {
    const { url, serviceRoleKey } = getSupabaseEnv();
    client = createClient(url, serviceRoleKey, {
      // サーバーではログイン状態を保存しない
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
