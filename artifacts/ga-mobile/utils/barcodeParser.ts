import { getFormatByState } from "@/constants/barcodeFormats";

export type ParsedBarcode = {
  barcode: string;
  gameId: string;
  instId: string;
  serialNo: number;
  lbundle: number | null;
  stateCode: "GA";
};

export class InvalidBarcodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidBarcodeError";
  }
}

export function parseBarcode(value: string): ParsedBarcode {
  const barcode = value.trim().replace(/\D/g, "");

  const fmt = getFormatByState("GA");
  if (!fmt) throw new InvalidBarcodeError("GA barcode format not configured.");

  if (barcode.length !== fmt.totalLength) {
    throw new InvalidBarcodeError(
      `Invalid barcode: ${barcode.length} digits scanned. GA books scan as ${fmt.totalLength} digits.`
    );
  }

  const gameStart = fmt.gameStart - 1;
  const gameEnd = gameStart + fmt.gameLength;
  const packStart = fmt.packStart - 1;
  const packEnd = packStart + fmt.packLength;
  const ticketStart = fmt.ticketStart - 1;
  const ticketEnd = ticketStart + fmt.ticketLength;

  return {
    barcode,
    gameId: String(parseInt(barcode.slice(gameStart, gameEnd), 10)),
    instId: barcode.slice(packStart, packEnd),
    serialNo: Number(barcode.slice(ticketStart, ticketEnd)),
    lbundle: null,
    stateCode: "GA",
  };
}
