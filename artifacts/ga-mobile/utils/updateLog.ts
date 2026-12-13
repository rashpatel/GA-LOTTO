import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Updates from "expo-updates";

const KEY = "@ga_ota_log";
const MAX = 30;

export type UpdateLogEntry = {
  ts: string;
  event: "checked" | "update_found" | "downloaded" | "applied" | "no_update" | "error";
  detail?: string;
};

export async function logUpdateEvent(event: UpdateLogEntry["event"], detail?: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const entries: UpdateLogEntry[] = raw ? JSON.parse(raw) : [];
    entries.unshift({ ts: new Date().toISOString(), event, detail });
    if (entries.length > MAX) entries.splice(MAX);
    await AsyncStorage.setItem(KEY, JSON.stringify(entries));
  } catch { /**/ }
}

export async function getUpdateLog(): Promise<UpdateLogEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

export async function clearUpdateLog(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
}

function withTimeout<T>(promise: Promise<T>, ms: number, msg: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(msg)), ms)),
  ]);
}

function extractUpdateDetail(manifest: unknown): string {
  if (!manifest || typeof manifest !== "object") return "";
  const m = manifest as Record<string, unknown>;
  const id = typeof m.id === "string" ? m.id.slice(0, 8) : "";
  const metadata = m.metadata as Record<string, string> | undefined;
  const reason = metadata?.message ?? metadata?.updateMessage ?? "";
  if (id && reason) return `${id} — ${reason}`;
  if (reason) return reason;
  if (id) return `ID: ${id}`;
  return "";
}

export async function runOTACheck(): Promise<void> {
  if (!Updates.isEnabled) {
    await logUpdateEvent("no_update", "OTA updates not enabled in this build.");
    return;
  }
  await logUpdateEvent("checked");
  let result: Awaited<ReturnType<typeof Updates.checkForUpdateAsync>>;
  try {
    result = await withTimeout(
      Updates.checkForUpdateAsync(),
      15000,
      "Check timed out — check your Wi-Fi and try again."
    );
  } catch (checkErr) {
    const msg = checkErr instanceof Error ? checkErr.message : String(checkErr);
    await logUpdateEvent("error", msg);
    throw checkErr;
  }
  if (result.isAvailable) {
    const detail = extractUpdateDetail(result.manifest) || undefined;
    await logUpdateEvent("update_found", detail);
    try {
      await withTimeout(
        Updates.fetchUpdateAsync(),
        30000,
        "Download timed out (30s) — close and reopen the app to retry."
      );
    } catch (fetchErr) {
      await logUpdateEvent("error", fetchErr instanceof Error ? fetchErr.message : String(fetchErr));
      throw fetchErr;
    }
    await logUpdateEvent("downloaded", detail);
    await logUpdateEvent("applied", detail);
    await Updates.reloadAsync();
  } else {
    await logUpdateEvent("no_update");
  }
}
