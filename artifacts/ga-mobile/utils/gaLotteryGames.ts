import { VALID_PRICES, type GameCatalogEntry } from "@/constants/gameCatalog";

export type GaLotteryGame = {
  lid: string;
  lname: string;
  lprice: number;
  lbundle: number;
  ltop?: number;
};

// Only the public Georgia Lottery page. The game list address must come from that page.
export const OFFICIAL_GAME_PAGE = "https://www.galottery.com/en-us/games/scratchers/active-games.html";
export const MIN_TRUSTED_GAMES = 100;

const OFFICIAL_PAGE_HOSTS = new Set(["www.galottery.com", "galottery.com"]);
const KNOWN_PRICES = new Set<number>(VALID_PRICES);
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

export class GameListError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GameListError";
  }
}

function unchanged(reason: string): GameListError {
  return new GameListError(`${reason} Your games were not changed.`);
}

function topPrize(game: InstantGame): number | undefined {
  const amounts = (game.prizeTiers ?? [])
    .map(tier => Number(tier.prizeAmount))
    .filter(amount => Number.isFinite(amount) && amount > 0);
  if (amounts.length === 0) return undefined;
  return Math.max(...amounts);
}

export function assertOfficialPageUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw unchanged("The Georgia Lottery page address was not official.");
  }
  if (parsed.protocol !== "https:" || !OFFICIAL_PAGE_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw unchanged("The Georgia Lottery page address was not official.");
  }
}

export function officialApiOrigin(apiBase: string): string {
  let parsed: URL;
  try {
    parsed = new URL(apiBase);
  } catch {
    throw unchanged("The Georgia Lottery list address was not official.");
  }
  const host = parsed.hostname.toLowerCase();
  const officialHost = host === "lotteryservices.net" || host.endsWith(".lotteryservices.net");
  if (parsed.protocol !== "https:" || !officialHost || host.includes("replit")) {
    throw unchanged("The Georgia Lottery list address was not official.");
  }
  return parsed.origin;
}

export function readGameListBody(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) throw unchanged("The Georgia Lottery list was empty.");
  if (trimmed.startsWith("<") || /<html[\s>]/i.test(trimmed)) {
    throw unchanged("The Georgia Lottery reply was not a game list.");
  }
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    throw unchanged("The Georgia Lottery reply was not a game list.");
  }
}

function validGame(game: InstantGame): GaLotteryGame | null {
  const lid = String(game.gameId ?? "").trim();
  const lname = String(game.gameName ?? "").trim();
  const cents = Number(game.ticketPrice);
  const pack = Number(game.numberOfTicketsInPack);
  if (!/^\d{4,}$/.test(lid)) return null;
  if (!lname || lname.includes("<")) return null;
  if (!Number.isInteger(cents) || cents % 100 !== 0) return null;
  const lprice = cents / 100;
  if (!KNOWN_PRICES.has(lprice)) return null;
  if (!Number.isInteger(pack) || pack <= 0) return null;
  return { lid, lname, lprice, lbundle: pack, ltop: topPrize(game) };
}

export function gamesFromInstantList(payload: unknown): GaLotteryGame[] {
  if (!payload || typeof payload !== "object" || !Array.isArray((payload as { games?: unknown }).games)) {
    throw unchanged("The Georgia Lottery reply was not a game list.");
  }
  const rows = (payload as { games: InstantGame[] }).games;
  const mapped: GaLotteryGame[] = [];
  const seen = new Set<string>();
  for (const game of rows) {
    if (!game || game.validationStatus !== "ACTIVE") continue;
    const valid = validGame(game);
    if (!valid || seen.has(valid.lid)) continue;
    seen.add(valid.lid);
    mapped.push(valid);
  }
  return mapped;
}

export function acceptGameList(payload: unknown): GaLotteryGame[] {
  if (!payload || typeof payload !== "object" || !Array.isArray((payload as { games?: unknown }).games)) {
    throw unchanged("The Georgia Lottery reply was not a game list.");
  }
  const rows = (payload as { games: InstantGame[] }).games;
  const active = rows.filter(game => game && game.validationStatus === "ACTIVE");
  const games = gamesFromInstantList(payload);
  if (games.length === 0) throw unchanged("The Georgia Lottery list was empty.");
  if (games.length < MIN_TRUSTED_GAMES) throw unchanged("The Georgia Lottery list was too small to trust.");
  if (active.length > 0 && games.length * 2 < active.length) {
    throw unchanged("The Georgia Lottery list failed its checks.");
  }
  return games;
}

export async function fetchGaLotteryGames(fetcher: typeof fetch = fetch): Promise<GaLotteryGame[]> {
  assertOfficialPageUrl(OFFICIAL_GAME_PAGE);
  const page = await fetcher(OFFICIAL_GAME_PAGE, { headers: BROWSER_HEADERS });
  if (page.url) assertOfficialPageUrl(page.url);
  if (!page.ok) throw unchanged(`The Georgia Lottery page could not be read (${page.status}).`);
  const html = await page.text();
  const key = html.match(/ESA_API_KEY\s*=\s*'([^']+)'/)?.[1];
  const api = html.match(/convenienceCloudApi\s*=\s*'([^']+)'/)?.[1];
  if (!key || !api) throw unchanged("The Georgia Lottery game list was not available.");

  const origin = officialApiOrigin(api);
  const res = await fetcher(`${origin}/api/v1/instant-games/games?size=1000`, {
    headers: {
      Accept: "application/json",
      "User-Agent": "Mozilla/5.0",
      "x-esa-api-key": key,
    },
  });
  if (res.url) officialApiOrigin(res.url);
  if (!res.ok) throw unchanged(`The Georgia Lottery game list could not be read (${res.status}).`);
  return acceptGameList(readGameListBody(await res.text()));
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
