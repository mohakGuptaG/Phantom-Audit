import type {
  AutomationRunOptions,
  AutomationRunResult
} from "../../../automation/dist/index";
import { ScanService } from "./scan.service";

export interface AutomationClient {
  runProductInteraction(options: AutomationRunOptions): Promise<AutomationRunResult>;
}

/**
 * Default AutomationClient backed by the compiled automation/ module.
 */
export class PlaywrightAutomationClient implements AutomationClient {
  async runProductInteraction(
    options: AutomationRunOptions
  ): Promise<AutomationRunResult> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const automation = require("../../../automation/dist/index") as {
      runProductInteraction: (opts: AutomationRunOptions) => Promise<AutomationRunResult>;
    };
    return automation.runProductInteraction(options);
  }
}

/**
 * Coordinates scan lifecycle updates with the isolated Playwright automation client.
 */
export class AutomationService {
  constructor(
    private readonly scanService: ScanService,
    private readonly automationClient: AutomationClient = new PlaywrightAutomationClient()
  ) {}

  async runScan(scanId: string, url: string): Promise<void> {
    try {
      const result = await this.automationClient.runProductInteraction({
        url,
        onStatusChange: async (status) => {
          if (status === "STARTING" || status === "NAVIGATING") {
            await this.scanService.updateScanStatus(scanId, status);
          }
        }
      });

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
