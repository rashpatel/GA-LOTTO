import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { GameCatalogEntry, bundleForPrice, findGameCatalogEntry } from "@/constants/gameCatalog";
import { useStoreState } from "@/contexts/StateContext";
import { fetchGaLotteryGames, toCatalogEntry } from "@/utils/gaLotteryGames";

type UserCatalogContextValue = {
  userGames: Record<string, GameCatalogEntry>;
  isLoading: boolean;
  addUserGame: (entry: GameCatalogEntry) => Promise<void>;
  removeUserGame: (lid: string) => Promise<void>;
  clearUserCatalog: () => Promise<void>;
  findGame: (lid: string) => GameCatalogEntry | undefined;
  syncFromGALottery: () => Promise<number>;
};

const UserCatalogContext = createContext<UserCatalogContextValue | undefined>(undefined);

export function UserCatalogProvider({ children }: { children: React.ReactNode }) {
  const { stateCode } = useStoreState();
  const catalogKey = `${stateCode.toLowerCase()}-scratch-user-catalog-v2`;
  const catalogKeyRef = useRef(catalogKey);
  catalogKeyRef.current = catalogKey;

  const [userGames, setUserGames] = useState<Record<string, GameCatalogEntry>>({});
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    setUserGames({});
    AsyncStorage.getItem(catalogKey).then(async raw => {
      if (!mounted) return;
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as Record<string, GameCatalogEntry>;
          const cleaned: Record<string, GameCatalogEntry> = {};
          for (const [lid, entry] of Object.entries(parsed)) {
            if (/^\d{4,}$/.test(lid)) cleaned[lid] = entry;
          }
          setUserGames(cleaned);
          if (Object.keys(cleaned).length !== Object.keys(parsed).length) {
            await AsyncStorage.setItem(catalogKey, JSON.stringify(cleaned));
          }
        } catch {}
      }
      setIsLoading(false);
    });
    return () => { mounted = false; };
  }, [catalogKey]);

  const persist = useCallback(async (games: Record<string, GameCatalogEntry>) => {
    setUserGames(games);
    await AsyncStorage.setItem(catalogKeyRef.current, JSON.stringify(games));
  }, []);

  const addUserGame = useCallback(async (entry: GameCatalogEntry) => {
    await persist({ ...userGames, [entry.lid]: entry });
  }, [userGames, persist]);

  const removeUserGame = useCallback(async (lid: string) => {
    const next = { ...userGames };
    delete next[lid];
    await persist(next);
  }, [userGames, persist]);

  const findGame = useCallback((lid: string): GameCatalogEntry | undefined => {
    return userGames[lid] ?? findGameCatalogEntry(lid);
  }, [userGames]);

  const syncFromGALottery = useCallback(async (): Promise<number> => {
    const rawGames = await fetchGaLotteryGames();
    const current = { ...userGames };
    let added = 0;
    let changed = false;
    for (const game of rawGames) {
      const builtIn = findGameCatalogEntry(game.lid);
      const existing = current[game.lid];
      const known = builtIn ?? existing;
      if (!known) added++;
      const sameAsBuiltIn = !!builtIn
        && builtIn.lname === game.lname
        && builtIn.lprice === game.lprice
        && builtIn.lbundle === game.lbundle
        && builtIn.ltop === game.ltop;
      if (sameAsBuiltIn && !existing) continue;
      const next = toCatalogEntry(game, existing?.addedAt ?? builtIn?.addedAt);
      if (
        !existing
        || existing.lname !== next.lname
        || existing.lprice !== next.lprice
        || existing.lbundle !== next.lbundle
        || existing.ltop !== next.ltop
      ) {
        current[game.lid] = next;
        changed = true;
      }
    }

    if (changed) await persist(current);
    return added;
  }, [userGames, persist]);

  const clearUserCatalog = useCallback(async () => {
    setUserGames({});
    await AsyncStorage.removeItem(catalogKeyRef.current);
  }, []);

  const syncRef = useRef(syncFromGALottery);
  syncRef.current = syncFromGALottery;
  useEffect(() => {
    if (isLoading) return;
    syncRef.current().catch(() => {});
  }, [isLoading, catalogKey]);

  const value = useMemo(
    () => ({ userGames, isLoading, addUserGame, removeUserGame, clearUserCatalog, findGame, syncFromGALottery }),
    [userGames, isLoading, addUserGame, removeUserGame, clearUserCatalog, findGame, syncFromGALottery],
  );

  return <UserCatalogContext.Provider value={value}>{children}</UserCatalogContext.Provider>;
}

export function useUserCatalog() {
  const v = useContext(UserCatalogContext);
  if (!v) throw new Error("useUserCatalog must be inside UserCatalogProvider");
  return v;
}

export function makeGameEntry(lid: string, lname: string, lprice: number, ltop?: number): GameCatalogEntry {
  return { lid, lname, lprice, lbundle: bundleForPrice(lprice), ltop, addedAt: new Date().toISOString() };
}
