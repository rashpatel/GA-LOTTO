import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

const STORAGE_KEY = "@ga_cash_reconc_v3";

export type ShiftCashData = {
  // Online Summary
  onlineSales: string;           // NET SALES (from terminal)
  onlineCashes: string;          // CASHES
  onlinePromoCashPrizes: string; // PROMO CASH PRIZES
  onlineCommission: string;      // SALES COMMISSION
  // Instant Summary
  instantSettlements: string;    // SETTLEMENTS
  instantCashes: string;         // CASHES
  instantPromoCredit: string;    // PROMO CREDIT
  instantReturns: string;        // RETURNS
  instantCommission: string;     // SALES COMMISSION
  // Cashless Summary
  onlCashlessSalesDebit: string;
  onlCashlessSalesComm: string;
  onlCashlessSalesCredit: string;
  insCashlessSalesCredit: string;
  // Bottom
  adjustments: string;
  cashOnHand: string;
};

const EMPTY: ShiftCashData = {
  onlineSales: "",
  onlineCashes: "",
  onlinePromoCashPrizes: "",
  onlineCommission: "",
  instantSettlements: "",
  instantCashes: "",
  instantPromoCredit: "",
  instantReturns: "",
  instantCommission: "",
  onlCashlessSalesDebit: "",
  onlCashlessSalesComm: "",
  onlCashlessSalesCredit: "",
  insCashlessSalesCredit: "",
  adjustments: "",
  cashOnHand: "",
};

type StoredData = { shift1: ShiftCashData; shift2: ShiftCashData };

type CashReconcContextValue = {
  isLoading: boolean;
  getShiftData: (shift: 1 | 2) => ShiftCashData;
  updateField: (shift: 1 | 2, field: keyof ShiftCashData, value: string) => Promise<void>;
  clearShift: (shift: 1 | 2) => Promise<void>;
  clearAll: () => Promise<void>;
};

const CashReconcContext = createContext<CashReconcContextValue | undefined>(undefined);

export function CashReconcProvider({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [data, setData] = useState<StoredData>({ shift1: { ...EMPTY }, shift2: { ...EMPTY } });
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw) as StoredData;
          // Merge with EMPTY so new fields default to "" on old data
          setData({
            shift1: { ...EMPTY, ...parsed.shift1 },
            shift2: { ...EMPTY, ...parsed.shift2 },
          });
          dataRef.current = parsed;
        }
      })
      .catch(() => undefined)
      .finally(() => setIsLoading(false));
  }, []);

  const persist = useCallback(async (next: StoredData) => {
    dataRef.current = next;
    setData(next);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }, []);

  const getShiftData = useCallback((shift: 1 | 2): ShiftCashData => {
    return { ...EMPTY, ...dataRef.current[shift === 1 ? "shift1" : "shift2"] };
  }, []);

  const updateField = useCallback(async (shift: 1 | 2, field: keyof ShiftCashData, value: string) => {
    const key = shift === 1 ? "shift1" : "shift2";
    const next = { ...dataRef.current, [key]: { ...dataRef.current[key], [field]: value } };
    await persist(next);
  }, [persist]);

  const clearShift = useCallback(async (shift: 1 | 2) => {
    const key = shift === 1 ? "shift1" : "shift2";
    const next = { ...dataRef.current, [key]: { ...EMPTY } };
    await persist(next);
  }, [persist]);

  const clearAll = useCallback(async () => {
    const empty: StoredData = { shift1: { ...EMPTY }, shift2: { ...EMPTY } };
    dataRef.current = empty;
    setData(empty);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(empty));
    await AsyncStorage.removeItem("@ga_cash_history_v1");
  }, []);

  const value = useMemo(() => ({ isLoading, getShiftData, updateField, clearShift, clearAll }),
    [isLoading, getShiftData, updateField, clearShift, clearAll]);

  return <CashReconcContext.Provider value={value}>{children}</CashReconcContext.Provider>;
}

export function useCashReconc() {
  const ctx = useContext(CashReconcContext);
  if (!ctx) throw new Error("useCashReconc must be used inside CashReconcProvider");
  return ctx;
}
