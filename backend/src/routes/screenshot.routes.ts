
import { Router } from "express";
import {
  getScreenshot,
  getScreenshotsByScanId
} from "../controllers/screenshot.controller";

const router = Router();

router.get(
  "/:scanId/screenshots",
  getScreenshotsByScanId
);

router.get(
  "/:scanId/screenshots/:screenshotId",
  getScreenshot
);

export default router;
