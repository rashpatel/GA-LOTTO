import { Router, type IRouter } from "express";

const router: IRouter = Router();

let njCatalog: Record<string, unknown> = {};
let njCatalogUpdatedAt: string | null = null;

router.put("/catalog/nj-sync", (req, res) => {
  const body = req.body as Record<string, unknown>;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    res.status(400).json({ error: "Invalid body" });
    return;
  }
  njCatalog = body;
  njCatalogUpdatedAt = new Date().toISOString();
  res.json({ ok: true, count: Object.keys(njCatalog).length, updatedAt: njCatalogUpdatedAt });
});

router.get("/catalog/nj-sync", (_req, res) => {
  if (!njCatalogUpdatedAt) {
    res.status(404).json({ error: "No catalog pushed from NJ yet" });
    return;
  }
  res.json({ catalog: njCatalog, updatedAt: njCatalogUpdatedAt, count: Object.keys(njCatalog).length });
});

export default router;
