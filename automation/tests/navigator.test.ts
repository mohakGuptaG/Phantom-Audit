import { Locator, Page } from "playwright";
import {
  clickElement,
  navigateToUrl,
  validateNavigationUrl,
  waitForPageReady,
  waitForTransition
} from "../src/browser/navigator";
import { NavigationLogger } from "../src/logging/navigationLogger";

describe("navigator", () => {
  describe("validateNavigationUrl", () => {
    it("accepts valid http and https URLs", () => {
      expect(validateNavigationUrl("https://example.com/product")).toBe(
        "https://example.com/product"
      );
      expect(validateNavigationUrl("http://localhost:3000/item")).toBe(
        "http://localhost:3000/item"
      );
    });

    it("rejects malformed URLs and unsupported protocols", () => {
      expect(() => validateNavigationUrl("")).toThrow();
      expect(() => validateNavigationUrl("not-a-url")).toThrow();
      expect(() => validateNavigationUrl("ftp://example.com/file")).toThrow();
      expect(() => validateNavigationUrl("javascript:alert(1)")).toThrow();
    });
  });

  describe("navigateToUrl", () => {
    it("navigates with default domcontentloaded and logs start/success", async () => {
      const logger = new NavigationLogger();
      const mockPage = {
        goto: jest.fn().mockResolvedValue({ ok: () => true, status: () => 200 }),
        url: () => "https://example.com/final"
      } as unknown as Page;

      const result = await navigateToUrl(
        mockPage,
        "https://example.com/start",
        {},
        logger
      );

      expect(mockPage.goto).toHaveBeenCalledWith("https://example.com/start", {
        waitUntil: "domcontentloaded",
        timeout: 30_000
      });
      expect(result).toEqual({
        requestedUrl: "https://example.com/start",
        finalUrl: "https://example.com/final",
        status: 200
      });
      expect(logger.getEntries().map((e) => e.event)).toEqual([
        "navigation_start",
        "navigation_success"
      ]);
    });

    it("logs navigation_failed and rethrows on timeout or error", async () => {
      const logger = new NavigationLogger();
      const mockPage = {
        goto: jest.fn().mockRejectedValue(new Error("Navigation timeout exceeded")),
        url: () => "about:blank"
      } as unknown as Page;

      await expect(
        navigateToUrl(mockPage, "https://example.com/slow", { timeoutMs: 1000 }, logger)
      ).rejects.toThrow("Navigation timeout exceeded");

      expect(logger.getEntries().map((e) => e.event)).toEqual([
        "navigation_start",
        "navigation_failed"
      ]);
    });
  });

  describe("waitForPageReady & waitForTransition", () => {
    it("waits for page load state and logs page_ready", async () => {
      const logger = new NavigationLogger();
      const mockPage = {
        waitForLoadState: jest.fn().mockResolvedValue(undefined),
        url: () => "https://example.com"
      } as unknown as Page;

      await waitForPageReady(mockPage, { waitUntil: "load", timeoutMs: 5000 }, logger);
      expect(mockPage.waitForLoadState).toHaveBeenCalledWith("load", { timeout: 5000 });
      expect(logger.getEntries().some((e) => e.event === "page_ready")).toBe(true);
    });

    it("waits for locator_state and url_change transitions", async () => {
      const logger = new NavigationLogger();
      const mockLocator = {
        waitFor: jest.fn().mockResolvedValue(undefined)
      } as unknown as Locator;
      const mockPage = {
        waitForFunction: jest.fn().mockResolvedValue(undefined),
        url: () => "https://example.com/cart"
      } as unknown as Page;

      await waitForTransition(
        mockPage,
        { type: "locator_state", locator: mockLocator, state: "visible", timeoutMs: 2000 },
        logger
      );
      expect(mockLocator.waitFor).toHaveBeenCalledWith({ state: "visible", timeout: 2000 });

      await waitForTransition(
        mockPage,
        { type: "url_change", previousUrl: "https://example.com/product", timeoutMs: 2000 },
        logger
      );
      expect(mockPage.waitForFunction).toHaveBeenCalledTimes(1);
    });

    it("arms waitForNavigation before trigger and does not use waitForLoadState", async () => {
      const logger = new NavigationLogger();
      const callOrder: string[] = [];
      const mockPage = {
        waitForNavigation: jest.fn().mockImplementation(async () => {
          callOrder.push("waitForNavigation");
          return null;
        }),
        waitForLoadState: jest.fn(),
        url: () => "https://example.com/next"
      } as unknown as Page;

      await waitForTransition(
        mockPage,
        {
          type: "navigation",
          timeoutMs: 2000,
          trigger: async () => {
            callOrder.push("trigger");
          }
        },
        logger
      );

      expect(callOrder).toEqual(["waitForNavigation", "trigger"]);
      expect(mockPage.waitForLoadState).not.toHaveBeenCalled();
      expect(logger.getEntries().some((e) => e.event === "transition_navigation")).toBe(true);
    });
  });

  describe("clickElement", () => {
    it("throws and logs when target element is disabled", async () => {
      const logger = new NavigationLogger();
      const mockPage = { url: () => "https://example.com" } as unknown as Page;
      const mockLocator = {
        waitFor: jest.fn().mockResolvedValue(undefined),
        isEnabled: jest.fn().mockResolvedValue(false)
      } as unknown as Locator;

      await expect(clickElement(mockPage, mockLocator, {}, logger)).rejects.toThrow(
        "Target element is disabled"
      );
      expect(logger.getEntries().some((e) => e.event === "click_element_disabled")).toBe(true);
    });
  });
});
