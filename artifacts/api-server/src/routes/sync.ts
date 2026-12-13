import { Router, type IRouter } from "express";

const router: IRouter = Router();

router.get("/wi-lottery-sync", async (req, res) => {
  try {
    const response = await fetch("https://www.wilottery.com/games/instant-games/scratch-games", {
      headers: {
        "Accept": "text/html,application/xhtml+xml",
        "User-Agent": "Mozilla/5.0 (compatible; LotterySync/1.0)",
      },
    });
    if (!response.ok) {
      res.status(502).json({ error: `WI Lottery fetch failed: ${response.status}` });
      return;
    }
    const html = await response.text();

    // Each game card looks like:
    // <div class="instant-listing-item ..." data-type="scratch" data-endi="9999999999999" data-price="20.00">
    //   <a href="/games/instant-games/crossword-time-2755">
    // data-endi="9999999999999" = no end (active); past unix timestamp = expired
    const nowSec = Math.floor(Date.now() / 1000);
    const cardPattern = /data-type="scratch"[^>]*data-endi="(\d*)"[^>]*data-price="([\d.]+)"[^>]*>[\s\S]{0,300}?href="\/games\/instant-games\/([\w-]+)"/g;
    const games: { lid: string; lname: string; lprice: number }[] = [];
    const seen = new Set<string>();
    let match;

    while ((match = cardPattern.exec(html)) !== null) {
      const endi = match[1];
      const endiNum = endi === "" ? Infinity : parseInt(endi, 10);
      // Skip expired games (endi is in the past, not the sentinel 9999999999999)
      if (endiNum !== 9999999999999 && endiNum < nowSec) continue;
      const lprice = Math.round(parseFloat(match[2]));
      const slug = match[3];
      // Game number is the last numeric segment of the slug
      const numMatch = slug.match(/-(\d{4,})$/);
      if (!numMatch) continue;
      const lid = numMatch[1];
      if (seen.has(lid)) continue;
      seen.add(lid);

      // Game name: everything before the last -NNNN, replace hyphens with spaces, title-case
      const namePart = slug.replace(/-\d{4,}$/, "").replace(/-/g, " ");
      const lname = namePart.replace(/\b\w/g, (c) => c.toUpperCase());

      if (lprice >= 1) games.push({ lid, lname, lprice });
    }

    res.json({ games, count: games.length });
  } catch (err) {
    req.log.error({ err }, "wi-lottery-sync error");
    res.status(500).json({ error: "Failed to fetch WI Lottery data" });
  }
});

export default router;
