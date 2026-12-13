import type { BookEntry as Book } from "@/contexts/TicketContext";
import type { ShiftCashData } from "@/contexts/CashReconcContext";
import { localDateStr } from "@/utils/dateUtils";
import * as XLSX from 'xlsx';

export type ShiftReportData = {
  date: string;
  shift: 1 | 2;
  books: Book[];
  lockedAt?: string;
};

function fmt3(n: number) { return String(n).padStart(3, "0"); }
function fmtDollars(n: number) { return `$${Math.round(n).toLocaleString()}`; }
function cleanName(name: string): string { return name.replace(/ \d{4,5}$/, "").trim(); }

const TD = (content: string, extra = "") =>
  `<td style="padding:2px 5px;font-size:9px;font-family:Arial,sans-serif;border:1px solid #999;color:#000;${extra}">${content}</td>`;

const TH = (content: string, extra = "") =>
  `<th style="padding:2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;color:#fff;background:#333;border:1px solid #000;white-space:nowrap;${extra}">${content}</th>`;

export function buildShiftReport(data: ShiftReportData): string {
  const { date, shift, books, lockedAt } = data;

  const shiftBooks = books
    .filter(b => b.shift === shift && localDateStr(b.scannedAt) === date)
    .sort((a, b) => b.lprice - a.lprice || a.gameId.localeCompare(b.gameId));

  let totalQty = 0;
  let totalDollars = 0;

  const rows = shiftBooks.map((b, i) => {
    const qty = Math.max(0, b.endSerial - b.startSerial);
    const dollars = qty * b.lprice;
    totalQty += qty;
    totalDollars += dollars;
    const bg = i % 2 === 0 ? "#ffffff" : "#f2f2f2";
    return `<tr style="background:${bg}">
      ${TD(b.gameId)}
      ${TD(cleanName(b.displayName))}
      ${TD(b.instId, "text-align:center;")}
      ${TD(fmtDollars(b.lprice), "text-align:center;")}
      ${TD(fmt3(b.startSerial), "text-align:center;font-family:Courier New,monospace;")}
      ${TD(fmt3(b.endSerial), "text-align:center;font-family:Courier New,monospace;")}
      ${TD(String(qty), "text-align:center;font-weight:700;")}
      ${TD(fmtDollars(dollars), "text-align:right;font-weight:700;")}
    </tr>`;
  }).join("");

  const closedTime = lockedAt
    ? new Date(lockedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"/></head>
<body style="margin:0;padding:10px;background:#ffffff;">

<table width="620" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-family:Arial,sans-serif;">
  <tr>
    <td style="padding-bottom:2px;">
      <span style="font-size:10px;font-weight:700;color:#000;">GA Scratch Counter &mdash; Shift ${shift} Report</span>
    </td>
  </tr>
  <tr>
    <td style="padding-bottom:8px;">
      <span style="font-size:9px;color:#333;">Date: ${date} &nbsp;|&nbsp; Closed: ${closedTime}</span>
    </td>
  </tr>

  <!-- Summary -->
  <tr>
    <td style="padding-bottom:8px;">
      <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        <tr>
          <td style="padding:2px 8px 2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;color:#fff;background:#333;border:1px solid #000;">Total Sales</td>
          <td style="padding:2px 12px 2px 5px;font-size:9px;font-family:Arial,sans-serif;color:#000;background:#f2f2f2;border:1px solid #999;">${fmtDollars(totalDollars)}</td>
          <td style="padding:2px 8px 2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;color:#fff;background:#333;border:1px solid #000;">Tickets Sold</td>
          <td style="padding:2px 12px 2px 5px;font-size:9px;font-family:Arial,sans-serif;color:#000;background:#f2f2f2;border:1px solid #999;">${totalQty}</td>
          <td style="padding:2px 8px 2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;color:#fff;background:#333;border:1px solid #000;">Books</td>
          <td style="padding:2px 12px 2px 5px;font-size:9px;font-family:Arial,sans-serif;color:#000;background:#f2f2f2;border:1px solid #999;">${shiftBooks.length}</td>
        </tr>
      </table>
    </td>
  </tr>

  <!-- Detail table -->
  <tr>
    <td>
      <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:620px;">
        <thead>
          <tr>
            ${TH("Game #")}
            ${TH("Game Name", "text-align:left;")}
            ${TH("Book #", "text-align:center;")}
            ${TH("Price", "text-align:center;")}
            ${TH("From", "text-align:center;")}
            ${TH("To", "text-align:center;")}
            ${TH("Sold", "text-align:center;")}
            ${TH("Total $", "text-align:right;")}
          </tr>
        </thead>
        <tbody>
          ${rows || `<tr><td colspan="8" style="padding:4px;text-align:center;font-size:9px;font-family:Arial,sans-serif;color:#666;border:1px solid #999;">No books scanned for this shift</td></tr>`}
          ${shiftBooks.length > 0 ? `
          <tr style="background:#e0e0e0;">
            <td colspan="6" style="padding:2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;color:#000;border:1px solid #999;">TOTAL &mdash; Shift ${shift}</td>
            <td style="padding:2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;text-align:center;color:#000;border:1px solid #999;">${totalQty}</td>
            <td style="padding:2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;text-align:right;color:#000;border:1px solid #999;">${fmtDollars(totalDollars)}</td>
          </tr>` : ""}
        </tbody>
      </table>
    </td>
  </tr>

  <tr>
    <td style="padding-top:6px;">
      <span style="font-size:8px;color:#888;">GA Scratch Counter &nbsp;&middot;&nbsp; Shift ${shift} &nbsp;&middot;&nbsp; ${date}</span>
    </td>
  </tr>
</table>

</body>
</html>`;
}

export function buildShiftCSV(data: ShiftReportData): string {
  const { date, shift, books } = data;
  const shiftBooks = books
    .filter(b => b.shift === shift && localDateStr(b.scannedAt) === date)
    .sort((a, b) => b.lprice - a.lprice || a.gameId.localeCompare(b.gameId));

  const header = ["Game#", "Game Name", "Book#", "Price", "From", "To", "QtySold", "Dollars"].join(",");
  let totalQty = 0;
  let totalDollars = 0;

  const rows = shiftBooks.map(b => {
    const qty = Math.max(0, b.endSerial - b.startSerial);
    const dollars = qty * b.lprice;
    totalQty += qty;
    totalDollars += dollars;
    const name = cleanName(b.displayName).replace(/,/g, " ");
    return [b.gameId, `"${name}"`, b.instId, b.lprice, fmt3(b.startSerial), fmt3(b.endSerial), qty, Math.round(dollars)].join(",");
  });

  const totalRow = ["", "TOTAL", "", "", "", "", totalQty, Math.round(totalDollars)].join(",");

  return [
    `"GA Scratch Counter — Shift ${shift} Report — ${date}"`,
    "",
    header,
    ...rows,
    totalRow,
  ].join("\n");
}

export function buildShiftEmailBody(data: ShiftReportData): string {
  const { date, shift, books, lockedAt } = data;
  const shiftBooks = books
    .filter(b => b.shift === shift && localDateStr(b.scannedAt) === date)
    .sort((a, b) => b.lprice - a.lprice || a.gameId.localeCompare(b.gameId));
  let totalQty = 0;
  let totalDollars = 0;

  const closedTime = lockedAt
    ? new Date(lockedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "";

  const rows = shiftBooks.map((b, i) => {
    const qty = Math.max(0, b.endSerial - b.startSerial);
    const dollars = qty * b.lprice;
    totalQty += qty;
    totalDollars += dollars;
    const name = cleanName(b.displayName).slice(0, 22).padEnd(22);
    const book = b.instId.padEnd(7);
    const range = `${fmt3(b.startSerial)}-${fmt3(b.endSerial)}`.padEnd(9);
    const sold = String(qty).padStart(4);
    const amt = `$${Math.round(dollars)}`.padStart(7);
    return `  ${String(i+1).padStart(2)}. ${name} ${book} ${range} ${sold}  ${amt}`;
  });

  const lines = [
    `GA SCRATCH COUNTER - SHIFT ${shift} REPORT`,
    `Date: ${date}${closedTime ? `  |  Closed: ${closedTime}` : ""}`,
    ``,
    `SUMMARY`,
    `  Total Sales:   $${Math.round(totalDollars)}`,
    `  Tickets Sold:  ${totalQty}`,
    `  Books:         ${shiftBooks.length}`,
    ``,
    `BOOK DETAIL`,
    `  ${"#".padEnd(4)} ${"Game Name".padEnd(22)} ${"Book#".padEnd(7)} From-To   Sold   Amount`,
    `  ${"—".repeat(56)}`,
    ...(rows.length ? rows : [`  (no books scanned)`]),
    `  ${"—".repeat(56)}`,
    `  ${"TOTAL".padEnd(35)} ${String(totalQty).padStart(4)}  ${"$"+Math.round(totalDollars).toString().padStart(6)}`,
  ];

  return lines.join("\n");
}

export function buildShiftXLSX(data: ShiftReportData): string {
  const { date, shift, books, lockedAt } = data;

  const shiftBooks = books
    .filter(b => b.shift === shift && localDateStr(b.scannedAt) === date)
    .sort((a, b) => b.lprice - a.lprice || a.gameId.localeCompare(b.gameId));

  const closedTime = lockedAt
    ? new Date(lockedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  let totalQty = 0;
  let totalDollars = 0;

  const dataRows = shiftBooks.map(b => {
    const qty = Math.max(0, b.endSerial - b.startSerial);
    const dollars = qty * b.lprice;
    totalQty += qty;
    totalDollars += dollars;
    return [b.gameId, cleanName(b.displayName), b.instId, b.lprice, fmt3(b.startSerial), fmt3(b.endSerial), qty, Math.round(dollars)];
  });

  const aoa: (string | number)[][] = [
    [`GA Scratch Counter — Shift ${shift} Report`],
    [`Date: ${date}`, `Closed: ${closedTime}`],
    [],
    [`Total Sales: $${Math.round(totalDollars)}`, `Tickets Sold: ${totalQty}`, `Books: ${shiftBooks.length}`],
    [],
    ["Game #", "Game Name", "Book #", "Price ($)", "From", "To", "Sold", "Total ($)"],
    ...dataRows,
    [],
    ["", "TOTAL", "", "", "", "", totalQty, Math.round(totalDollars)],
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = [
    { wch: 8 }, { wch: 30 }, { wch: 10 }, { wch: 9 },
    { wch: 6 }, { wch: 6 }, { wch: 7 }, { wch: 11 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Shift ${shift}`);
  return XLSX.write(wb, { type: "base64", bookType: "xlsx" }) as string;
}

export type CashData = {
  instantPayout: string;
  onlineSales: string;
  onlineCancels: string;
  onlineCashes: string;
  onlinePromos: string;
  customerCredit: string;
  customerCash: string;
  cashOnHand: string;
};

export type GACashTotals = {
  netOnline: number;
  netInstant: number;
  netCashless: number;
  totalNetDue: number;
  cashOnHand: number;
  overShort: number;
};

function cashAmount(value: string | number | undefined | null): number {
  const parsed = typeof value === "number"
    ? value
    : parseFloat(String(value ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(parsed) ? Math.abs(parsed) : 0;
}

export function calculateGACashTotals(data: ShiftCashData): GACashTotals {
  const netOnline =
    cashAmount(data.onlineSales) -
    cashAmount(data.onlineCashes) -
    cashAmount(data.onlinePromoCashPrizes) -
    cashAmount(data.onlineCommission);
  const netInstant =
    cashAmount(data.instantSettlements) -
    cashAmount(data.instantCashes) -
    cashAmount(data.instantPromoCredit) -
    cashAmount(data.instantReturns) -
    cashAmount(data.instantCommission);
  const netCashless =
    cashAmount(data.onlCashlessSalesDebit) -
    cashAmount(data.onlCashlessSalesComm) -
    cashAmount(data.onlCashlessSalesCredit) -
    cashAmount(data.insCashlessSalesCredit);
  const totalNetDue = netOnline + netInstant + netCashless + cashAmount(data.adjustments);
  const cashOnHand = cashAmount(data.cashOnHand);

  return {
    netOnline,
    netInstant,
    netCashless,
    totalNetDue,
    cashOnHand,
    overShort: cashOnHand - totalNetDue,
  };
}

export function buildGACashEmailBody(data: ShiftCashData): string {
  const totals = calculateGACashTotals(data);
  const f = (value: number) => `$${value.toFixed(2)}`;
  const deduction = (value: string) => `-${f(cashAmount(value))}`;

  return [
    "ONLINE SUMMARY",
    `  Net Sales:                  ${f(cashAmount(data.onlineSales))}`,
    `  Cashes:                    ${deduction(data.onlineCashes)}`,
    `  Promo Cash Prizes:         ${deduction(data.onlinePromoCashPrizes)}`,
    `  Sales Commission:          ${deduction(data.onlineCommission)}`,
    `  Net Online:                 ${f(totals.netOnline)}`,
    "",
    "INSTANT SUMMARY",
    `  Settlements:                ${f(cashAmount(data.instantSettlements))}`,
    `  Cashes:                    ${deduction(data.instantCashes)}`,
    `  Promo Credit:              ${deduction(data.instantPromoCredit)}`,
    `  Returns:                   ${deduction(data.instantReturns)}`,
    `  Sales Commission:          ${deduction(data.instantCommission)}`,
    `  Net Instant:                ${f(totals.netInstant)}`,
    "",
    "CASHLESS SUMMARY",
    `  ONL Cashless Sales Debit:   ${f(cashAmount(data.onlCashlessSalesDebit))}`,
    `  ONL Cashless Sales Comm:   ${deduction(data.onlCashlessSalesComm)}`,
    `  ONL Cashless Sales Credit: ${deduction(data.onlCashlessSalesCredit)}`,
    `  INS Cashless Sales Credit: ${deduction(data.insCashlessSalesCredit)}`,
    `  Net Cashless:               ${f(totals.netCashless)}`,
    "",
    `ADJUSTMENTS:                  ${f(cashAmount(data.adjustments))}`,
    `TOTAL NET DUE:                ${f(totals.totalNetDue)}`,
    `CASH ON HAND:                 ${f(totals.cashOnHand)}`,
    `OVER / SHORT:                 ${totals.overShort >= 0 ? "+" : ""}${f(totals.overShort)}`,
  ].join("\n");
}

export type BundleBook = {
  lid: string;
  lname: string;
  lprice: number;
  lbundle: number;
  instId: string;
};

export type BundleReportData = {
  date: string;
  stateName: string;
  books: BundleBook[];
};

export function buildBundleReport(data: BundleReportData): string {
  const { date, stateName, books } = data;
  type GameGroup = { lid: string; lname: string; lprice: number; lbundle: number; instIds: string[] };
  const gameMap = new Map<string, GameGroup>();
  const gameOrder: string[] = [];
  for (const b of books) {
    if (!gameMap.has(b.lid)) {
      gameMap.set(b.lid, { lid: b.lid, lname: b.lname, lprice: b.lprice, lbundle: b.lbundle, instIds: [] });
      gameOrder.push(b.lid);
    }
    gameMap.get(b.lid)!.instIds.push(b.instId);
  }
  const games = gameOrder.map(lid => gameMap.get(lid)!);
  let grandTotalBooks = 0;
  let grandTotalDollars = 0;
  const allRows: string[] = [];
  for (const game of games) {
    const pricePerBook = game.lprice * game.lbundle;
    const gameTotal = pricePerBook * game.instIds.length;
    grandTotalBooks += game.instIds.length;
    grandTotalDollars += gameTotal;
    game.instIds.forEach((instId, i) => {
      const bg = i % 2 === 0 ? "#ffffff" : "#f2f2f2";
      allRows.push(`<tr style="background:${bg}">${TD(String(i + 1), "text-align:center;")}${TD(game.lid)}${TD(cleanName(game.lname))}${TD(instId, "text-align:center;font-family:Courier New,monospace;")}${TD(fmtDollars(pricePerBook), "text-align:right;font-weight:700;")}</tr>`);
    });
    allRows.push(`<tr style="background:#dbeafe;"><td colspan="3" style="padding:2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;color:#1e40af;border:1px solid #999;text-align:right;">BUNDLE TOTAL</td><td style="padding:2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;text-align:center;color:#1e40af;border:1px solid #999;">${game.instIds.length}</td><td style="padding:2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;text-align:right;color:#1e40af;border:1px solid #999;">${fmtDollars(gameTotal)}</td></tr>`);
  }
  allRows.push(`<tr style="background:#e0e0e0;"><td colspan="3" style="padding:2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;color:#000;border:1px solid #999;text-align:right;">TOTAL BUNDLE</td><td style="padding:2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;text-align:center;color:#000;border:1px solid #999;">${grandTotalBooks}</td><td style="padding:2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;text-align:right;color:#000;border:1px solid #999;">${fmtDollars(grandTotalDollars)}</td></tr>`);
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"/></head>
<body style="margin:0;padding:10px;background:#ffffff;">
<table width="540" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-family:Arial,sans-serif;">
  <tr><td style="padding-bottom:2px;"><span style="font-size:10px;font-weight:700;color:#000;">${stateName} Scratch Counter &mdash; Bundle Inventory Report</span></td></tr>
  <tr><td style="padding-bottom:8px;"><span style="font-size:9px;color:#333;">Date: ${date}</span></td></tr>
  <tr><td style="padding-bottom:8px;"><table cellpadding="0" cellspacing="0" style="border-collapse:collapse;"><tr>
    <td style="padding:2px 8px 2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;color:#fff;background:#333;border:1px solid #000;">Total Bundles</td>
    <td style="padding:2px 12px 2px 5px;font-size:9px;font-family:Arial,sans-serif;color:#000;background:#f2f2f2;border:1px solid #999;">${grandTotalBooks}</td>
    <td style="padding:2px 8px 2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;color:#fff;background:#333;border:1px solid #000;">Total Value</td>
    <td style="padding:2px 12px 2px 5px;font-size:9px;font-family:Arial,sans-serif;color:#000;background:#f2f2f2;border:1px solid #999;">${fmtDollars(grandTotalDollars)}</td>
    <td style="padding:2px 8px 2px 5px;font-size:9px;font-family:Arial,sans-serif;font-weight:700;color:#fff;background:#333;border:1px solid #000;">Games</td>
    <td style="padding:2px 12px 2px 5px;font-size:9px;font-family:Arial,sans-serif;color:#000;background:#f2f2f2;border:1px solid #999;">${games.length}</td>
  </tr></table></td></tr>
  <tr><td>
    <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:540px;">
      <thead><tr>
        ${TH("NO", "text-align:center;")}
        ${TH("Game #")}
        ${TH("Game Name", "text-align:left;")}
        ${TH("Book #", "text-align:center;")}
        ${TH("$/Book", "text-align:right;")}
      </tr></thead>
      <tbody>${books.length ? allRows.join("") : `<tr><td colspan="5" style="padding:4px;text-align:center;font-size:9px;font-family:Arial,sans-serif;color:#666;border:1px solid #999;">No active inventory</td></tr>`}</tbody>
    </table>
  </td></tr>
  <tr><td style="padding-top:6px;"><span style="font-size:8px;color:#888;">${stateName} Scratch Counter &nbsp;&middot;&nbsp; Bundle Report &nbsp;&middot;&nbsp; ${date}</span></td></tr>
</table>
</body>
</html>`;
}

export function buildBundleEmailBody(data: BundleReportData): string {
  const { date, stateName, books } = data;
  type GameGroup = { lid: string; lname: string; lprice: number; lbundle: number; instIds: string[] };
  const gameMap = new Map<string, GameGroup>();
  const gameOrder: string[] = [];
  for (const b of books) {
    if (!gameMap.has(b.lid)) {
      gameMap.set(b.lid, { lid: b.lid, lname: b.lname, lprice: b.lprice, lbundle: b.lbundle, instIds: [] });
      gameOrder.push(b.lid);
    }
    gameMap.get(b.lid)!.instIds.push(b.instId);
  }
  const games = gameOrder.map(lid => gameMap.get(lid)!);
  let grandTotalBooks = 0;
  let grandTotalDollars = 0;
  const lines: string[] = [];
  for (const game of games) {
    const pricePerBook = game.lprice * game.lbundle;
    const gameTotal = pricePerBook * game.instIds.length;
    grandTotalBooks += game.instIds.length;
    grandTotalDollars += gameTotal;
    game.instIds.forEach((instId, i) => {
      const name = cleanName(game.lname).slice(0, 20).padEnd(20);
      const book = instId.padEnd(8);
      const price = `$${Math.round(pricePerBook)}`.padStart(7);
      lines.push(`  ${String(i + 1).padStart(2)}. ${game.lid.padEnd(6)} ${name} ${book} ${price}`);
    });
    lines.push(`     ${"BUNDLE TOTAL".padEnd(38)} ${String(game.instIds.length).padStart(4)} bks  $${Math.round(gameTotal).toLocaleString().padStart(8)}`);
    lines.push(`  ${"—".repeat(58)}`);
  }
  return [
    `${stateName.toUpperCase()} SCRATCH COUNTER - BUNDLE INVENTORY REPORT`,
    `Date: ${date}`,
    ``,
    `SUMMARY`,
    `  Total Bundles: ${grandTotalBooks}`,
    `  Total Value:   $${Math.round(grandTotalDollars).toLocaleString()}`,
    `  Games:         ${games.length}`,
    ``,
    `DETAIL`,
    `  ${"NO".padEnd(4)} ${"Game #".padEnd(6)} ${"Game Name".padEnd(20)} ${"Book #".padEnd(8)} $/Book`,
    `  ${"—".repeat(58)}`,
    ...lines,
    `  ${"TOTAL BUNDLE".padEnd(44)} ${String(grandTotalBooks).padStart(4)} bks  $${Math.round(grandTotalDollars).toLocaleString().padStart(8)}`,
  ].join("\n");
}

export function buildCashHTML(date: string, shift: 1 | 2, data: CashData, instantSale: number): string {
  const n = (v: string) => { const x = parseFloat(v.replace(/[^0-9.]/g, "")); return isNaN(x) ? 0 : x; };
  const fmt = (v: number) => `$${v.toFixed(2)}`;
  const instantPayout = n(data.instantPayout);
  const instantTotal = instantSale - instantPayout;
  const onlineTotal = n(data.onlineSales) - n(data.onlineCancels) - n(data.onlineCashes) - n(data.onlinePromos);
  const customerTotal = n(data.customerCash) - n(data.customerCredit);
  const grandTotal = instantTotal + onlineTotal + customerTotal;
  const overShort = n(data.cashOnHand) - grandTotal;
  const overColor = overShort === 0 ? "#16a34a" : overShort > 0 ? "#2563eb" : "#dc2626";
  const tdBase = "padding:7px 12px;font-family:Arial,sans-serif;font-size:13px;color:#111;";
  const row = (label: string, value: number, bold = false, color = "#111", bg = "transparent") =>
    `<tr><td style="${tdBase}background:${bg};font-weight:${bold ? "700" : "400"};">${label}</td><td style="${tdBase}background:${bg};text-align:right;font-weight:${bold ? "700" : "400"};color:${color};">${fmt(value)}</td></tr>`;
  const sectionHdr = (label: string, bg: string) =>
    `<tr><td colspan="2" style="padding:7px 12px;background:${bg};color:#fff;font-family:Arial,sans-serif;font-weight:700;font-size:13px;">${label}</td></tr>`;
  const totalRow = (value: number) => {
    const c = value < 0 ? "#dc2626" : "#1e40af";
    return `<tr><td style="${tdBase}background:#eff6ff;font-weight:700;color:#1e40af;border-top:1px solid #bfdbfe;">Total</td><td style="${tdBase}background:#eff6ff;font-weight:700;color:${c};text-align:right;border-top:1px solid #bfdbfe;">${fmt(value)}</td></tr>`;
  };
  const tbl = "width:100%;border-collapse:collapse;margin-bottom:16px;font-family:Arial,sans-serif;";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/></head><body style="font-family:Arial,sans-serif;margin:0;padding:20px;color:#111;background:#fff;">
  <h2 style="margin:0 0 4px;font-size:20px;font-family:Arial,sans-serif;">GA Scratch — Cash Reconciliation</h2>
  <p style="color:#666;font-size:13px;margin:0 0 20px;font-family:Arial,sans-serif;">${date} &nbsp;&middot;&nbsp; Shift ${shift}</p>
  <table style="${tbl}">${sectionHdr("Instant Activity","#1e40af")}${row("Instant Sale",instantSale)}${row("Instant Payout",instantPayout,false,"#dc2626")}${totalRow(instantTotal)}</table>
  <table style="${tbl}">${sectionHdr("Online Activity","#6d28d9")}${row("Online Sales",n(data.onlineSales))}${row("Online Cancels",n(data.onlineCancels),false,"#dc2626")}${row("Online Cashes",n(data.onlineCashes),false,"#dc2626")}${row("Online Promos",n(data.onlinePromos),false,"#dc2626")}${totalRow(onlineTotal)}</table>
  <table style="${tbl}">${sectionHdr("Customer","#0f766e")}${row("Customer Credit",n(data.customerCredit),false,"#dc2626")}${row("Customer Cash Received",n(data.customerCash))}${totalRow(customerTotal)}</table>
  <table style="${tbl}"><tr><td style="padding:10px 12px;background:#1e40af;color:#fff;font-family:Arial,sans-serif;font-weight:700;font-size:15px;">Grand Total</td><td style="padding:10px 12px;background:#1e40af;color:#fff;font-family:Arial,sans-serif;font-weight:700;font-size:16px;text-align:right;">${fmt(grandTotal)}</td></tr></table>
  <table style="${tbl}">${row("Cash On Hand",n(data.cashOnHand),true)}</table>
  <table style="width:100%;border-collapse:collapse;border:2px solid ${overColor};"><tr><td style="padding:12px;font-family:Arial,sans-serif;"><strong style="font-size:14px;color:#111;">Over / Short</strong><br/><span style="font-size:12px;color:#666;">Cash On Hand &minus; Grand Total</span></td><td style="padding:12px;text-align:right;font-family:Arial,sans-serif;font-size:22px;font-weight:700;color:${overColor};">${overShort >= 0 ? "+" : ""}${fmt(overShort)}</td></tr></table>
</body></html>`;
}
