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

export function gamesMissingFrom(
  before: Record<string, GameCatalogEntry>,
  after: Record<string, GameCatalogEntry>,
): GameCatalogEntry[] {
  return Object.values(after)
    .filter(game => /^\d{4,}$/.test(game.lid) && !before[game.lid])
    .sort((a, b) => Number(b.lid) - Number(a.lid));
}

export function formatSyncMessage(
  added: GameCatalogEntry[],
  total: number,
): string {
  if (added.length === 0) return `No new games, list is up to date. ${total} games total`;
  const summary = `${added.length} new game${added.length === 1 ? "" : "s"} added, ${total} games total`;
  if (added.length > 12) return summary;
  const names = added.map(game => `${game.lid} ${game.lname}`).join(", ");
  return `${summary}. New games: ${names}`;
}

export function applyOfficialGames(
  saved: Record<string, GameCatalogEntry>,
  fetched: { lid: string; lname: string; lprice: number; lbundle: number; ltop?: number; addedAt?: string }[],
): { games: Record<string, GameCatalogEntry>; changed: boolean } {
  // Sync may add a game or update its details. It never removes a saved game.
  const games = { ...saved };
  let changed = false;
  for (const game of fetched) {
    const existing = games[game.lid];
    const ltop = game.ltop ?? existing?.ltop;
    if (
      existing
      && existing.lname === game.lname
      && existing.lprice === game.lprice
      && existing.lbundle === game.lbundle
      && existing.ltop === ltop
    ) {
      continue;
    }
    games[game.lid] = {
      lid: game.lid,
      lname: game.lname,
      lprice: game.lprice,
      lbundle: game.lbundle,
      ltop,
      addedAt: existing?.addedAt ?? game.addedAt,
    };
    changed = true;
  }
  return { games, changed };
}

export function syncCatalog(
  saved: Record<string, GameCatalogEntry>,
  bundled: Record<string, GameCatalogEntry>,
  fetched: { lid: string; lname: string; lprice: number; lbundle: number; ltop?: number; addedAt?: string }[],
): { games: Record<string, GameCatalogEntry>; added: GameCatalogEntry[]; total: number; message: string } {
  // Keep every bundled game and every saved game. A fetched list can add or update.
  // It cannot remove a game that the phone already has.
  const before = masterListGames(saved, bundled);
  const merged = { ...saved };
  for (const [lid, entry] of Object.entries(bundled)) {
    if (!merged[lid]) merged[lid] = { ...entry };
  }
  const applied = applyOfficialGames(merged, fetched);
  const games = { ...applied.games };
  for (const [lid, entry] of Object.entries(bundled)) {
    if (!games[lid]) games[lid] = { ...entry };
  }
  for (const [lid, entry] of Object.entries(saved)) {
    if (!games[lid]) games[lid] = { ...entry };
  }
  const after = masterListGames(games, bundled);
  const added = gamesMissingFrom(before, after);
  const total = Object.keys(after).filter(lid => /^\d{4,}$/.test(lid)).length;
  return { games, added, total, message: formatSyncMessage(added, total) };
}

export function findMergedGame(
  lid: string,
  saved: Record<string, GameCatalogEntry>,
  bundled: Record<string, GameCatalogEntry>,
): GameCatalogEntry | undefined {
  return bundled[lid] ?? saved[lid];
}
