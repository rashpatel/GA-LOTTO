export type GAReportScan = {
  onlineSales: number;
  onlineCashes: number;
  onlinePromoCashPrizes: number;
  onlineCommission: number;
  instantSettlements: number;
  instantCashes: number;
  instantPromoCredit: number;
  instantReturns: number;
  instantCommission: number;
  onlCashlessSalesDebit: number;
  onlCashlessSalesComm: number;
  onlCashlessSalesCredit: number;
  insCashlessSalesCredit: number;
  adjustments: number;
};

function amount(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? Math.abs(value) : 0;
  const normalized = String(value ?? "").replace(/,/g, "").replace(/[^0-9.-]/g, "");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? Math.abs(parsed) : 0;
}

export function normalizeGaReportScan(value: unknown): GAReportScan {
  const raw = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return {
    onlineSales: amount(raw.onlineSales),
    onlineCashes: amount(raw.onlineCashes),
    onlinePromoCashPrizes: amount(raw.onlinePromoCashPrizes),
    onlineCommission: amount(raw.onlineCommission),
    instantSettlements: amount(raw.instantSettlements),
    instantCashes: amount(raw.instantCashes),
    instantPromoCredit: amount(raw.instantPromoCredit),
    instantReturns: amount(raw.instantReturns),
    instantCommission: amount(raw.instantCommission),
    onlCashlessSalesDebit: amount(raw.onlCashlessSalesDebit),
    onlCashlessSalesComm: amount(raw.onlCashlessSalesComm),
    onlCashlessSalesCredit: amount(raw.onlCashlessSalesCredit),
    insCashlessSalesCredit: amount(raw.insCashlessSalesCredit),
    adjustments: amount(raw.adjustments),
  };
}