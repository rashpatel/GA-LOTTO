import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { useStoreState } from "@/contexts/StateContext";
import { UnknownGameError } from "@/contexts/TicketContext";
import { useUserCatalog } from "@/contexts/UserCatalogContext";
import { parseBarcode } from "@/utils/barcodeParser";

export type InventoryEntry = {
  id: string;
  lid: string;
  lname: string;
  lprice: number;
  lbundle: number;
  instId: string;
  addedAt: string;
  active: boolean;
  sold: boolean;
  soldAt: string | null;
  onTheFly: boolean;
  inStock: boolean;
  lastNo: number;
  vending: boolean;
};

type AddBookOptions = {
  onTheFly?: boolean;
  inStock?: boolean;
  lbundleOverride?: number;
};

export type ManualEntryParams = {
  lid: string;
  lname: string;
  lprice: number;
  lbundle: number;
  instId: string;
  inStock: boolean;
};

type InventoryContextValue = {
  inventory: InventoryEntry[];
  isLoading: boolean;
  addBook: (barcode: string, options?: AddBookOptions) => Promise<InventoryEntry>;
  addManualEntry: (params: ManualEntryParams) => Promise<InventoryEntry>;
  markSoldOut: (id: string) => Promise<void>;
  moveToFloor: (id: string) => Promise<void>;
  removeBook: (id: string) => Promise<void>;
  clearInventory: () => Promise<void>;
  findByInstId: (instId: string) => InventoryEntry | undefined;
  findSoldByInstId: (instId: string) => InventoryEntry | undefined;
  updateLastNo: (id: string, newLastNo: number) => Promise<void>;
  markVending: (id: string) => Promise<void>;
  unmarkVending: (id: string) => Promise<void>;
  floorBooks: InventoryEntry[];
  stockroomBooks: InventoryEntry[];
  soldBooks: InventoryEntry[];
  vendingBooks: InventoryEntry[];
};

function makeId() {
  return Date.now().toString() + Math.random().toString(36).slice(2, 9);
}

const InventoryContext = createContext<InventoryContextValue | undefined>(undefined);

export function InventoryProvider({ children }: { children: React.ReactNode }) {
  const { findGame } = useUserCatalog();
  const { stateCode } = useStoreState();

  const inventoryKey = `${stateCode.toLowerCase()}-scratch-inventory-v1`;
  const inventoryKeyRef = useRef(inventoryKey);
  inventoryKeyRef.current = inventoryKey;

  const [inventory, setInventory] = useState<InventoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Always-current ref — avoids stale-closure bugs when callbacks are called
  // back-to-back before React re-renders (e.g. addBook then updateLastNo).
  const inventoryRef = useRef<InventoryEntry[]>([]);
  inventoryRef.current = inventory;

  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    setInventory([]);
    inventoryRef.current = [];
    AsyncStorage.getItem(inventoryKey)
      .then((value) => {
        if (!mounted) return;
        if (value) {
          const parsed = JSON.parse(value) as InventoryEntry[];
          if (Array.isArray(parsed)) {
            const raw = parsed as Array<Omit<InventoryEntry, "vending"> & { vending?: boolean }>;
            const migrated: InventoryEntry[] = raw.map((e) => ({ ...e, vending: e.vending ?? false }));
            // Migrate old stockroom entries: active:true + inStock:true → active:false
            const migrated2 = migrated.map((e) => (e.active && e.inStock && !e.sold) ? { ...e, active: false } : e);
            setInventory(migrated2);
            inventoryRef.current = migrated2;
          }
        }
      })
      .catch(() => undefined)
      .finally(() => { if (mounted) setIsLoading(false); });
    return () => { mounted = false; };
  }, [inventoryKey]);

  // persist always uses the array it is given — never reads stale state
  const persist = useCallback(async (next: InventoryEntry[]) => {
    inventoryRef.current = next;          // sync ref immediately (before re-render)
    setInventory(next);
    await AsyncStorage.setItem(inventoryKeyRef.current, JSON.stringify(next));
  }, []);

  const addBook = useCallback(async (barcode: string, options: AddBookOptions = {}): Promise<InventoryEntry> => {
    const parsed = parseBarcode(barcode);
    const game = findGame(parsed.gameId);
    if (!game) throw new UnknownGameError(parsed.gameId);
    const inv = inventoryRef.current;           // always latest
    const existing = inv.find((e) => e.instId === parsed.instId && !e.sold && (e.active || e.inStock));
    if (existing) {
      throw new Error(`Book INSTid ${parsed.instId} is already in inventory.`);
    }
    const isStock = options.inStock ?? false;
    const entry: InventoryEntry = {
      id: makeId(),
      lid: game.lid,
      lname: game.lname,
      lprice: game.lprice,
      lbundle: options.lbundleOverride ?? parsed.lbundle ?? game.lbundle,
      instId: parsed.instId,
      addedAt: new Date().toISOString(),
      active: !isStock,
      sold: false,
      soldAt: null,
      onTheFly: options.onTheFly ?? false,
      inStock: isStock,
      lastNo: 0,
      vending: false,
    };
    await persist([entry, ...inv]);
    return entry;
  }, [findGame, persist]);                      // no `inventory` dep needed — uses ref

  const addManualEntry = useCallback(async (params: ManualEntryParams): Promise<InventoryEntry> => {
    const inv = inventoryRef.current;
    const existing = inv.find((e) => e.instId === params.instId && !e.sold && (e.active || e.inStock));
    if (existing) throw new Error(`Book INSTid ${params.instId} is already in inventory.`);
    const entry: InventoryEntry = {
      id: makeId(),
      lid: params.lid.trim(),
      lname: params.lname.trim(),
      lprice: params.lprice,
      lbundle: params.lbundle,
      instId: params.instId.trim(),
      addedAt: new Date().toISOString(),
      active: !params.inStock,
      sold: false,
      soldAt: null,
      onTheFly: false,
      inStock: params.inStock,
      lastNo: 0,
      vending: false,
    };
    await persist([entry, ...inv]);
    return entry;
  }, [persist]);

  const markSoldOut = useCallback(async (id: string) => {
    await persist(inventoryRef.current.map((e) =>
      e.id === id ? { ...e, sold: true, soldAt: new Date().toISOString(), active: false } : e
    ));
  }, [persist]);

  const moveToFloor = useCallback(async (id: string) => {
    await persist(inventoryRef.current.map((e) =>
      e.id === id ? { ...e, inStock: false, active: true } : e
    ));
  }, [persist]);

  const removeBook = useCallback(async (id: string) => {
    await persist(inventoryRef.current.filter((e) => e.id !== id));
  }, [persist]);

  const clearInventory = useCallback(async () => {
    await persist([]);
  }, [persist]);

  const findByInstId = useCallback((instId: string) => {
    return inventoryRef.current.find((e) => e.instId === instId && !e.sold && (e.active || e.inStock));
  }, []);

  const findSoldByInstId = useCallback((instId: string) => {
    return inventoryRef.current.find((e) => e.instId === instId && e.sold);
  }, []);

  const updateLastNo = useCallback(async (id: string, newLastNo: number) => {
    await persist(inventoryRef.current.map((e) => e.id === id ? { ...e, lastNo: newLastNo } : e));
  }, [persist]);

  const markVending = useCallback(async (id: string) => {
    await persist(inventoryRef.current.map((e) => e.id === id ? { ...e, vending: true } : e));
  }, [persist]);

  const unmarkVending = useCallback(async (id: string) => {
    await persist(inventoryRef.current.map((e) => e.id === id ? { ...e, vending: false } : e));
  }, [persist]);

  const { floorBooks, stockroomBooks, soldBooks, vendingBooks } = useMemo(() => ({
    floorBooks: inventory.filter((e) => e.active && !e.sold && !e.inStock),
    stockroomBooks: inventory.filter((e) => !e.active && !e.sold && e.inStock),
    soldBooks: inventory.filter((e) => e.sold),
    vendingBooks: inventory.filter((e) => e.active && !e.sold && e.vending),
  }), [inventory]);

  const value = useMemo(() => ({
    inventory, isLoading, addBook, addManualEntry, markSoldOut, moveToFloor,
    removeBook, clearInventory, findByInstId, findSoldByInstId, updateLastNo,
    markVending, unmarkVending,
    floorBooks, stockroomBooks, soldBooks, vendingBooks,
  }), [
    inventory, isLoading, addBook, addManualEntry, markSoldOut, moveToFloor,
    removeBook, clearInventory, findByInstId, findSoldByInstId, updateLastNo,
    markVending, unmarkVending,
    floorBooks, stockroomBooks, soldBooks, vendingBooks,
  ]);

  return <InventoryContext.Provider value={value}>{children}</InventoryContext.Provider>;
}

export function useInventory() {
  const ctx = useContext(InventoryContext);
  if (!ctx) throw new Error("useInventory must be used inside InventoryProvider");
  return ctx;
}
