import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { useStoreState } from "@/contexts/StateContext";
import type { ShiftNumber } from "@/contexts/TicketContext";

export type GuardRecord = {
  id: string;
  date: string;
  shift: ShiftNumber;
  lockedAt: string;
};

type LogicGuardContextValue = {
  guardRecords: GuardRecord[];
  isLoading: boolean;
  todayStr: string;
  isShiftLocked: (shift: ShiftNumber) => boolean;
  lockShift: (shift: ShiftNumber) => Promise<GuardRecord>;
  clearGuard: () => Promise<void>;
};

const LogicGuardContext = createContext<LogicGuardContextValue | undefined>(undefined);

function makeId() {
  return Date.now().toString() + Math.random().toString(36).slice(2, 9);
}

function realDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function LogicGuardProvider({ children }: { children: React.ReactNode }) {
  const { stateCode } = useStoreState();
  const guardKey = `${stateCode.toLowerCase()}-scratch-logic-guard-v1`;
  const guardKeyRef = useRef(guardKey);
  guardKeyRef.current = guardKey;

  const [records, setRecords] = useState<GuardRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [todayStr, setTodayStr] = useState(realDateStr);

  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    setRecords([]);
    AsyncStorage.getItem(guardKey)
      .then((guardVal) => {
        if (!mounted) return;
        if (guardVal) {
          const parsed = JSON.parse(guardVal) as GuardRecord[];
          if (Array.isArray(parsed)) {
            setRecords(parsed.map(r => ({ id: r.id, date: r.date, shift: r.shift, lockedAt: r.lockedAt })));
          }
        }
      })
      .catch(() => undefined)
      .finally(() => { if (mounted) setIsLoading(false); });
    return () => { mounted = false; };
  }, [guardKey]);

  // Refresh todayStr every 5 seconds so date changes (manual or midnight rollover) are picked up
  useEffect(() => {
    const id = setInterval(() => setTodayStr(realDateStr()), 5000);
    return () => clearInterval(id);
  }, []);

  const persist = useCallback(async (next: GuardRecord[]) => {
    setRecords(next);
    await AsyncStorage.setItem(guardKeyRef.current, JSON.stringify(next));
  }, []);

  const isShiftLocked = useCallback(
    (shift: ShiftNumber) => records.some((r) => r.date === todayStr && r.shift === shift),
    [records, todayStr],
  );

  const lockShift = useCallback(
    async (shift: ShiftNumber): Promise<GuardRecord> => {
      if (records.some((r) => r.date === todayStr && r.shift === shift)) {
        throw new Error(`Shift ${shift} is already locked for today.`);
      }
      const record: GuardRecord = {
        id: makeId(),
        date: todayStr,
        shift,
        lockedAt: new Date().toISOString(),
      };
      await persist([record, ...records]);
      return record;
    },
    [records, persist, todayStr],
  );

  const clearGuard = useCallback(async () => {
    await persist([]);
  }, [persist]);

  const value = useMemo(
    () => ({ guardRecords: records, isLoading, todayStr, isShiftLocked, lockShift, clearGuard }),
    [records, isLoading, todayStr, isShiftLocked, lockShift, clearGuard],
  );

  return <LogicGuardContext.Provider value={value}>{children}</LogicGuardContext.Provider>;
}

export function useLogicGuard() {
  const ctx = useContext(LogicGuardContext);
  if (!ctx) throw new Error("useLogicGuard must be used inside LogicGuardProvider");
  return ctx;
}
