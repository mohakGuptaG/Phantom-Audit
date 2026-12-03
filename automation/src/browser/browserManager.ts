import { Browser, BrowserContext, Page, chromium } from "playwright";
import { NavigationLogger } from "../logging/navigationLogger";
import { BrowserLaunchOptions } from "../types";

export interface ManagedBrowserSession {
  browser: Browser;
  context: BrowserContext;
  page: Page;
}

const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Launches a Chromium browser instance, creates an isolated context and page,
 * and configures default timeouts.
 */
export async function launchBrowserSession(
  options: BrowserLaunchOptions = {},
  logger?: NavigationLogger
): Promise<ManagedBrowserSession> {
  const headless = options.headless ?? true;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  logger?.info("browser_launching", undefined, { headless, timeoutMs });

  const browser = await chromium.launch({ headless });
  let context: BrowserContext | undefined;

  try {
    context = await browser.newContext({
      viewport: { width: 1280, height: 800 }
    });

    context.setDefaultTimeout(timeoutMs);
    context.setDefaultNavigationTimeout(timeoutMs);

    const page = await context.newPage();
    logger?.info("browser_launched");

    return { browser, context, page };
  } catch (error) {
    await closeBrowserSession({ browser, context }, logger);
    throw error;
  }
}

/**
 * Safely closes the Playwright page, context, and browser without throwing on cleanup.
 */
export async function closeBrowserSession(
  session: Partial<ManagedBrowserSession> | null | undefined,
  logger?: NavigationLogger
): Promise<void> {
  if (!session) {
    return;
  }

  const closeStep = async (label: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger?.warn("browser_close_warning", undefined, { resource: label, message });
    }
  };

  if (session.page && !session.page.isClosed()) {
    await closeStep("page", () => session.page!.close());
  }
  if (session.context) {
    await closeStep("context", () => session.context!.close());
  }
  if (session.browser && session.browser.isConnected()) {
    await closeStep("browser", () => session.browser!.close());
  }

  logger?.info("browser_closed");
}
