import { Router, type IRouter } from "express";
import healthRouter from "./health";
import chatsRouter from "./chats";
import filesRouter from "./files";
import terminalRouter from "./terminal";
import modelsRouter from "./models";
import streamRouter from "./stream";
import settingsRouter from "./settings";

const router: IRouter = Router();

router.use(healthRouter);
router.use(chatsRouter);
router.use(filesRouter);
router.use(terminalRouter);
router.use(modelsRouter);
router.use(streamRouter);
router.use(settingsRouter);

export default router;
