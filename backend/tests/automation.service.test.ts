import { AutomationClient, AutomationService } from "../src/services/automation.service";
import { ScanService } from "../src/services/scan.service";
import { ScreenshotService } from "../src/services/screenshot.service";

describe("AutomationService", () => {
  const scanId = "507f1f77bcf86cd799439011";

  it("runs checkout funnel, persists screenshot metadata, and transitions to CAPTURING", async () => {
    const updateScanStatus = jest.fn().mockResolvedValue({});
    const failScan = jest.fn().mockResolvedValue({});
    const mockScanService = { updateScanStatus, failScan } as unknown as ScanService;

    const createScreenshot = jest.fn().mockResolvedValue({});
    const mockScreenshotService = { createScreenshot } as unknown as ScreenshotService;

    const mockClient: AutomationClient = {
      runCheckoutFunnel: jest.fn(async (options) => {
        await options.onStatusChange?.("STARTING");
        await options.onStatusChange?.("NAVIGATING");
        return {
          success: true,
          finalUrl: `${options.url}/review`,
          reachedStages: ["PRODUCT" as const, "CART" as const, "CHECKOUT" as const, "ORDER_REVIEW" as const],
          screenshots: [
            { stage: "PRODUCT" as const, filePath: "/data/scans/1/product.png", capturedAt: "2026-12-06T00:00:00.000Z" },
            { stage: "CART" as const, filePath: "/data/scans/1/cart.png", capturedAt: "2026-12-06T00:00:01.000Z" },
            { stage: "CHECKOUT" as const, filePath: "/data/scans/1/checkout.png", capturedAt: "2026-12-06T00:00:02.000Z" },
            { stage: "ORDER_REVIEW" as const, filePath: "/data/scans/1/order_review.png", capturedAt: "2026-12-06T00:00:03.000Z" }
          ],
          evidence: [],
          logs: []
        };
      })
    };

    const service = new AutomationService(mockScanService, mockScreenshotService, mockClient);
    await service.runScan(scanId, "https://example.com/product");

    expect(updateScanStatus).toHaveBeenNthCalledWith(1, scanId, "STARTING");
    expect(updateScanStatus).toHaveBeenNthCalledWith(2, scanId, "NAVIGATING");
    expect(updateScanStatus).toHaveBeenNthCalledWith(3, scanId, "CAPTURING");
    expect(createScreenshot).toHaveBeenCalledTimes(4);
    expect(createScreenshot).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ scanId, pageType: "PRODUCT", filePath: "/data/scans/1/product.png" })
    );
    expect(createScreenshot).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({ scanId, pageType: "ORDER_REVIEW", filePath: "/data/scans/1/order_review.png" })
    );
    expect(failScan).not.toHaveBeenCalled();
  });

  it("marks scan as FAILED when funnel returns success=false", async () => {
    const updateScanStatus = jest.fn().mockResolvedValue({});
    const failScan = jest.fn().mockResolvedValue({});
    const mockScanService = { updateScanStatus, failScan } as unknown as ScanService;
    const mockScreenshotService = {
      createScreenshot: jest.fn().mockResolvedValue({})
    } as unknown as ScreenshotService;

    const mockClient: AutomationClient = {
      runCheckoutFunnel: jest.fn(async (options) => {
        await options.onStatusChange?.("STARTING");
        return {
          success: false,
          finalUrl: options.url,
          reachedStages: [],
          screenshots: [],
          evidence: [],
          logs: [],
          error: {
            code: "ELEMENT_NOT_FOUND" as const,
            message: "Checkout funnel stopped before ORDER_REVIEW"
          }
        };
      })
    };

    const service = new AutomationService(mockScanService, mockScreenshotService, mockClient);
    await service.runScan(scanId, "https://example.com/about");

    expect(failScan).toHaveBeenCalledWith(
      scanId,
      "Checkout funnel stopped before ORDER_REVIEW"
    );
  });

  it("marks scan as FAILED when funnel throws an error", async () => {
    const updateScanStatus = jest.fn().mockResolvedValue({});
    const failScan = jest.fn().mockResolvedValue({});
    const mockScanService = { updateScanStatus, failScan } as unknown as ScanService;
    const mockScreenshotService = {
      createScreenshot: jest.fn().mockResolvedValue({})
    } as unknown as ScreenshotService;

    const mockClient: AutomationClient = {
      runCheckoutFunnel: jest.fn().mockRejectedValue(new Error("Browser crashed"))
    };

    const service = new AutomationService(mockScanService, mockScreenshotService, mockClient);
    await service.runScan(scanId, "https://example.com/product");

    expect(failScan).toHaveBeenCalledWith(scanId, "Browser crashed");
  });
});
