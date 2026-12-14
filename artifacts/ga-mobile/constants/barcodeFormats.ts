export type BarcodeFormat = {
  state: string;
  stateCode: string;
  totalLength: number;
  gameStart: number;
  gameLength: number;
  packStart: number;
  packLength: number;
  ticketStart: number;
  ticketLength: number;
  sampleBarcode?: string;
};

export const BARCODE_FORMATS: BarcodeFormat[] = [
  { state: "Georgia",           stateCode: "GA", totalLength: 24, gameStart: 1, gameLength: 4, packStart: 5,  packLength: 7, ticketStart: 12, ticketLength: 3, sampleBarcode: "142510775270555740843298" },
  { state: "Kentucky",          stateCode: "KY", totalLength: 24, gameStart: 1, gameLength: 3, packStart: 5,  packLength: 6, ticketStart: 11, ticketLength: 3, sampleBarcode: "762107261402352205635235" },
  { state: "Ohio",              stateCode: "OH", totalLength: 18, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 6, ticketStart: 10, ticketLength: 3, sampleBarcode: "618012475170601363" },
  { state: "Minnesota",         stateCode: "MN", totalLength: 20, gameStart: 1, gameLength: 3, packStart: 10, packLength: 6, ticketStart: 16, ticketLength: 3, sampleBarcode: "53027798001120905196" },
  { state: "South Carolina",    stateCode: "SC", totalLength: 22, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 6, ticketStart: 10, ticketLength: 3, sampleBarcode: "2600182170118835168516" },
  { state: "Washington State",  stateCode: "WA", totalLength: 22, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 6, ticketStart: 10, ticketLength: 3, sampleBarcode: "7140031460871841026052" },
  { state: "Virginia",          stateCode: "VA", totalLength: 24, gameStart: 1, gameLength: 4, packStart: 5,  packLength: 6, ticketStart: 11, ticketLength: 3, sampleBarcode: "536104579186382307544554" },
  { state: "Washington D.C.",   stateCode: "DC", totalLength: 16, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 5, ticketStart: 9,  ticketLength: 3, sampleBarcode: "6040158410735023" },
  { state: "West Virginia",     stateCode: "WV", totalLength: 24, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 6, ticketStart: 10, ticketLength: 3, sampleBarcode: "112901136718348883582309" },
  { state: "Maryland",          stateCode: "MD", totalLength: 20, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 6, ticketStart: 10, ticketLength: 3, sampleBarcode: "73801192408290555848" },
  { state: "Colorado",          stateCode: "CO", totalLength: 22, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 6, ticketStart: 10, ticketLength: 3, sampleBarcode: "4890088692933012764553" },
  { state: "Costa Rica",        stateCode: "CR", totalLength: 12, gameStart: 1, gameLength: 4, packStart: 5,  packLength: 5, ticketStart: 10, ticketLength: 3, sampleBarcode: "10704555081" },
  { state: "Florida",           stateCode: "FL", totalLength: 24, gameStart: 1, gameLength: 4, packStart: 6,  packLength: 6, ticketStart: 12, ticketLength: 3, sampleBarcode: "102600017552041900067878" },
  { state: "Illinois",          stateCode: "IL", totalLength: 20, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 6, ticketStart: 10, ticketLength: 3, sampleBarcode: "60902500817282720351" },
  { state: "New Mexico",        stateCode: "NM", totalLength: 22, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 6, ticketStart: 10, ticketLength: 3, sampleBarcode: "4750057950358195703779" },
  { state: "Oklahoma",          stateCode: "OK", totalLength: 22, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 6, ticketStart: 10, ticketLength: 3, sampleBarcode: "1450067711490059296293" },
  { state: "Pennsylvania",      stateCode: "PA", totalLength: 20, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 6, ticketStart: 10, ticketLength: 3, sampleBarcode: "76901372101256700000" },
  { state: "Texas",             stateCode: "TX", totalLength: 24, gameStart: 1, gameLength: 4, packStart: 6,  packLength: 6, ticketStart: 12, ticketLength: 3, sampleBarcode: "112501435860633414925942" },
  { state: "US Virgin Islands", stateCode: "VI", totalLength: 20, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 6, ticketStart: 10, ticketLength: 3, sampleBarcode: "06100306002916537964" },
  { state: "Wisconsin",         stateCode: "WI", totalLength: 22, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 6, ticketStart: 10, ticketLength: 3, sampleBarcode: "8891064262787625080562" },
  { state: "New Jersey",        stateCode: "NJ", totalLength: 24, gameStart: 1, gameLength: 5, packStart: 6,  packLength: 6, ticketStart: 12, ticketLength: 3 },
  { state: "Delaware",          stateCode: "DE", totalLength: 14, gameStart: 1, gameLength: 3, packStart: 4,  packLength: 5, ticketStart: 10, ticketLength: 3 },
];

export function getFormatByState(stateCode: string): BarcodeFormat | undefined {
  return BARCODE_FORMATS.find(f => f.stateCode === stateCode);
}

export function getFormatByLength(length: number): BarcodeFormat[] {
  return BARCODE_FORMATS.filter(f => f.totalLength === length);
}
