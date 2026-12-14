import AsyncStorage from "@react-native-async-storage/async-storage";
import gameCatalog from "@/constants/gameCatalog";
import { BUNDLED_CATALOG_VERSION, masterListGames, mergeBundledGames } from "@/utils/catalogMerge";
import * as Network from "expo-network";
import { NativeModules } from "react-native";

type TcpSocketModule = typeof import("react-native-tcp-socket").default;

function loadTcpSocket(): TcpSocketModule {
  // Loading this module calls `new NativeEventEmitter(...)`. If the native
  // piece is missing, that throws and closes the app. Check first.
  if (!NativeModules.TcpSockets) {
    throw new Error("Wi-Fi transfer is not available in this install. Rebuild the Android app.");
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const loaded = require("react-native-tcp-socket") as { default?: TcpSocketModule } & TcpSocketModule;
  return loaded.default ?? loaded;
}

const PORT = 8767;

function esc(v: unknown): string {
  const s = v == null ? "" : String(v);
  if (s.includes(",") || s.includes('"') || s.includes("\n"))
    return `"${s.replace(/"/g, '""')}"`;
  return s;
}
function row(...cells: unknown[]): string { return cells.map(esc).join(","); }
function byteLen(s: string): number { return new TextEncoder().encode(s).length; }

async function buildCashCSV(): Promise<string> {
  const raw = await AsyncStorage.getItem("@ga_cash_history_v1");
  const hist: Record<string, string>[] = raw ? JSON.parse(raw) : [];
  const lines = [row("Date", "Shift", "Online Sales", "Online Cashes", "Online Commission", "Instant Settlements", "Instant Cashes", "Instant Commission", "Cash On Hand")];
  for (const e of hist) {
    lines.push(row(e.date, e.shift, e.onlineSales, e.onlineCashes, e.onlineCommission, e.instantSettlements, e.instantCashes, e.instantCommission, e.cashOnHand));
  }
  if (hist.length === 0) lines.push(row("No data yet", "Send a cash recon email first to populate history", "", "", "", "", "", "", ""));
  return lines.join("\n");
}

async function buildBooksCSV(): Promise<string> {
  const raw = await AsyncStorage.getItem("ga-scratch-sales-v1");
  const books: Record<string, unknown>[] = raw ? JSON.parse(raw) : [];
  const lines = [row("ID", "Game ID", "Inst ID", "Game Name", "Price", "Bundle", "Shift", "Start Serial", "End Serial", "Qty Sold", "Dollars", "Scanned At")];
  for (const b of books) {
    const qty = Math.max(0, (b.endSerial as number) - (b.startSerial as number));
    lines.push(row(b.id, b.gameId, b.instId, b.displayName, b.lprice, b.lbundle, b.shift, b.startSerial, b.endSerial, qty, qty * (b.lprice as number), b.scannedAt));
  }
  return lines.join("\n");
}

async function buildInventoryCSV(): Promise<string> {
  const raw = await AsyncStorage.getItem("ga-scratch-inventory-v1");
  const items: Record<string, unknown>[] = raw ? JSON.parse(raw) : [];
  const lines = [row("ID", "Game ID", "Game Name", "Price", "Bundle", "Book#", "Added At", "Active", "Sold", "Sold At", "In Stock", "Vending")];
  for (const it of items) {
    lines.push(row(it.id, it.lid, it.lname, it.lprice, it.lbundle, it.instId, it.addedAt,
      (it.active as boolean) ? "Yes" : "No",
      (it.sold as boolean) ? "Yes" : "No",
      it.soldAt,
      (it.inStock as boolean) ? "Yes" : "No",
      (it.vending as boolean) ? "Yes" : "No"));
  }
  return lines.join("\n");
}

async function readSavedGames(): Promise<Record<string, { lname?: unknown; lprice?: unknown; lbundle?: unknown; addedAt?: unknown }>> {
  const [current, legacy] = await Promise.all([
    AsyncStorage.getItem("ga-scratch-user-catalog-v2"),
    AsyncStorage.getItem("ga-scratch-user-catalog-v1"),
  ]);
  const games: Record<string, { lname?: unknown; lprice?: unknown; lbundle?: unknown; addedAt?: unknown }> = {};
  for (const raw of [legacy, current]) {
    if (!raw) continue;
    try {
      Object.assign(games, JSON.parse(raw));
    } catch {}
  }
  return games;
}

async function mergeSavedMasterList(): Promise<void> {
  const saved = await readSavedGames();
  const merged = mergeBundledGames(saved as Record<string, import("@/constants/gameCatalog").GameCatalogEntry>, gameCatalog, 0);
  await AsyncStorage.setItem("ga-scratch-user-catalog-v2", JSON.stringify(merged.games));
  await AsyncStorage.setItem("ga-scratch-user-catalog-v2-bundled-version", String(BUNDLED_CATALOG_VERSION));
}

async function buildCatalogCSV(): Promise<string> {
  const saved = await readSavedGames();
  const games = masterListGames(saved as Record<string, import("@/constants/gameCatalog").GameCatalogEntry>, gameCatalog);
  const lines = [row("Game ID", "Game Name", "Price", "Bundle", "Added At")];
  for (const [lid, g] of Object.entries(games)) {
    lines.push(row(lid, g.lname, g.lprice, g.lbundle, g.addedAt));
  }
  return lines.join("\n");
}

async function buildScanLogCSV(): Promise<string> {
  const raw = await AsyncStorage.getItem("@ga_scan_log");
  const entries: Record<string, unknown>[] = raw ? JSON.parse(raw) : [];
  const lines = [row("Timestamp", "Event", "Digits", "Value", "Shift", "Detail")];
  for (const e of entries) {
    lines.push(row(e.ts, e.event, e.digits, e.value, e.shift, e.detail));
  }
  return lines.join("\n");
}

async function buildInvoicesCSV(): Promise<string> {
  const raw = await AsyncStorage.getItem("nj-scratch-invoice-history");
  const records: Record<string, unknown>[] = raw ? JSON.parse(raw) : [];
  const lines = [row("Invoice Number", "Ordered Date", "Scanned At", "Total Books", "Added")];
  for (const r of records) {
    lines.push(row(r.invoiceNumber, r.orderedDate, r.scannedAt, r.totalBooks, r.added));
  }
  return lines.join("\n");
}

async function buildBackupJSON(): Promise<string> {
  const keys = (await AsyncStorage.getAllKeys()) as readonly string[];
  const pairs = await AsyncStorage.multiGet(keys);
  const data: Record<string, string | null> = {};
  for (const [key, value] of pairs) data[key] = value;
  return JSON.stringify({ version: 1, app: "GA Scratch Counter", createdAt: new Date().toISOString(), data }, null, 2);
}

async function restoreBackup(jsonText: string): Promise<void> {
  const backup = JSON.parse(jsonText) as { data?: Record<string, string | null> };
  if (backup.data && typeof backup.data === "object") {
    const pairs: [string, string][] = [];
    const toRemove: string[] = [];
    for (const [key, val] of Object.entries(backup.data)) {
      if (val != null) pairs.push([key, val]); else toRemove.push(key);
    }
    if (pairs.length > 0) await AsyncStorage.multiSet(pairs);
    if (toRemove.length > 0) await AsyncStorage.multiRemove(toRemove);
  }
  await mergeSavedMasterList();
}

function htmlPage(ip: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>GA Scratch — Data Transfer</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f1f5f9;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px}
    .card{background:#fff;border-radius:16px;padding:32px;max-width:460px;width:100%;box-shadow:0 4px 24px rgba(0,0,0,.1)}
    h1{font-size:22px;font-weight:700;color:#0f172a;margin-bottom:4px}
    .sub{font-size:13px;color:#64748b;margin-bottom:24px}
    h2{font-size:13px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:.06em;margin:20px 0 10px}
    .btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:13px;border-radius:10px;font-size:15px;font-weight:700;text-decoration:none;border:none;cursor:pointer;margin-bottom:10px;transition:.15s;color:#fff}
    .btn:active{opacity:.75}
    .green{background:#16a34a}.blue{background:#2563eb}.amber{background:#d97706}
    .hint{font-size:12px;color:#94a3b8;margin-top:16px;text-align:center;line-height:1.6}
    #dlStatus{display:none;margin-top:10px;padding:11px 14px;border-radius:10px;font-size:13px;font-weight:600;text-align:center;background:#dcfce7;color:#15803d}
    #status{margin-top:12px;padding:12px 14px;border-radius:10px;font-size:13px;font-weight:600;display:none;text-align:center}
    .ok{background:#dcfce7;color:#15803d}.err{background:#fee2e2;color:#b91c1c}
    #fileInput{display:none}
    hr{border:none;border-top:1px solid #e2e8f0;margin:20px 0}
  </style>
</head>
<body>
<div class="card">
  <h1>GA Scratch Counter</h1>
  <p class="sub">Connected · ${ip}:${PORT}</p>
  <button class="btn green" onclick="downloadAll(this)">⬇ Download All Files to PC</button>
  <div id="dlStatus"></div>
  <hr>
  <h2>🗄️ Full Backup / Restore</h2>
  <a class="btn blue" href="/all.json" download="ga_backup.json">⬇ Export All (Backup)</a>
  <button class="btn amber" onclick="document.getElementById('fileInput').click()">⬆ Import All (Restore)</button>
  <input id="fileInput" type="file" accept=".json,application/json" onchange="doImport(this)">
  <div id="status"></div>
  <p class="hint">CSV files open in Excel · Backup JSON restores everything<br>Restart the app after Import.</p>
</div>
<script>
async function downloadAll(btn) {
  const files = [
    {url:'/cash.csv',name:'ga_cash.csv'},
    {url:'/books.csv',name:'ga_books.csv'},
    {url:'/inventory.csv',name:'ga_inventory.csv'},
    {url:'/catalog.csv',name:'ga_catalog.csv'},
    {url:'/scanlog.csv',name:'ga_scanlog.csv'},
    {url:'/invoices.csv',name:'ga_invoices.csv'}
  ];
  const st = document.getElementById('dlStatus');
  btn.disabled = true; btn.textContent = '⏳ Downloading…'; st.style.display = 'block';
  let done = 0, errs = 0, firstErr = '';
  for (const f of files) {
    st.textContent = 'Downloading ' + f.name + '…';
    try {
      const res = await fetch(f.url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = f.name;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      done++;
    } catch(e) { errs++; if (!firstErr) firstErr = (e && e.message) ? e.message : String(e); }
    await new Promise(r => setTimeout(r, 800));
  }
  btn.disabled = false; btn.textContent = '⬇ Download All Files to PC';
  if (errs === 0) {
    st.textContent = '✓ All ' + done + ' files downloaded!';
    st.style.background = '#dcfce7'; st.style.color = '#15803d';
  } else {
    st.textContent = done + ' downloaded, ' + errs + ' failed. Error: ' + firstErr;
    st.style.background = '#fee2e2'; st.style.color = '#b91c1c';
  }
}
async function doImport(input) {
  const file = input.files[0]; if (!file) return;
  const status = document.getElementById('status');
  status.className = ''; status.style.display = 'block'; status.textContent = 'Importing…';
  try {
    const text = await file.text();
    JSON.parse(text);
    const encoded = new TextEncoder().encode(text);
    const res = await fetch('/import', {method:'POST',headers:{'Content-Type':'application/json','Content-Length':String(encoded.length)},body:text});
    const json = await res.json();
    if (json.ok) { status.className = 'ok'; status.textContent = '✓ Import successful — restart the app to see updated data.'; }
    else { status.className = 'err'; status.textContent = '✗ Import failed: ' + (json.error || 'unknown error'); }
  } catch(e) { status.className = 'err'; status.textContent = '✗ Error: ' + e.message; }
  input.value = '';
}
</script>
</body>
</html>`;
}

function httpCsv(filename: string, body: string): string {
  return `HTTP/1.1 200 OK\r\nContent-Type: text/csv; charset=utf-8\r\nContent-Disposition: attachment; filename="${filename}"\r\nContent-Length: ${byteLen(body)}\r\nConnection: close\r\nAccess-Control-Allow-Origin: *\r\n\r\n${body}`;
}
function httpJson(body: string): string {
  return `HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${byteLen(body)}\r\nConnection: close\r\nAccess-Control-Allow-Origin: *\r\n\r\n${body}`;
}
function httpFile(filename: string, body: string): string {
  return `HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Disposition: attachment; filename="${filename}"\r\nContent-Length: ${byteLen(body)}\r\nConnection: close\r\nAccess-Control-Allow-Origin: *\r\n\r\n${body}`;
}
function httpHtml(body: string): string {
  return `HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\n\r\n${body}`;
}
function http404(): string { return `HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n`; }

let serverInstance: ReturnType<TcpSocketModule["createServer"]> | null = null;

export async function startWifiServer(): Promise<string> {
  const TcpSocket = loadTcpSocket();
  if (serverInstance) { try { serverInstance.close(); } catch { /**/ } serverInstance = null; }
  const ip = await Network.getIpAddressAsync();
  return new Promise((resolve, reject) => {
    const srv = TcpSocket.createServer((socket) => {
      let buf = "";
      const respond = (data: string) => {
        try {
          socket.write(data, "utf8", () => { try { socket.end(); } catch { /**/ } });
        } catch { try { socket.end(); } catch { /**/ } }
      };
      socket.on("data", (chunk) => {
        try {
          buf += typeof chunk === "string" ? chunk : chunk.toString("utf8");
          const headerEnd = buf.indexOf("\r\n\r\n");
          if (headerEnd === -1) return;
          const headerSection = buf.slice(0, headerEnd);
          const firstLine = headerSection.split("\r\n")[0] ?? "";
          const parts = firstLine.split(" ");
          const method = parts[0] ?? "GET";
          const path = (parts[1] ?? "/").split("?")[0];
          if (method === "POST") {
            const clMatch = headerSection.match(/Content-Length:\s*(\d+)/i);
            const cl = clMatch ? parseInt(clMatch[1], 10) : 0;
            const body = buf.slice(headerEnd + 4);
            if (body.length < cl) return;
            buf = "";
            if (path === "/import") {
              restoreBackup(body)
                .then(() => respond(httpJson('{"ok":true}')))
                .catch((e: unknown) => respond(httpJson(`{"ok":false,"error":${JSON.stringify(String(e))}}`)));
            } else { respond(http404()); }
            return;
          }
          buf = "";
          const csvRoutes: Record<string, { fn: () => Promise<string>; file: string }> = {
            "/cash.csv":      { fn: buildCashCSV,      file: "ga_cash.csv" },
            "/books.csv":     { fn: buildBooksCSV,     file: "ga_books.csv" },
            "/inventory.csv": { fn: buildInventoryCSV, file: "ga_inventory.csv" },
            "/catalog.csv":   { fn: buildCatalogCSV,   file: "ga_catalog.csv" },
            "/scanlog.csv":   { fn: buildScanLogCSV,   file: "ga_scanlog.csv" },
            "/invoices.csv":  { fn: buildInvoicesCSV,  file: "ga_invoices.csv" },
          };
          if (path === "/" || path === "/index.html") {
            respond(httpHtml(htmlPage(ip)));
          } else if (csvRoutes[path]) {
            const { fn, file } = csvRoutes[path];
            fn().then(csv => respond(httpCsv(file, csv))).catch(() => respond(http404()));
          } else if (path === "/all.json") {
            buildBackupJSON().then(json => respond(httpFile("ga_backup.json", json))).catch(() => respond(http404()));
          } else {
            respond(http404());
          }
        } catch { try { socket.end(); } catch { /**/ } }
      });
      socket.on("error", () => { try { socket.end(); } catch { /**/ } });
    });
    srv.on("error", (err: Error) => reject(err));
    srv.listen({ port: PORT, host: "0.0.0.0" }, () => { serverInstance = srv; resolve(`http://${ip}:${PORT}`); });
  });
}

export function stopWifiServer(): void {
  if (serverInstance) { try { serverInstance.close(); } catch { /**/ } serverInstance = null; }
}

export function isServerRunning(): boolean { return serverInstance !== null; }
