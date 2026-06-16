import { Router, type IRouter } from "express";
import healthRouter from "./health";
import chatsRouter from "./chats";
import filesRouter from "./files";
import terminalRouter from "./terminal";
import modelsRouter from "./models";
import streamRouter from "./stream";

const router: IRouter = Router();

router.use(healthRouter);
router.use(chatsRouter);
router.use(filesRouter);
router.use(terminalRouter);
router.use(modelsRouter);
router.use(streamRouter);

export default router;
