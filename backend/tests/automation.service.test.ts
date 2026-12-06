import { AutomationClient, AutomationService } from "../src/services/automation.service";
import { ScanService } from "../src/services/scan.service";

describe("AutomationService", () => {
  it("maps STARTING and NAVIGATING statuses during a successful run", async () => {
    const updateScanStatus = jest.fn().mockResolvedValue({});
    const failScan = jest.fn().mockResolvedValue({});
    const mockScanService = { updateScanStatus, failScan } as unknown as ScanService;

    const mockClient: AutomationClient = {
      runProductInteraction: jest.fn(async (options) => {
        await options.onStatusChange?.("STARTING");
        await options.onStatusChange?.("NAVIGATING");
        return {
          success: true,
          finalUrl: options.url,
          product: {
            isProductPage: true,
            title: "Test Product",
            priceText: "$10.00",
            addToCartFound: true,
            addToCartSucceeded: true
          },
          logs: []
        };
      })
    };

    const service = new AutomationService(mockScanService, mockClient);
    await service.runScan("507f1f77bcf86cd799439011", "https://example.com/product");

    expect(updateScanStatus).toHaveBeenNthCalledWith(
      1,
      "507f1f77bcf86cd799439011",
      "STARTING"
    );
    expect(updateScanStatus).toHaveBeenNthCalledWith(
      2,
      "507f1f77bcf86cd799439011",
      "NAVIGATING"
    );
    expect(updateScanStatus).toHaveBeenNthCalledWith(
      3,
      "507f1f77bcf86cd799439011",
      "CAPTURING"
    );
    expect(failScan).not.toHaveBeenCalled();
  });

  it("marks scan as FAILED when automation returns success=false", async () => {
    const updateScanStatus = jest.fn().mockResolvedValue({});
    const failScan = jest.fn().mockResolvedValue({});
    const mockScanService = { updateScanStatus, failScan } as unknown as ScanService;

    const mockClient: AutomationClient = {
      runProductInteraction: jest.fn(async (options) => {
        await options.onStatusChange?.("STARTING");
        return {
          success: false,
          finalUrl: options.url,
          product: {
            isProductPage: false,
            addToCartFound: false,
            addToCartSucceeded: false
          },
          logs: [],
          error: {
            code: "ELEMENT_NOT_FOUND" as const,
            message: "Target page was not detected as a product page"
          }
        };
      })
    };

    const service = new AutomationService(mockScanService, mockClient);
    await service.runScan("507f1f77bcf86cd799439011", "https://example.com/about");

    expect(failScan).toHaveBeenCalledWith(
      "507f1f77bcf86cd799439011",
      "Target page was not detected as a product page"
    );
  });

  it("marks scan as FAILED when automation throws an error", async () => {
    const updateScanStatus = jest.fn().mockResolvedValue({});
    const failScan = jest.fn().mockResolvedValue({});
    const mockScanService = { updateScanStatus, failScan } as unknown as ScanService;

    const mockClient: AutomationClient = {
      runProductInteraction: jest.fn().mockRejectedValue(new Error("Browser crashed"))
    };

    const service = new AutomationService(mockScanService, mockClient);
    await service.runScan("507f1f77bcf86cd799439011", "https://example.com/product");

    expect(failScan).toHaveBeenCalledWith(
      "507f1f77bcf86cd799439011",
      "Browser crashed"
    );
  });
});
