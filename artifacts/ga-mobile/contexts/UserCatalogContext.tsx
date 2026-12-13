import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { GameCatalogEntry, bundleForPrice, findGameCatalogEntry } from "@/constants/gameCatalog";
import { useStoreState } from "@/contexts/StateContext";
import { getServerDomain } from "@/utils/managerEmail";

type GALotteryGame = {
  gameNumber: string | number;
  gameName: string;
  pricePoint: number;
  status: string;
};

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
    return findGameCatalogEntry(lid) ?? userGames[lid];
  }, [userGames]);

  const syncFromGALottery = useCallback(async (): Promise<number> => {
    let rawGames: { lid: string; lname: string; lprice: number }[] = [];

    const serverDomain = await getServerDomain();
    if (serverDomain) {
      const proxyRes = await fetch(`https://${serverDomain}/api/ga-lottery-sync`);
      if (proxyRes.ok) {
        const json = await proxyRes.json() as { games: { lid: string; lname: string; lprice: number }[] };
        rawGames = json.games ?? [];
      }
    }

    if (rawGames.length === 0) {
      const res = await fetch(
        "https://www.galottery.com/en-us/scratch-offs.html",
        { headers: { "Accept": "text/html", "User-Agent": "Mozilla/5.0" } }
      );
      if (!res.ok) throw new Error(`GA Lottery fetch error: ${res.status}`);
      const html = await res.text();
      const gamePattern = /"gameNumber"\s*:\s*"?(\d+)"?[^}]*"gameName"\s*:\s*"([^"]+)"[^}]*"pricePoint"\s*:\s*(\d+)/g;
      let match;
      while ((match = gamePattern.exec(html)) !== null) {
        const lid = String(match[1]);
        const lname = match[2];
        const lprice = Math.round(Number(match[3]) / 100);
        if (lprice >= 1) rawGames.push({ lid, lname, lprice });
      }
    }

    const current = { ...userGames };
    let added = 0;
    for (const { lid, lname, lprice } of rawGames) {
      const isNew = !findGameCatalogEntry(lid) && !current[lid];
      if (isNew) added++;
      const existingAddedAt = current[lid]?.addedAt;
      current[lid] = {
        lid,
        lname,
        lprice,
        lbundle: bundleForPrice(lprice),
        addedAt: existingAddedAt ?? new Date().toISOString(),
      };
    }

    if (Object.keys(current).length > Object.keys(userGames).length || added > 0) {
      await persist(current);
    }
    return added;
  }, [userGames, persist]);

  const clearUserCatalog = useCallback(async () => {
    setUserGames({});
    await AsyncStorage.removeItem(catalogKeyRef.current);
  }, []);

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

export function makeGameEntry(lid: string, lname: string, lprice: number): GameCatalogEntry {
  return { lid, lname, lprice, lbundle: bundleForPrice(lprice), addedAt: new Date().toISOString() };
}
