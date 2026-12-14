import assert from "node:assert/strict";

import {
  gaInvoiceInstIdsMatch,
  normalizeGaInvoiceGameId,
  normalizeGaInvoiceInstId,
} from "../utils/invoiceMatching.ts";

assert.equal(normalizeGaInvoiceGameId("01967"), "1967");
assert.equal(normalizeGaInvoiceInstId("027429"), "027429");
assert.equal(normalizeGaInvoiceInstId(27429), "027429");

// GA sample barcode: game 1425 and a seven-digit physical pack identifier.
const gaBarcode = "142510775270555740843298";
const barcodeGameId = gaBarcode.slice(0, 4);
const barcodeInstId = gaBarcode.slice(4, 11);
const invoiceEntry = {
  gameId: normalizeGaInvoiceGameId(`0${barcodeGameId}`),
  instId: normalizeGaInvoiceInstId(barcodeInstId.slice(1)),
};
const inventory = [invoiceEntry];
const activationMatch = inventory.find((entry) => gaInvoiceInstIdsMatch(entry.instId, barcodeInstId));

assert.equal(invoiceEntry.gameId, "1425");
assert.equal(activationMatch, invoiceEntry);

console.log("GA invoice matching fixtures passed.");