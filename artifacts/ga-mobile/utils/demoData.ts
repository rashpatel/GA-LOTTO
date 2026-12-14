import AsyncStorage from "@react-native-async-storage/async-storage";
import gameCatalog, { GameCatalogEntry } from "@/constants/gameCatalog";
import { BUNDLED_CATALOG_VERSION, mergeBundledGames } from "@/utils/catalogMerge";
import { BookEntry } from "@/contexts/TicketContext";

const PREFIX = "ga";
const CATALOG_KEY = `${PREFIX}-scratch-user-catalog-v2`;
const LEGACY_CATALOG_KEY = `${PREFIX}-scratch-user-catalog-v1`;
const BOOKS_KEY = `${PREFIX}-scratch-sales-v1`;
const SHIFT_KEY = `${PREFIX}-scratch-counter-shift`;

function todayTs(h: number, m: number): string {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}

function makeId(i: number): string {
  return `demo${Date.now() + i}x${Math.random().toString(36).slice(2, 9)}`;
}

const DEMO_GAMES: Record<string, GameCatalogEntry> = {
  "1897": { lid: "1897", lname: "BONUS STAR MILLIONS", lprice: 10, lbundle: 50, addedAt: todayTs(8, 0) },
  "1894": { lid: "1894", lname: "HIT $1,000", lprice: 20, lbundle: 30, addedAt: todayTs(8, 0) },
  "1892": { lid: "1892", lname: "Hit $250", lprice: 5, lbundle: 80, addedAt: todayTs(8, 0) },
  "1891": { lid: "1891", lname: "Hit $100", lprice: 2, lbundle: 200, addedAt: todayTs(8, 0) },
  "1888": { lid: "1888", lname: "MILLIONAIRE JUMBO BUCKS", lprice: 20, lbundle: 30, addedAt: todayTs(8, 0) },
  "1882": { lid: "1882", lname: "COLD HARD CASH", lprice: 5, lbundle: 80, addedAt: todayTs(8, 0) },
  "1879": { lid: "1879", lname: "GEORGIA MILLIONAIRE", lprice: 10, lbundle: 50, addedAt: todayTs(8, 0) },
};

function buildDemoBooks(): BookEntry[] {
  return [
    { id: makeId(1), gameId: "1897", instId: "000101", displayName: "BONUS STAR MILLIONS", lprice: 10, lbundle: 50, shift: 1, startSerial: 0, endSerial: 22, scannedAt: todayTs(9, 10) },
    { id: makeId(2), gameId: "1897", instId: "000102", displayName: "BONUS STAR MILLIONS", lprice: 10, lbundle: 50, shift: 1, startSerial: 0, endSerial: 18, scannedAt: todayTs(9, 20) },
    { id: makeId(3), gameId: "1894", instId: "000201", displayName: "HIT $1,000", lprice: 20, lbundle: 30, shift: 1, startSerial: 0, endSerial: 11, scannedAt: todayTs(9, 50) },
    { id: makeId(4), gameId: "1892", instId: "000301", displayName: "Hit $250", lprice: 5, lbundle: 80, shift: 1, startSerial: 0, endSerial: 40, scannedAt: todayTs(10, 15) },
    { id: makeId(5), gameId: "1891", instId: "000401", displayName: "Hit $100", lprice: 2, lbundle: 200, shift: 1, startSerial: 0, endSerial: 62, scannedAt: todayTs(10, 40) },
    { id: makeId(6), gameId: "1882", instId: "000501", displayName: "COLD HARD CASH", lprice: 5, lbundle: 80, shift: 1, startSerial: 0, endSerial: 35, scannedAt: todayTs(11, 10) },
    { id: makeId(7), gameId: "1879", instId: "000601", displayName: "GEORGIA MILLIONAIRE", lprice: 10, lbundle: 50, shift: 1, startSerial: 0, endSerial: 29, scannedAt: todayTs(11, 45) },
    { id: makeId(8), gameId: "1888", instId: "000701", displayName: "MILLIONAIRE JUMBO BUCKS", lprice: 20, lbundle: 30, shift: 1, startSerial: 0, endSerial: 7, scannedAt: todayTs(12, 10) },
    { id: makeId(9), gameId: "1897", instId: "000103", displayName: "BONUS STAR MILLIONS", lprice: 10, lbundle: 50, shift: 2, startSerial: 0, endSerial: 16, scannedAt: todayTs(14, 5) },
    { id: makeId(10), gameId: "1894", instId: "000202", displayName: "HIT $1,000", lprice: 20, lbundle: 30, shift: 2, startSerial: 0, endSerial: 8, scannedAt: todayTs(14, 35) },
    { id: makeId(11), gameId: "1892", instId: "000302", displayName: "Hit $250", lprice: 5, lbundle: 80, shift: 2, startSerial: 0, endSerial: 31, scannedAt: todayTs(15, 10) },
    { id: makeId(12), gameId: "1882", instId: "000502", displayName: "COLD HARD CASH", lprice: 5, lbundle: 80, shift: 2, startSerial: 0, endSerial: 44, scannedAt: todayTs(15, 50) },
    { id: makeId(13), gameId: "1879", instId: "000602", displayName: "GEORGIA MILLIONAIRE", lprice: 10, lbundle: 50, shift: 2, startSerial: 0, endSerial: 21, scannedAt: todayTs(16, 20) },
  ];
}

export async function loadDemoData(): Promise<void> {
  const books = buildDemoBooks();
  const merged = mergeBundledGames(DEMO_GAMES, gameCatalog, 0);
  await Promise.all([
    AsyncStorage.setItem(CATALOG_KEY, JSON.stringify(merged.games)),
    AsyncStorage.setItem(`${CATALOG_KEY}-bundled-version`, String(BUNDLED_CATALOG_VERSION)),
    AsyncStorage.setItem(BOOKS_KEY, JSON.stringify(books)),
    AsyncStorage.setItem(SHIFT_KEY, "1"),
  ]);
}

export async function clearDemoData(): Promise<void> {
  await AsyncStorage.multiRemove([CATALOG_KEY, LEGACY_CATALOG_KEY, `${CATALOG_KEY}-bundled-version`, BOOKS_KEY, SHIFT_KEY]);
}
