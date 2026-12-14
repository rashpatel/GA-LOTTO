import AsyncStorage from "@react-native-async-storage/async-storage";

const SCAN_LOG_KEY = "@ga_scan_log";
const MAX_ENTRIES = 300;

export type ScanLogEntry = {
  id: string;
  ts: string;
  event: "RECEIVED" | "SUBMIT_TRIGGER" | "SKIPPED" | "PARSE_FAIL" | "SCAN_OK" | "SCAN_FAIL" | "SOLD_OUT" | "SHIFT_LOCKED" | "AUTO_TRIGGER";
  digits: number;
  value: string;
  shift?: number;
  detail?: string;
};

export async function appendScanLog(entry: Omit<ScanLogEntry, "id" | "ts">): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(SCAN_LOG_KEY);
    const log: ScanLogEntry[] = raw ? JSON.parse(raw) : [];
    log.push({ id: `${Date.now()}_${Math.random().toString(36).slice(2,6)}`, ts: new Date().toISOString(), ...entry });
    if (log.length > MAX_ENTRIES) log.splice(0, log.length - MAX_ENTRIES);
    await AsyncStorage.setItem(SCAN_LOG_KEY, JSON.stringify(log));
  } catch { /* silent */ }
}

export async function getScanLog(): Promise<ScanLogEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(SCAN_LOG_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

export async function clearScanLog(): Promise<void> {
  try { await AsyncStorage.removeItem(SCAN_LOG_KEY); } catch { /* silent */ }
}

export function buildScanLogCSV(entries: ScanLogEntry[]): string {
  const header = ["Timestamp", "Event", "Digits", "Value", "Shift", "Detail"].join(",");
  const rows = entries.map(e =>
    [
      e.ts,
      e.event,
      e.digits,
      `"${e.value}"`,
      e.shift ?? "",
      `"${(e.detail ?? "").replace(/"/g, "'")}"`,
    ].join(",")
  );
  return ["GA Scratch Counter — Scan Diagnostic Log", "", header, ...rows].join("\n");
}
