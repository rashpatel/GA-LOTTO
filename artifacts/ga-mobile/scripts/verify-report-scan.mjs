import assert from "node:assert/strict";

import { normalizeGaReportScan } from "../utils/gaReportScan.ts";

const report = normalizeGaReportScan({
  onlineSales: 268.5,
  onlineCashes: 80,
  onlineCommission: 16.11,
  instantSettlements: 6000,
  instantCashes: 179,
  instantCommission: 360,
});

assert.equal(report.onlinePromoCashPrizes, 0);
assert.equal(report.instantPromoCredit, 0);
assert.equal(report.instantReturns, 0);
assert.equal(normalizeGaReportScan({ instantSettlements: "$5,461.00" }).instantSettlements, 5461);
assert.equal(normalizeGaReportScan({ instantSettlements: "5,461.00" }).instantSettlements, 5461);
assert.equal(normalizeGaReportScan({ instantSettlements: "-$5,461.00" }).instantSettlements, 5461);
assert.equal(normalizeGaReportScan({ instantSettlements: "defined" }).instantSettlements, 0);

const netOnline = report.onlineSales - report.onlineCashes - report.onlinePromoCashPrizes - report.onlineCommission;
const netInstant = report.instantSettlements - report.instantCashes - report.instantPromoCredit - report.instantReturns - report.instantCommission;
assert.equal(netOnline, 172.39);
assert.equal(netInstant, 5461);
assert.equal(netOnline + netInstant + report.adjustments, 5633.39);

console.log("GA report scan fixtures passed.");