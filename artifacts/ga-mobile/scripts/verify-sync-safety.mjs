import assert from "node:assert/strict";

import gameCatalog from "../constants/gameCatalog.ts";
import { applyOfficialGames, formatSyncMessage, gamesMissingFrom, masterListGames, syncCatalog } from "../utils/catalogMerge.ts";
import {
  MIN_TRUSTED_GAMES,
  acceptGameList,
  fetchGaLotteryGames,
  gamesFromInstantList,
  officialApiOrigin,
  readGameListBody,
} from "../utils/gaLotteryGames.ts";

function activeGame(lid, overrides = {}) {
  return {
    gameId: lid,
    gameName: `GAME ${lid}`,
    ticketPrice: 200,
    numberOfTicketsInPack: 150,
    validationStatus: "ACTIVE",
    prizeTiers: [{ prizeAmount: 100 }],
    ...overrides,
  };
}

function trustedList(count = MIN_TRUSTED_GAMES) {
  return { games: Array.from({ length: count }, (_, index) => activeGame(String(2000 + index))) };
}

function rejects(fn, pattern) {
  assert.throws(fn, error => pattern.test(error instanceof Error ? error.message : String(error)));
}

rejects(() => readGameListBody(""), /empty/);
rejects(() => readGameListBody("   "), /empty/);
rejects(() => readGameListBody("<!DOCTYPE html><html><body>not a list</body></html>"), /not a game list/);
rejects(() => readGameListBody("<html>Georgia Lottery</html>"), /not a game list/);
rejects(() => readGameListBody("this is not json"), /not a game list/);
rejects(() => readGameListBody("{"), /not a game list/);
rejects(() => acceptGameList({}), /not a game list/);
rejects(() => acceptGameList({ games: [] }), /empty/);
rejects(() => acceptGameList(trustedList(3)), /too small/);
rejects(() => acceptGameList({
  games: Array.from({ length: MIN_TRUSTED_GAMES }, (_, index) => activeGame(String(3000 + index), { ticketPrice: 400 })),
}), /empty/);

const mixed = {
  games: [
    ...trustedList(MIN_TRUSTED_GAMES).games,
    activeGame("12", { gameName: "SHORT" }),
    activeGame("1888", { gameName: "" }),
    activeGame("1887", { ticketPrice: 250 }),
    activeGame("1886", { ticketPrice: 400 }),
    activeGame("1885", { numberOfTicketsInPack: 0 }),
    activeGame("1884", { numberOfTicketsInPack: -3 }),
    activeGame("1883", { validationStatus: "DISABLED" }),
  ],
};
const accepted = acceptGameList(mixed);
assert.equal(accepted.length, MIN_TRUSTED_GAMES);
assert.equal(accepted.some(game => ["12", "1888", "1887", "1886", "1885", "1884", "1883"].includes(game.lid)), false);

const skipped = gamesFromInstantList({
  games: [
    activeGame("1919", { gameName: "QUICK WINS", ticketPrice: 200, numberOfTicketsInPack: 150 }),
    activeGame("1918", { ticketPrice: 99 }),
    activeGame("nope"),
  ],
});
assert.deepEqual(skipped.map(game => game.lid), ["1919"]);

rejects(() => officialApiOrigin("https://recovery-manager.replit.app"), /not official/);
rejects(() => officialApiOrigin("http://gas-v2.p1.awc.lotteryservices.net"), /not official/);
rejects(() => officialApiOrigin("https://example.com"), /not official/);
assert.equal(officialApiOrigin("https://gas-v2.p1.awc.lotteryservices.net/"), "https://gas-v2.p1.awc.lotteryservices.net");

const saved = {
  "1902": { lid: "1902", lname: "KICK 'n CASH", lprice: 2, lbundle: 200, addedAt: "2024-01-01T00:00:00.000Z" },
  "1897": { lid: "1897", lname: "BONUS STAR MILLIONS", lprice: 10, lbundle: 50 },
};
const counts = { "1902": { sold: 12, remaining: 138 } };
const countsBefore = JSON.stringify(counts);
const fetched = acceptGameList(trustedList()).map(game => ({
  ...game,
  lname: game.lid === "2000" ? "UPDATED NAME" : game.lname,
}));
const applied = applyOfficialGames(saved, fetched);
assert.equal(applied.games["1902"].lname, "KICK 'n CASH");
assert.equal(applied.games["1897"].lbundle, 50);
assert.equal(applied.games["2000"].lname, "UPDATED NAME");
assert.equal(Object.keys(saved).every(lid => applied.games[lid]), true);
assert.equal(JSON.stringify(counts), countsBefore);

const before = masterListGames(saved, gameCatalog);
const after = masterListGames(applied.games, gameCatalog);
const added = gamesMissingFrom(before, after);
const message = formatSyncMessage(added, Object.keys(after).length);
assert.match(message, /new games added/);
assert.match(message, /games total/);

const unchanged = applyOfficialGames(applied.games, fetched);
assert.equal(unchanged.changed, false);
assert.equal(unchanged.games["1902"].addedAt, "2024-01-01T00:00:00.000Z");

function fakeFetch(pageBody, listBody) {
  return async url => {
    const href = String(url);
    if (href.includes("galottery.com")) {
      return {
        ok: true,
        status: 200,
        url: "https://www.galottery.com/en-us/games/scratchers/active-games.html",
        text: async () => pageBody,
      };
    }
    return {
      ok: true,
      status: 200,
      url: href,
      text: async () => listBody,
    };
  };
}

const page = "ESA_API_KEY = 'public-page-key'; convenienceCloudApi = 'https://gas-v2.p1.awc.lotteryservices.net';";
await assert.rejects(() => fetchGaLotteryGames(fakeFetch(page, "<html>nope</html>")), /not a game list/);
await assert.rejects(() => fetchGaLotteryGames(fakeFetch(page, "")), /empty/);
await assert.rejects(() => fetchGaLotteryGames(fakeFetch(page, "????")), /not a game list/);
await assert.rejects(() => fetchGaLotteryGames(fakeFetch(page, JSON.stringify({ games: [] }))), /empty/);
await assert.rejects(
  () => fetchGaLotteryGames(fakeFetch("ESA_API_KEY = 'public-page-key'; convenienceCloudApi = 'https://recovery-manager.replit.app';", JSON.stringify(trustedList()))),
  /not official/,
);
const live = await fetchGaLotteryGames(fakeFetch(page, JSON.stringify(trustedList())));
assert.equal(live.length, MIN_TRUSTED_GAMES);

const nine = ["1919", "1929", "1927", "1852", "1914", "1915", "1916", "1917", "1918"];
const bundledWithNewGames = { ...gameCatalog };
const oldSaved = { ...gameCatalog, "1880": { lid: "1880", lname: "SAVED ONLY", lprice: 2, lbundle: 150 } };
for (const gameId of nine) delete oldSaved[gameId];
const staleFetch = Object.values(gameCatalog)
  .filter(game => !nine.includes(game.lid))
  .map(game => ({ lid: game.lid, lname: game.lname, lprice: game.lprice, lbundle: game.lbundle, ltop: game.ltop }));
const staleSync = syncCatalog(oldSaved, bundledWithNewGames, staleFetch);
for (const gameId of nine) {
  assert.ok(staleSync.games[gameId], `sync dropped bundled game ${gameId}`);
  assert.ok(masterListGames(staleSync.games, bundledWithNewGames)[gameId], `master list lost game ${gameId}`);
}
assert.equal(staleSync.added.length, 0);
assert.equal(staleSync.message, `No new games, list is up to date. ${staleSync.total} games total`);
assert.equal(staleSync.games["1880"].lname, "SAVED ONLY");

console.log("Game sync safety checks passed.");
