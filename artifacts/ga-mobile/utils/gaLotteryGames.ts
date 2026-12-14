import { bundleForPrice, type GameCatalogEntry } from "@/constants/gameCatalog";

export type GaLotteryGame = {
  lid: string;
  lname: string;
  lprice: number;
  lbundle: number;
  ltop?: number;
};

const PAGE_URL = "https://www.galottery.com/en-us/games/scratchers/active-games.html";
const BROWSER_HEADERS = {
  Accept: "text/html,application/json",
  "User-Agent": "Mozilla/5.0",
};

type InstantGame = {
  gameId?: string | number;
  gameName?: string;
  ticketPrice?: number;
  numberOfTicketsInPack?: number;
  validationStatus?: string;
  prizeTiers?: { prizeAmount?: number }[];
};

function topPrize(game: InstantGame): number | undefined {
  const amounts = (game.prizeTiers ?? [])
    .map(tier => Number(tier.prizeAmount))
    .filter(amount => Number.isFinite(amount) && amount > 0);
  if (amounts.length === 0) return undefined;
  return Math.max(...amounts);
}

export function gamesFromInstantList(payload: unknown): GaLotteryGame[] {
  const games = payload && typeof payload === "object" && Array.isArray((payload as { games?: unknown }).games)
    ? (payload as { games: InstantGame[] }).games
    : [];
  const mapped: GaLotteryGame[] = [];
  const seen = new Set<string>();
  for (const game of games) {
    if (game.validationStatus !== "ACTIVE") continue;
    const lid = String(game.gameId ?? "").replace(/^0+/, "") || String(game.gameId ?? "");
    const lname = String(game.gameName ?? "").trim();
    const cents = Number(game.ticketPrice);
    const pack = Number(game.numberOfTicketsInPack);
    if (!/^\d{4,}$/.test(lid) || !lname || !Number.isFinite(cents) || cents < 100) continue;
    if (seen.has(lid)) continue;
    seen.add(lid);
    const lprice = Math.round(cents / 100);
    mapped.push({
      lid,
      lname,
      lprice,
      lbundle: Number.isFinite(pack) && pack > 0 ? pack : bundleForPrice(lprice),
      ltop: topPrize(game),
    });
  }
  return mapped;
}

export async function fetchGaLotteryGames(): Promise<GaLotteryGame[]> {
  const page = await fetch(PAGE_URL, { headers: BROWSER_HEADERS });
  if (!page.ok) throw new Error(`GA Lottery page error: ${page.status}`);
  const html = await page.text();
  const key = html.match(/ESA_API_KEY\s*=\s*'([^']+)'/)?.[1];
  const api = html.match(/convenienceCloudApi\s*=\s*'([^']+)'/)?.[1];
  if (!key || !api) throw new Error("GA Lottery game list was not available");

  const res = await fetch(`${api.replace(/\/$/, "")}/api/v1/instant-games/games?size=1000`, {
    headers: {
      Accept: "application/json",
      "User-Agent": "Mozilla/5.0",
      "x-esa-api-key": key,
    },
  });
  if (!res.ok) throw new Error(`GA Lottery fetch error: ${res.status}`);
  const games = gamesFromInstantList(await res.json());
  if (games.length === 0) throw new Error("GA Lottery returned no active games");
  return games;
}

export function toCatalogEntry(game: GaLotteryGame, addedAt?: string): GameCatalogEntry {
  return {
    lid: game.lid,
    lname: game.lname,
    lprice: game.lprice,
    lbundle: game.lbundle,
    ltop: game.ltop,
    addedAt: addedAt ?? new Date().toISOString(),
  };
}
