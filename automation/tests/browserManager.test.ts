import { chromium } from "playwright";
import { closeBrowserSession, launchBrowserSession } from "../src/browser/browserManager";
import { NavigationLogger } from "../src/logging/navigationLogger";

jest.mock("playwright", () => ({
  chromium: {
    launch: jest.fn()
  }
}));

describe("browserManager", () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  it("continues closing context and browser when page.close fails", async () => {
    const logger = new NavigationLogger();
    const pageClose = jest.fn().mockRejectedValue(new Error("page close failed"));
    const contextClose = jest.fn().mockResolvedValue(undefined);
    const browserClose = jest.fn().mockResolvedValue(undefined);

    await closeBrowserSession(
      {
        page: { isClosed: () => false, close: pageClose } as never,
        context: { close: contextClose } as never,
        browser: { isConnected: () => true, close: browserClose } as never
      },
      logger
    );

    expect(pageClose).toHaveBeenCalledTimes(1);
    expect(contextClose).toHaveBeenCalledTimes(1);
    expect(browserClose).toHaveBeenCalledTimes(1);
    expect(logger.getEntries().some((e) => e.event === "browser_close_warning")).toBe(true);
    expect(logger.getEntries().some((e) => e.event === "browser_closed")).toBe(true);
  });

  it("cleans up browser and context when newPage fails during launch", async () => {
    const logger = new NavigationLogger();
    const contextClose = jest.fn().mockResolvedValue(undefined);
    const browserClose = jest.fn().mockResolvedValue(undefined);

    const mockContext = {
      setDefaultTimeout: jest.fn(),
      setDefaultNavigationTimeout: jest.fn(),
      newPage: jest.fn().mockRejectedValue(new Error("newPage failed")),
      close: contextClose
    };

    const mockBrowser = {
      newContext: jest.fn().mockResolvedValue(mockContext),
      isConnected: () => true,
      close: browserClose
    };

    (chromium.launch as jest.Mock).mockResolvedValue(mockBrowser);

    await expect(launchBrowserSession({ headless: true }, logger)).rejects.toThrow("newPage failed");
    expect(contextClose).toHaveBeenCalledTimes(1);
    expect(browserClose).toHaveBeenCalledTimes(1);
  });
});
