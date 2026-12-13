import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { useStoreState } from "@/contexts/StateContext";
import { useUserCatalog } from "@/contexts/UserCatalogContext";
import { parseBarcode } from "@/utils/barcodeParser";
import { localDateStr } from "@/utils/dateUtils";

export type ShiftNumber = 1 | 2;

export type ParsedNjBarcode = {
  barcode: string;
  gameId: string;
  instId: string;
  serialNo: number;
};

export type BookEntry = {
  id: string;
  gameId: string;
  instId: string;
  displayName: string;
  lprice: number;
  lbundle: number;
  shift: ShiftNumber;
  startSerial: number;
  endSerial: number;
  scannedAt: string;
};

export type BookSaleResult = {
  qtySold: number;
  dollars: number;
};

export function calcSale(entry: BookEntry): BookSaleResult {
  const qty = entry.endSerial - entry.startSerial;
  return { qtySold: qty >= 0 ? qty : 0, dollars: qty >= 0 ? qty * entry.lprice : 0 };
}

export type ShiftSummary = {
  shift: ShiftNumber;
  totalBooks: number;
  totalQtySold: number;
  totalDollars: number;
  byGame: GameSummary[];
};

export type GameSummary = {
  gameId: string;
  displayName: string;
  lprice: number;
  lbundle: number;
  books: number;
  qtySold: number;
  dollars: number;
};

export type FinishBookParams = {
  instId: string;
  gameId: string;
  shift: ShiftNumber;
  startSerial: number;
  endSerial: number;
};

type TicketContextValue = {
  books: BookEntry[];
  currentShift: ShiftNumber;
  setCurrentShift: (shift: ShiftNumber) => Promise<void>;
  isLoading: boolean;
  scanBarcode: (barcode: string, options: ScanOptions) => Promise<ScanResult>;
  recordBookFinished: (params: FinishBookParams) => Promise<BookEntry>;
  updateBook: (id: string, changes: Partial<Pick<BookEntry, "shift" | "startSerial" | "endSerial" | "displayName" | "lprice" | "lbundle">>) => Promise<void>;
  deleteBook: (id: string) => Promise<void>;
  clearBooks: () => Promise<void>;
  shiftSummary: (shift: ShiftNumber, dateStr?: string) => ShiftSummary;
};

export type ScanOptions = {
  shift: ShiftNumber;
};

export type ScanResult = {
  book: BookEntry;
};

const TicketContext = createContext<TicketContextValue | undefined>(undefined);

function makeId() {
  return Date.now().toString() + Math.random().toString(36).slice(2, 11);
}

// Kept for backward compatibility
export function parseNjBarcode(value: string): ParsedNjBarcode {
  const barcode = value.trim().replace(/\s+/g, "");
  if (!/^\d{24}$/.test(barcode)) {
    throw new Error("NJ scratch barcode must be exactly 24 numeric digits.");
  }
  return {
    barcode,
    gameId: barcode.slice(0, 5),
    instId: barcode.slice(5, 11),
    serialNo: Number(barcode.slice(11, 14)),
  };
}

export class UnknownGameError extends Error {
  constructor(public gameId: string) {
    super(`UNKNOWN_GAME:${gameId}`);
    this.name = "UnknownGameError";
  }
}

export function TicketProvider({ children }: { children: React.ReactNode }) {
  const { findGame } = useUserCatalog();
  const { stateCode } = useStoreState();

  const booksKey = `${stateCode.toLowerCase()}-scratch-sales-v1`;
  const shiftKey = `${stateCode.toLowerCase()}-scratch-counter-shift`;
  const booksKeyRef = useRef(booksKey);
  booksKeyRef.current = booksKey;
  const shiftKeyRef = useRef(shiftKey);
  shiftKeyRef.current = shiftKey;

  const [books, setBooks] = useState<BookEntry[]>([]);
  const [currentShift, setCurrentShiftState] = useState<ShiftNumber>(1);
  const [isLoading, setIsLoading] = useState(true);

  // Always-current ref — avoids stale-closure bugs when scanBarcode is called
  // back-to-back before React re-renders (duplicate check + serial check).
  const booksRef = useRef<BookEntry[]>([]);
  booksRef.current = books;

  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    setBooks([]);
    booksRef.current = [];
    setCurrentShiftState(1);
    Promise.all([AsyncStorage.getItem(booksKey), AsyncStorage.getItem(shiftKey)])
      .then(([booksValue, shiftValue]) => {
        if (!mounted) return;
        if (booksValue) {
          const parsed = JSON.parse(booksValue) as BookEntry[];
          if (Array.isArray(parsed)) {
            setBooks(parsed);
            booksRef.current = parsed;
          }
        }
        if (shiftValue === "2") setCurrentShiftState(2);
      })
      .catch(() => undefined)
      .finally(() => { if (mounted) setIsLoading(false); });
    return () => { mounted = false; };
  }, [booksKey, shiftKey]);

  const persistBooks = useCallback(async (nextBooks: BookEntry[]) => {
    booksRef.current = nextBooks;           // sync ref immediately (before re-render)
    setBooks(nextBooks);
    await AsyncStorage.setItem(booksKeyRef.current, JSON.stringify(nextBooks));
  }, []);

  const setCurrentShift = useCallback(async (shift: ShiftNumber) => {
    setCurrentShiftState(shift);
    await AsyncStorage.setItem(shiftKeyRef.current, String(shift));
  }, []);

  const scanBarcode = useCallback(
    async (barcode: string, options: ScanOptions): Promise<ScanResult> => {
      const parsed = parseBarcode(barcode);
      const game = findGame(parsed.gameId);
      if (!game) throw new UnknownGameError(parsed.gameId);

      // Always read the ref — never the stale closure — so rapid back-to-back
      // scans see the books that were JUST added in the same tick.
      const currentBooks = booksRef.current;
      const today = localDateStr(new Date().toISOString());

      // Bug 2 fix: duplicate check uses always-current booksRef
      const existing = currentBooks.find(
        (b) => b.instId === parsed.instId && b.shift === options.shift && localDateStr(b.scannedAt) === today
      );
      if (existing) {
        throw new Error(
          `Book INSTid ${parsed.instId} was already scanned for Shift ${options.shift} today. Delete it first to re-enter.`
        );
      }

      // Bug 3 fix: compute startSerial from booksRef — not a stale prop passed in
      const prevBook = [...currentBooks]
        .filter((b) => b.instId === parsed.instId)
        .sort((a, b) => new Date(b.scannedAt).getTime() - new Date(a.scannedAt).getTime())[0];
      const startSerial = prevBook ? prevBook.endSerial : 0;

      if (parsed.serialNo < startSerial) {
        throw new Error(
          `Serial ${String(parsed.serialNo).padStart(3, "0")} is less than expected ${String(startSerial).padStart(3, "0")}. Check barcode — serial must not go backward.`
        );
      }

      const entry: BookEntry = {
        id: makeId(),
        gameId: parsed.gameId,
        instId: parsed.instId,
        displayName: game.lname,
        lprice: game.lprice,
        lbundle: parsed.lbundle ?? game.lbundle,
        shift: options.shift,
        startSerial,
        endSerial: parsed.serialNo,
        scannedAt: new Date().toISOString(),
      };
      await persistBooks([entry, ...currentBooks]);
      return { book: entry };
    },
    [findGame, persistBooks],
  );

  const recordBookFinished = useCallback(
    async (params: FinishBookParams): Promise<BookEntry> => {
      const game = findGame(params.gameId);
      if (!game) throw new Error(`Game ${params.gameId} not found in table.`);

      const currentBooks = booksRef.current;
      const today = localDateStr(new Date().toISOString());
      const existing = currentBooks.find((b) => b.instId === params.instId && b.shift === params.shift && localDateStr(b.scannedAt) === today);
      if (existing) throw new Error(`Book INSTid ${params.instId} already recorded for Shift ${params.shift} today.`);

      if (params.endSerial < params.startSerial) {
        throw new Error(`Final serial (${String(params.endSerial).padStart(3, "0")}) is less than start serial (${String(params.startSerial).padStart(3, "0")}).`);
      }

      const entry: BookEntry = {
        id: makeId(),
        gameId: params.gameId,
        instId: params.instId,
        displayName: game.lname,
        lprice: game.lprice,
        lbundle: game.lbundle,
        shift: params.shift,
        startSerial: params.startSerial,
        endSerial: params.endSerial,
        scannedAt: new Date().toISOString(),
      };
      await persistBooks([entry, ...currentBooks]);
      return entry;
    },
    [findGame, persistBooks],
  );

  const updateBook = useCallback(
    async (id: string, changes: Partial<Pick<BookEntry, "shift" | "startSerial" | "endSerial" | "displayName" | "lprice" | "lbundle">>) => {
      await persistBooks(booksRef.current.map((b) => b.id === id ? { ...b, ...changes } : b));
    },
    [persistBooks],
  );

  const deleteBook = useCallback(
    async (id: string) => {
      await persistBooks(booksRef.current.filter((b) => b.id !== id));
    },
    [persistBooks],
  );

  const clearBooks = useCallback(async () => {
    await persistBooks([]);
  }, [persistBooks]);

  const shiftSummary = useCallback(
    (shift: ShiftNumber, dateStr?: string): ShiftSummary => {
      const shiftBooks = books.filter((b) => {
        if (b.shift !== shift) return false;
        if (dateStr) return localDateStr(b.scannedAt) === dateStr;
        return true;
      });
      const byGameMap = new Map<string, GameSummary>();
      for (const book of shiftBooks) {
        const sale = calcSale(book);
        const existing = byGameMap.get(book.gameId);
        if (existing) {
          existing.books += 1;
          existing.qtySold += sale.qtySold;
          existing.dollars += sale.dollars;
        } else {
          byGameMap.set(book.gameId, {
            gameId: book.gameId,
            displayName: book.displayName,
            lprice: book.lprice,
            lbundle: book.lbundle,
            books: 1,
            qtySold: sale.qtySold,
            dollars: sale.dollars,
          });
        }
      }
      const byGame = Array.from(byGameMap.values()).sort((a, b) => b.dollars - a.dollars);
      const totalQtySold = byGame.reduce((s, g) => s + g.qtySold, 0);
      const totalDollars = byGame.reduce((s, g) => s + g.dollars, 0);
      return { shift, totalBooks: shiftBooks.length, totalQtySold, totalDollars, byGame };
    },
    [books],
  );

  const value = useMemo(
    () => ({ books, currentShift, setCurrentShift, isLoading, scanBarcode, recordBookFinished, updateBook, deleteBook, clearBooks, shiftSummary }),
    [books, clearBooks, currentShift, deleteBook, isLoading, recordBookFinished, updateBook, scanBarcode, setCurrentShift, shiftSummary],
  );

  return <TicketContext.Provider value={value}>{children}</TicketContext.Provider>;
}

export function useTickets() {
  const value = useContext(TicketContext);
  if (!value) throw new Error("useTickets must be used inside TicketProvider");
  return value;
}
