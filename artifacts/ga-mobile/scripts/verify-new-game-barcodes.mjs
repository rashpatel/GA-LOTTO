import assert from "node:assert/strict";

import gameCatalog, { findGameCatalogEntry } from "../constants/gameCatalog.ts";
import { parseBarcode } from "../utils/barcodeParser.ts";
import { findMergedGame, formatSyncMessage, gamesMissingFrom, masterListGames, mergeBundledGames } from "../utils/catalogMerge.ts";
import { gamesFromInstantList } from "../utils/gaLotteryGames.ts";

// Values decoded from GA_new_games_test.pdf. Layout is the Georgia book barcode:
// 4-digit game, 7-digit pack, 3-digit serial, then 10 digits.
const scans = [
  ["191990000010030000000000", "1919", "9000001", "003"],
  ["191990000010080000000000", "1919", "9000001", "008"],
  ["192990000020030000000000", "1929", "9000002", "003"],
  ["192990000020080000000000", "1929", "9000002", "008"],
  ["192790000030030000000000", "1927", "9000003", "003"],
  ["192790000030080000000000", "1927", "9000003", "008"],
  ["185290000040030000000000", "1852", "9000004", "003"],
  ["185290000040080000000000", "1852", "9000004", "008"],
  ["191490000050030000000000", "1914", "9000005", "003"],
  ["191490000050080000000000", "1914", "9000005", "008"],
  ["191590000060030000000000", "1915", "9000006", "003"],
  ["191590000060080000000000", "1915", "9000006", "008"],
  ["191690000070030000000000", "1916", "9000007", "003"],
  ["191690000070080000000000", "1916", "9000007", "008"],
  ["191790000080030000000000", "1917", "9000008", "003"],
  ["191790000080080000000000", "1917", "9000008", "008"],
  ["191890000090030000000000", "1918", "9000009", "003"],
  ["191890000090080000000000", "1918", "9000009", "008"],
];

const expected = {
  "1919": { lname: "QUICK WINS", lprice: 2, lbundle: 150, ltop: 100 },
  "1929": { lname: "Cheers 2027", lprice: 3, lbundle: 100, ltop: 20027 },
  "1927": { lname: "CASH SCRATCH FEVER", lprice: 5, lbundle: 60, ltop: 400000 },
  "1852": { lname: "$2,000,000 SPECTACULAR", lprice: 20, lbundle: 15, ltop: 2000000 },
  "1914": { lname: "Holiday $100s", lprice: 2, lbundle: 150, ltop: 100 },
  "1915": { lname: "NATIONAL LAMPOON'S CHRISTMAS V", lprice: 3, lbundle: 100, ltop: 150000 },
  "1916": { lname: "Holiday $500s", lprice: 5, lbundle: 60, ltop: 500 },
  "1917": { lname: "50X Merry MONEY", lprice: 10, lbundle: 30, ltop: 750000 },
  "1918": { lname: "100X Merry MONEY", lprice: 20, lbundle: 15, ltop: 2000000 },
};

// Old phones keep a saved list that stopped before these games.
const oldSavedList = {
  "1902": { lid: "1902", lname: "KICK 'n CASH", lprice: 2, lbundle: 200 },
  "1897": { lid: "1897", lname: "BONUS STAR MILLIONS", lprice: 10, lbundle: 50 },
};
assert.equal(findMergedGame("1919", oldSavedList, {}), undefined);

const merged = mergeBundledGames(oldSavedList, gameCatalog, 0);
assert.equal(merged.changed, true);
assert.equal(merged.games["1902"].lname, "KICK 'n CASH");
const savedWithOlderGames = { ...gameCatalog };
for (const gameId of ["1919", "1929", "1927", "1852", "1914", "1915", "1916", "1917", "1918"]) {
  delete savedWithOlderGames[gameId];
}
const mergedOldPhone = mergeBundledGames(savedWithOlderGames, gameCatalog, 0);
const addedOnOldPhone = gamesMissingFrom(savedWithOlderGames, masterListGames(mergedOldPhone.games, gameCatalog));
assert.equal(addedOnOldPhone.length, 9);
const oldPhoneMessage = formatSyncMessage(addedOnOldPhone, Object.keys(masterListGames(mergedOldPhone.games, gameCatalog)).length);
assert.match(oldPhoneMessage, /^9 new games added, \d+ games total\. New games: /);
for (const gameId of ["1919", "1929", "1927", "1852", "1914", "1915", "1916", "1917", "1918"]) {
  assert.match(oldPhoneMessage, new RegExp(gameId));
}
assert.equal(
  formatSyncMessage([], 299),
  "No new games, list is up to date. 299 games total",
);

const masterList = masterListGames(oldSavedList, gameCatalog);
for (const gameId of ["1919", "1929", "1927", "1852", "1914", "1915", "1916", "1917", "1918"]) {
  assert.ok(masterList[gameId], `master list is missing game ${gameId}`);
}

for (const [barcode, gameId, pack, serial] of scans) {
  const parsed = parseBarcode(barcode);
  assert.equal(parsed.gameId, gameId);
  assert.equal(parsed.instId, pack);
  assert.equal(String(parsed.serialNo).padStart(3, "0"), serial);
  const game = masterList[parsed.gameId] ?? findMergedGame(parsed.gameId, merged.games, gameCatalog);
  assert.ok(game, `game ${gameId} missing after merging the old saved list`);
  assert.deepEqual(
    { lname: game.lname, lprice: game.lprice, lbundle: game.lbundle, ltop: game.ltop },
    expected[gameId],
  );
  assert.ok(findGameCatalogEntry(parsed.gameId));
}

const mapped = gamesFromInstantList({
  games: [
    {
      gameId: "1919",
      gameName: "QUICK WINS",
      ticketPrice: 200,
      numberOfTicketsInPack: 150,
      validationStatus: "ACTIVE",
      prizeTiers: [{ prizeAmount: 100 }, { prizeAmount: 3 }],
    },
    {
      gameId: "1902",
      gameName: "KICK 'n CASH",
      ticketPrice: 200,
      numberOfTicketsInPack: 150,
      validationStatus: "DISABLED",
      prizeTiers: [{ prizeAmount: 2000 }],
    },
  ],
});
assert.equal(mapped.length, 1);
assert.deepEqual(mapped[0], { lid: "1919", lname: "QUICK WINS", lprice: 2, lbundle: 150, ltop: 100 });

console.log("New Georgia game barcodes and catalog entries passed.");
