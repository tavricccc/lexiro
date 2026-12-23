import { appCheckHeaders } from "./app-check";
import { idToken } from "./auth";
import { mockEnabled, workerUrl } from "./config";

/** A Worker refusal or a failed request, with a message fit to show. */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
  /** No network: the request never reached the Worker. */
  get offline() { return this.status === 0; }
}

const MESSAGES: Record<string, string> = {
  offline: "目前離線，連線後再試一次。",
  unauthorized: "登入已過期，請重新登入。",
  daily_write_limit: "今天的寫入量已達上限，明天 08:00 會重置。",
  daily_read_limit: "今天的讀取量已達上限，明天 08:00 會重置。",
  rate_limited: "操作太頻繁了，請稍候一分鐘。",
  account_disabled: "這個帳號已被停用。",
  set_not_found: "找不到這個單字集，可能已被刪除。",
  word_not_found: "找不到這個單字，可能已被刪除。",
  duplicate_word: "這個單字集已經有同樣拼法的單字。",
  set_word_limit: "一個單字集最多 2000 個單字。",
  set_question_limit: "一個單字集最多 1000 題。",
  share_unavailable: "找不到這個分享，代碼可能打錯，或對方已停止分享。",
  own_share: "這是你自己的單字集。",
  folder_not_found: "找不到這個資料夾，可能已被刪除。",
  recent_sign_in_required: "請重新登入後再刪除帳號。",
  forbidden: "沒有權限。",
  round_not_found: "找不到這輪練習，可能已被刪除。",
  room_not_found: "找不到這個房間。",
  room_full: "房間已滿。",
  room_ended: "這場對戰已經結束。",
};

export function errorMessage(reason: unknown): string {
  if (reason instanceof ApiError) return reason.message;
  if (reason instanceof Error && reason.message) return reason.message;
  return "發生錯誤，請再試一次。";
}

/**
 * Told about every write the Worker answers with the counter it moved the
 * account from and to: `revision` for the library, `progress` for practice
 * (answers, rounds, goal, prefs). Answers whether the move was this device's alone.
 */
type CounterListener = (before: number, after: number) => boolean;
const counterListeners: { revision: CounterListener | null; progress: CounterListener | null } = { revision: null, progress: null };
export function setRevisionListener(listener: CounterListener) {
  counterListeners.revision = listener;
}
export function setProgressListener(listener: CounterListener) {
  counterListeners.progress = listener;
}
const COUNTER_HEADERS = { revision: "Lexiro-Revision", progress: "Lexiro-Progress" } as const;

/** Reads the counter a write moved, if the response names it. */
function noteCounter(response: Response, counter: keyof typeof COUNTER_HEADERS): boolean | null {
  const header = COUNTER_HEADERS[counter];
  if (!response.headers.has(header)) return null;
  const before = Number(response.headers.get(`${header}-Before`));
  const after = Number(response.headers.get(header));
  if (!Number.isFinite(before) || !(after > 0)) return null;
  return counterListeners[counter]?.(before, after) ?? false;
}

/**
 * A JSON request to the Worker as the signed-in user. A rejected token is
 * refreshed once; `auth: false` sends no token (public reads).
 */
export async function api<T>(
  path: string,
  init: RequestInit & {
    auth?: boolean;
    json?: unknown;
    /** Whether this write was the only one since the revision the cache knows. */
    onRevision?: (own: boolean) => void;
    /** The same for a practice write and the progress the cache knows. */
    onProgress?: (own: boolean) => void;
  } = {},
): Promise<T> {
  const { auth = true, json, onRevision, onProgress, ...rest } = init;
  if (import.meta.env.DEV && mockEnabled) return (await import("./mock")).mockApi(path, { method: rest.method, json }) as Promise<T>;
  for (let attempt = 0; attempt < 2; attempt++) {
    const headers = new Headers(rest.headers);
    if (json !== undefined) headers.set("Content-Type", "application/json");
    if (auth) {
      const token = await idToken(attempt > 0);
      if (!token) throw new ApiError(401, "unauthorized", MESSAGES.unauthorized);
      headers.set("Authorization", `Bearer ${token}`);
      for (const [name, value] of Object.entries(await appCheckHeaders())) headers.set(name, value);
    }
    let response: Response;
    try {
      response = await fetch(`${workerUrl}${path}`, {
        ...rest,
        headers,
        body: json !== undefined ? JSON.stringify(json) : rest.body,
        cache: "no-store",
        signal: rest.signal ?? AbortSignal.timeout(30_000),
      });
    } catch {
      throw new ApiError(0, "offline", MESSAGES.offline);
    }
    if (response.status === 401 && auth && attempt === 0) continue;
    const body = await response.json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
    if (!response.ok) {
      const code = body?.error?.code ?? "unavailable";
      throw new ApiError(response.status, code, MESSAGES[code] ?? body?.error?.message ?? "伺服器暫時無法使用，請稍後再試。");
    }
    const own = noteCounter(response, "revision");
    if (own !== null) onRevision?.(own);
    const practised = noteCounter(response, "progress");
    if (practised !== null) onProgress?.(practised);
    return body as T;
  }
  throw new ApiError(401, "unauthorized", MESSAGES.unauthorized);
}
