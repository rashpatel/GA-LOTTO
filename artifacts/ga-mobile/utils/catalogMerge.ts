import type { GameCatalogEntry } from "@/constants/gameCatalog";

// Raise this number whenever the bundled game list changes.
export const BUNDLED_CATALOG_VERSION = 2;
export const BUILD_LABEL = "1.0.2";

export function mergeBundledGames(
  saved: Record<string, GameCatalogEntry>,
  bundled: Record<string, GameCatalogEntry>,
  savedVersion: number,
): { games: Record<string, GameCatalogEntry>; changed: boolean } {
  const games = { ...saved };
  let changed = false;
  const bundledIsNewer = savedVersion < BUNDLED_CATALOG_VERSION;

  for (const [lid, entry] of Object.entries(bundled)) {
    const existing = games[lid];
    if (!existing) {
      games[lid] = { ...entry };
      changed = true;
      continue;
    }
    if (!bundledIsNewer) continue;
    if (
      existing.lname !== entry.lname
      || existing.lprice !== entry.lprice
      || existing.lbundle !== entry.lbundle
      || existing.ltop !== entry.ltop
    ) {
      games[lid] = { ...entry, addedAt: existing.addedAt ?? entry.addedAt };
      changed = true;
    }
  }

  return { games, changed };
}

export function masterListGames(
  saved: Record<string, GameCatalogEntry>,
  bundled: Record<string, GameCatalogEntry>,
): Record<string, GameCatalogEntry> {
  // Bundled games stay on the Master List even when an older saved list is present.
  // A saved copy cannot hide or replace a bundled game.
  return { ...saved, ...bundled };
}

export function findMergedGame(
  lid: string,
  saved: Record<string, GameCatalogEntry>,
  bundled: Record<string, GameCatalogEntry>,
): GameCatalogEntry | undefined {
  return bundled[lid] ?? saved[lid];
}
