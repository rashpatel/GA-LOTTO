import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import gameCatalog, { GameCatalogEntry, bundleForPrice, findGameCatalogEntry } from "@/constants/gameCatalog";
import { useStoreState } from "@/contexts/StateContext";
import { BUNDLED_CATALOG_VERSION, findMergedGame, formatSyncMessage, gamesMissingFrom, masterListGames, mergeBundledGames } from "@/utils/catalogMerge";
import { fetchGaLotteryGames, toCatalogEntry } from "@/utils/gaLotteryGames";

type UserCatalogContextValue = {
  userGames: Record<string, GameCatalogEntry>;
  isLoading: boolean;
  addUserGame: (entry: GameCatalogEntry) => Promise<void>;
  removeUserGame: (lid: string) => Promise<void>;
  clearUserCatalog: () => Promise<void>;
  findGame: (lid: string) => GameCatalogEntry | undefined;
  syncFromGALottery: () => Promise<string>;
  gameCount: number;
  lastSyncText: string;
};

const UserCatalogContext = createContext<UserCatalogContextValue | undefined>(undefined);

export function UserCatalogProvider({ children }: { children: React.ReactNode }) {
  const { stateCode } = useStoreState();
  const catalogKey = `${stateCode.toLowerCase()}-scratch-user-catalog-v2`;
  const catalogKeyRef = useRef(catalogKey);
  catalogKeyRef.current = catalogKey;

  const [userGames, setUserGames] = useState<Record<string, GameCatalogEntry>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [lastSyncText, setLastSyncText] = useState("Sync: not checked yet");
  const versionKey = `${catalogKey}-bundled-version`;
  const syncKey = `${catalogKey}-last-sync`;

  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    setUserGames({});
    Promise.all([
      AsyncStorage.getItem(catalogKey),
      AsyncStorage.getItem(`${stateCode.toLowerCase()}-scratch-user-catalog-v1`),
      AsyncStorage.getItem(versionKey),
      AsyncStorage.getItem(syncKey),
    ]).then(async ([raw, legacyRaw, versionRaw, syncRaw]) => {
      if (!mounted) return;
      const cleaned: Record<string, GameCatalogEntry> = {};
      for (const source of [legacyRaw, raw]) {
        if (!source) continue;
        try {
          const parsed = JSON.parse(source) as Record<string, GameCatalogEntry>;
          for (const [lid, entry] of Object.entries(parsed)) {
            if (/^\d{4,}$/.test(lid) && entry) cleaned[lid] = entry;
          }
        } catch {}
      }
      const savedVersion = Number(versionRaw ?? "0") || 0;
      const merged = mergeBundledGames(cleaned, gameCatalog, savedVersion);
      const before = masterListGames(cleaned, {});
      const after = masterListGames(merged.games, gameCatalog);
      const added = gamesMissingFrom(before, after);
      setUserGames(merged.games);
      if (merged.changed || savedVersion < BUNDLED_CATALOG_VERSION) {
        await AsyncStorage.setItem(catalogKey, JSON.stringify(merged.games));
        await AsyncStorage.setItem(versionKey, String(BUNDLED_CATALOG_VERSION));
      }
      if (added.length > 0) {
        const message = formatSyncMessage(added, Object.keys(after).length);
        setLastSyncText(message);
        await AsyncStorage.setItem(syncKey, message);
      } else if (syncRaw) {
        setLastSyncText(syncRaw);
      }
      setIsLoading(false);
    });
    return () => { mounted = false; };
  }, [catalogKey, stateCode, versionKey, syncKey]);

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
    return findMergedGame(lid, userGames, gameCatalog);
  }, [userGames]);

  const rememberSync = useCallback(async (text: string) => {
    setLastSyncText(text);
    await AsyncStorage.setItem(syncKey, text);
  }, [syncKey]);

  const syncFromGALottery = useCallback(async (): Promise<string> => {
    let rawGames;
    try {
      rawGames = await fetchGaLotteryGames();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not reach GA Lottery";
      await rememberSync(`Sync failed: ${message}`);
      throw error;
    }
    const before = masterListGames(userGames, gameCatalog);
    const current = { ...userGames };
    let changed = false;
    for (const game of rawGames) {
      const builtIn = findGameCatalogEntry(game.lid);
      const existing = current[game.lid];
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
    const after = masterListGames(changed ? current : userGames, gameCatalog);
    const added = gamesMissingFrom(before, after);
    const message = formatSyncMessage(added, Object.keys(after).filter(lid => /^\d{4,}$/.test(lid)).length);
    await rememberSync(message);
    return message;
  }, [userGames, persist, rememberSync]);

  const clearUserCatalog = useCallback(async () => {
    const merged = mergeBundledGames({}, gameCatalog, 0);
    setUserGames(merged.games);
    await AsyncStorage.setItem(catalogKeyRef.current, JSON.stringify(merged.games));
    await AsyncStorage.setItem(`${catalogKeyRef.current}-bundled-version`, String(BUNDLED_CATALOG_VERSION));
  }, []);

  const syncRef = useRef(syncFromGALottery);
  syncRef.current = syncFromGALottery;
  useEffect(() => {
    if (isLoading) return;
    syncRef.current().catch(() => {});
  }, [isLoading, catalogKey]);

  const gameCount = useMemo(
    () => Object.keys(masterListGames(userGames, gameCatalog)).filter(lid => /^\d{4,}$/.test(lid)).length,
    [userGames],
  );

  const value = useMemo(
    () => ({ userGames, isLoading, addUserGame, removeUserGame, clearUserCatalog, findGame, syncFromGALottery, gameCount, lastSyncText }),
    [userGames, isLoading, addUserGame, removeUserGame, clearUserCatalog, findGame, syncFromGALottery, gameCount, lastSyncText],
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
