export function normalizeGaInvoiceGameId(value: string | number): string {
  const digits = String(value).replace(/\D/g, "");
  return digits.replace(/^0+/, "") || "0";
}

export function normalizeGaInvoiceInstId(value: string | number): string {
  const digits = String(value).replace(/\D/g, "");
  return digits.length < 6 ? digits.padStart(6, "0") : digits;
}

export function gaInvoiceInstIdsMatch(first: string, second: string): boolean {
  const firstDigits = first.replace(/\D/g, "");
  const secondDigits = second.replace(/\D/g, "");
  if (!firstDigits || !secondDigits) return false;
  if (firstDigits === secondDigits) return true;

  const [shorter, longer] = firstDigits.length < secondDigits.length
    ? [firstDigits, secondDigits]
    : [secondDigits, firstDigits];
  return shorter.length === 6 && longer.length === 7 && longer.endsWith(shorter);
}