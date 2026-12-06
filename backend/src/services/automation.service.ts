import * as path from "path";
import type {
  CheckoutFunnelOptions,
  CheckoutFunnelResult
} from "../../../automation/dist/index";
import { ScreenshotRepository } from "../repositories/screenshot.repository";
import { ScanService } from "./scan.service";
import { ScreenshotService } from "./screenshot.service";

export interface AutomationClient {
  runCheckoutFunnel(options: CheckoutFunnelOptions): Promise<CheckoutFunnelResult>;
}

/**
 * Default AutomationClient backed by the compiled automation/ module.
 */
export class PlaywrightAutomationClient implements AutomationClient {
  async runCheckoutFunnel(
    options: CheckoutFunnelOptions
  ): Promise<CheckoutFunnelResult> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const automation = require("../../../automation/dist/index") as {
      runCheckoutFunnel: (opts: CheckoutFunnelOptions) => Promise<CheckoutFunnelResult>;
    };
    return automation.runCheckoutFunnel(options);
  }
}

/**
 * Coordinates scan lifecycle updates and screenshot metadata persistence
 * with the isolated Playwright automation client.
 */
export class AutomationService {
  constructor(
    private readonly scanService: ScanService,
    private readonly screenshotService: ScreenshotService = new ScreenshotService(
      new ScreenshotRepository()
    ),
    private readonly automationClient: AutomationClient = new PlaywrightAutomationClient()
  ) {}

  async runScan(scanId: string, url: string): Promise<void> {
    try {
      const outputDir = path.resolve(process.cwd(), "..", "data", "scans", scanId);

      const result = await this.automationClient.runCheckoutFunnel({
        url,
        scanId,
        outputDir,
        onStatusChange: async (status) => {
          if (status === "STARTING" || status === "NAVIGATING") {
            await this.scanService.updateScanStatus(scanId, status);
          }
        }
      });

      for (const shot of result.screenshots) {
        await this.screenshotService.createScreenshot({
          scanId,
          pageType: shot.stage,
          filePath: shot.filePath,
          capturedAt: new Date(shot.capturedAt)
        });
      }

      if (!result.success) {
        const message =
          result.error?.message || "Browser automation failed to complete";
        await this.safeFailScan(scanId, message);
        return;
      }

      await this.scanService.updateScanStatus(scanId, "CAPTURING");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unexpected automation error";
      await this.safeFailScan(scanId, message);
    }
  }

  private async safeFailScan(scanId: string, errorMessage: string): Promise<void> {
    try {
      await this.scanService.failScan(scanId, errorMessage);
    } catch {
      // Scan may already be in a terminal state (FAILED/CANCELLED/COMPLETED).
    }
  }
}
