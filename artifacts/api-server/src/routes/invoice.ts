import { Router } from "express";

const router: Router = Router();

router.post("/invoice/scan", async (req, res) => {
  const { image, deviceName, deviceModel, osVersion } = req.body as { image: string; deviceName?: string; deviceModel?: string; osVersion?: string };
  if (!image) { res.status(400).json({ error: "No image provided" }); return; }
  req.log.info({ deviceName, deviceModel, osVersion }, "invoice scan request");

  const baseUrl = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  const apiKey  = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  if (!baseUrl || !apiKey) { res.status(500).json({ error: "AI not configured" }); return; }

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({
        model: "gpt-5.4",
        messages: [{
          role: "user",
          content: [
            {
              type: "text",
              text: `This is a NJ Lottery Ticket Delivery Form. Extract the following and return as a single JSON object:

1. "invoiceNumber": the value next to "INVOICE NUMBER" (e.g. "04-05682272-01"). If not visible use "".
2. "orderedDate": the date next to "ORDERED:" in YYYY-MM-DD format (e.g. "2026-04-29"). If not visible use "".
3. "totalPacks": the integer next to "Total Packs Shipped" in the ORDER DETAIL table (e.g. 13). If not visible use 0.
4. "totalAmount": the numeric value next to "Total Amount of Order" in the ORDER DETAIL table (e.g. 3900.00). If not visible use 0.
5. "games": every unique game row in the ORDER DETAIL table. For each row extract: "gameId" (5-digit game number, left-pad with zeros), "name" (game name/description text), "price" (price per ticket as a decimal number, e.g. 5.00), "bundle" (tickets per book as an integer, e.g. 300). Use "" and 0 for any value not visible.
6. "items": every entry in the "INVENTORY SHIPPED" section. They are in a grid of 3 columns across multiple rows. Each entry is GGGGG-BBBBBB (5-digit game number, dash, 6-digit book number). There will be multiple game numbers mixed together — extract ALL without skipping any row or column. Count carefully — the total should match "Total Packs Shipped".

Return ONLY this JSON object, nothing else — no explanation, no markdown:
{"invoiceNumber":"04-05682272-01","orderedDate":"2026-04-29","totalPacks":13,"totalAmount":3900.00,"games":[{"gameId":"01967","name":"WILD 7S","price":5.00,"bundle":300},{"gameId":"01971","name":"LUCKY LINES","price":10.00,"bundle":300}],"items":[{"gameId":"01967","instId":"027429"},{"gameId":"01971","instId":"049440"}]}`,
            },
            {
              type: "image_url",
              image_url: { url: `data:image/jpeg;base64,${image}`, detail: "auto" },
            },
          ],
        }],
        max_completion_tokens: 4000,
      }),
    });

    const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content ?? "{}";
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    let invoiceNumber = "";
    let orderedDate = "";
    let totalPacks = 0;
    let totalAmount = 0;
    let games: Array<{ gameId: string; name: string; price: number; bundle: number }> = [];
    let items: Array<{ gameId: string; instId: string }> = [];
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]) as { invoiceNumber?: string; orderedDate?: string; totalPacks?: number; totalAmount?: number; games?: Array<{ gameId: string; name: string; price: number; bundle: number }>; items?: Array<{ gameId: string; instId: string }> };
        invoiceNumber = parsed.invoiceNumber ?? "";
        orderedDate = parsed.orderedDate ?? "";
        totalPacks = typeof parsed.totalPacks === "number" ? parsed.totalPacks : 0;
        totalAmount = typeof parsed.totalAmount === "number" ? parsed.totalAmount : 0;
        games = parsed.games ?? [];
        items = parsed.items ?? [];
      } catch { items = []; }
    }
    res.json({ invoiceNumber, orderedDate, totalPacks, totalAmount, games, items });
  } catch (err) {
    req.log.error(err, "invoice scan error");
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to process image" });
  }
});

router.post("/report/scan", async (req, res) => {
  const { image } = req.body as { image: string };
  if (!image) { res.status(400).json({ error: "No image provided" }); return; }

  const baseUrl = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  const apiKey  = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  if (!baseUrl || !apiKey) { res.status(500).json({ error: "AI not configured" }); return; }

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: "gpt-5.4",
        messages: [{
          role: "user",
          content: [
            {
              type: "text",
              text: `This is a NJ Lottery terminal "TODAY REPORT" receipt. It has two sections: ONLINE ACTIVITY SUMMARY and INSTANT ACTIVITY SUMMARY.

IMPORTANT: Values often appear near the right edge of the paper and may look partially clipped in the photo. Do NOT skip any field because it is near the paper edge — read what is visible and extract the number even if the text appears slightly cut off on the right side.

FIRST — validate the image:
- Set "valid" to true ONLY if the image clearly shows BOTH: (1) a "TOTAL SALES" line in the ONLINE ACTIVITY SUMMARY section, AND (2) the text "END OF REPORT" near the bottom.
- If either marker is missing or the image is blurry/partial, set "valid" to false and set all other fields to 0.

If valid is true, extract exactly these 7 values. Fields 1-5 must be positive integers (round to nearest dollar, no decimals, no $ sign). Fields 6-7 are decimals.

ONLINE ACTIVITY SUMMARY section:
1. "onlineSales": The "TOTAL SALES" line (e.g. "38 TOTAL SALES  170.00" → 170). Do NOT use "ONLINE TOTAL".
2. "onlineCancels": The "CANCELS" line dollar amount (e.g. "0 CANCELS  0.00" → 0).
3. "onlineCashes": The "CASHES" line dollar amount in the ONLINE section ONLY, positive integer (e.g. "2 CASHES  -55.00" → 55). Do NOT use ONLINE TOTAL or INSTANT CASHES.
4. "onlinePromos": The "PROMOS" line dollar amount (e.g. "0 PROMOS  0.00" → 0).

INSTANT ACTIVITY SUMMARY section:
5. "instantPayout": The "CASHES" line dollar amount in the INSTANT section ONLY, positive integer (e.g. "16 CASHES  -356.00" → 356). Do NOT use "INSTANT TOTAL".

Bottom of receipt:
6. "total1099Compensation": The "TOTAL 1099 COMPENSATION" line as a positive number (e.g. "-13.63" → 13.63). If not visible use 0.
7. "totalDue": The "TOTAL DUE" line with its sign (e.g. "-254.63" → -254.63). Negative means retailer owes lottery. If not visible use 0.

Return ONLY this JSON object, nothing else:
{"valid":true,"onlineSales":170,"onlineCancels":0,"onlineCashes":55,"onlinePromos":0,"instantPayout":356,"total1099Compensation":13.63,"totalDue":-254.63}`,
            },
            {
              type: "image_url",
              image_url: { url: `data:image/jpeg;base64,${image}`, detail: "low" },
            },
          ],
        }],
        max_completion_tokens: 200,
      }),
      signal: AbortSignal.timeout(45000),
    });

    const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content ?? "{}";
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) { res.status(422).json({ error: "Could not read receipt — make sure TOTAL SALES and END OF REPORT are both visible." }); return; }
    let parsed: { valid?: boolean; onlineSales?: number; onlineCancels?: number; onlineCashes?: number; onlinePromos?: number; instantPayout?: number; total1099Compensation?: number; totalDue?: number } = {};
    try { parsed = JSON.parse(jsonMatch[0]); } catch { /* fall through */ }
    if (!parsed.valid) {
      res.status(422).json({ error: "Receipt not fully visible — align TOTAL SALES at the top and END OF REPORT at the bottom of the box, then retake." });
      return;
    }
    const result = {
      onlineSales: Math.abs(Number(parsed.onlineSales) || 0),
      onlineCancels: Math.abs(Number(parsed.onlineCancels) || 0),
      onlineCashes: Math.abs(Number(parsed.onlineCashes) || 0),
      onlinePromos: Math.abs(Number(parsed.onlinePromos) || 0),
      instantPayout: Math.abs(Number(parsed.instantPayout) || 0),
      total1099Compensation: Math.abs(Number(parsed.total1099Compensation) || 0),
      totalDue: Number(parsed.totalDue) || 0,
    };
    res.json(result);
  } catch (err) {
    req.log.error(err, "report scan error");
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to process image" });
  }
});

router.post("/report/scan/ga", async (req, res) => {
  const { image } = req.body as { image: string };
  if (!image) { res.status(400).json({ error: "No image provided" }); return; }

  const baseUrl = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  const apiKey  = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  if (!baseUrl || !apiKey) { res.status(500).json({ error: "AI not configured" }); return; }

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: "gpt-5.4",
        messages: [{
          role: "user",
          content: [
            {
              type: "text",
              text: `This is a Georgia Lottery terminal "SALES REPORT FOR TODAY" receipt. It has three main sections: ONLINE SUMMARY, INSTANT SUMMARY, and CASHLESS SUMMARY, followed by ADJUSTMENTS and TOTAL NET DUE.

Extract EVERY value below and return as a single JSON object. All values are dollar amounts as positive numbers (no $ sign, strip any trailing minus sign — the app knows which are deductions).

ONLINE SUMMARY:
1. "onlineSales": the NET SALES line (e.g. 268.50)
2. "onlineCashes": CASHES line in Online Summary (absolute value, e.g. 80.00)
3. "onlinePromoCashPrizes": PROMO CASH PRIZES line (e.g. 0.00)
4. "onlineCommission": SALES COMMISSION line in Online Summary (absolute value, e.g. 16.11)

INSTANT SUMMARY:
5. "instantSettlements": SETTLEMENTS line (e.g. 6000.00)
6. "instantCashes": CASHES line in Instant Summary (absolute value, e.g. 179.00)
7. "instantPromoCredit": PROMO CREDIT line (e.g. 0.00)
8. "instantReturns": RETURNS line (e.g. 0.00)
9. "instantCommission": SALES COMMISSION line in Instant Summary (absolute value, e.g. 360.00)

CASHLESS SUMMARY:
10. "onlCashlessSalesDebit": ONL CASHLESS SALES DEBIT line (e.g. 0.00)
11. "onlCashlessSalesComm": ONL CASHLESS SALES COMM line (e.g. 0.00)
12. "onlCashlessSalesCredit": ONL CASHLESS SALES CREDIT line (e.g. 0.00)
13. "insCashlessSalesCredit": INS CASHLESS SALES CREDIT line (e.g. 0.00)

BOTTOM:
14. "adjustments": ADJUSTMENTS line (e.g. 0.00)

Return ONLY this JSON object, nothing else:
{"onlineSales":268.50,"onlineCashes":80.00,"onlinePromoCashPrizes":0.00,"onlineCommission":16.11,"instantSettlements":6000.00,"instantCashes":179.00,"instantPromoCredit":0.00,"instantReturns":0.00,"instantCommission":360.00,"onlCashlessSalesDebit":0.00,"onlCashlessSalesComm":0.00,"onlCashlessSalesCredit":0.00,"insCashlessSalesCredit":0.00,"adjustments":0.00}`,
            },
            {
              type: "image_url",
              image_url: { url: `data:image/jpeg;base64,${image}`, detail: "high" },
            },
          ],
        }],
        max_completion_tokens: 400,
      }),
      signal: AbortSignal.timeout(45000),
    });

    const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content ?? "{}";
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    type GAResult = {
      onlineSales: number; onlineCashes: number; onlinePromoCashPrizes: number; onlineCommission: number;
      instantSettlements: number; instantCashes: number; instantPromoCredit: number; instantReturns: number; instantCommission: number;
      onlCashlessSalesDebit: number; onlCashlessSalesComm: number; onlCashlessSalesCredit: number; insCashlessSalesCredit: number;
      adjustments: number;
    };
    let result: GAResult = {
      onlineSales: 0, onlineCashes: 0, onlinePromoCashPrizes: 0, onlineCommission: 0,
      instantSettlements: 0, instantCashes: 0, instantPromoCredit: 0, instantReturns: 0, instantCommission: 0,
      onlCashlessSalesDebit: 0, onlCashlessSalesComm: 0, onlCashlessSalesCredit: 0, insCashlessSalesCredit: 0,
      adjustments: 0,
    };
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]) as Partial<GAResult>;
        const ab = (k: keyof GAResult) => {
          const raw = String(parsed[k] ?? "").replace(/,/g, "").replace(/[^0-9.-]/g, "");
          const value = Number.parseFloat(raw);
          return Number.isFinite(value) ? Math.abs(value) : 0;
        };
        result = {
          onlineSales: ab("onlineSales"),
          onlineCashes: ab("onlineCashes"),
          onlinePromoCashPrizes: ab("onlinePromoCashPrizes"),
          onlineCommission: ab("onlineCommission"),
          instantSettlements: ab("instantSettlements"),
          instantCashes: ab("instantCashes"),
          instantPromoCredit: ab("instantPromoCredit"),
          instantReturns: ab("instantReturns"),
          instantCommission: ab("instantCommission"),
          onlCashlessSalesDebit: ab("onlCashlessSalesDebit"),
          onlCashlessSalesComm: ab("onlCashlessSalesComm"),
          onlCashlessSalesCredit: ab("onlCashlessSalesCredit"),
          insCashlessSalesCredit: ab("insCashlessSalesCredit"),
          adjustments: ab("adjustments"),
        };
      } catch { /* use zeros */ }
    }
    res.json(result);
  } catch (err) {
    req.log.error(err, "GA report scan error");
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to process image" });
  }
});

export default router;
