import { Router, type IRouter } from "express";
import healthRouter from "./health";
import emailRouter from "./email";
import catalogRouter from "./catalog";
import syncRouter from "./sync";
import invoiceRouter from "./invoice";

const router: IRouter = Router();

router.use(healthRouter);
router.use(emailRouter);
router.use(catalogRouter);
router.use(syncRouter);
router.use(invoiceRouter);

export default router;
