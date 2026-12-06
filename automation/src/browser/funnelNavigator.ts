import * as path from "path";
import { Page } from "playwright";
import { classifyPage } from "../detection/pageClassifier";
import { performAddToCart } from "../detection/productDetector";
import {
  captureStageScreenshot,
  collectPageEvidence
} from "../evidence/evidenceCollector";
import { NavigationLogger } from "../logging/navigationLogger";
import {
  AutomationErrorInfo,
  AutomationStatus,
  CheckoutFunnelOptions,
  CheckoutFunnelResult,
  FunnelStage,
  PageEvidence,
  ScreenshotCapture
} from "../types";
import {
  ManagedBrowserSession,
  closeBrowserSession,
  launchBrowserSession
} from "./browserManager";
import {
  clickElement,
  findFirstVisibleLocator,
  navigateToUrl,
  typeIntoElement,
  validateNavigationUrl,
  waitForPageReady
} from "./navigator";

const SAFE_TEST_SHIPPING_DATA: Array<{ pattern: RegExp; value: string }> = [
  { pattern: /email/i, value: "audit-test@example.com" },
  { pattern: /name|full.?name|first.?name/i, value: "Phantom Audit" },
  { pattern: /address|street/i, value: "123 Demo Street" },
  { pattern: /city/i, value: "Demo City" },
  { pattern: /zip|postal/i, value: "10001" },
  { pattern: /phone/i, value: "5550100100" }
];

async function fillSafeShippingFields(
  page: Page,
  timeoutMs: number,
  logger: NavigationLogger
): Promise<void> {
  const inputs = page.locator(
    'input:not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]):not([type="hidden"])'
  );
  const count = Math.min(await inputs.count(), 15);

  for (let i = 0; i < count; i++) {
    const input = inputs.nth(i);
    if (!(await input.isVisible().catch(() => false))) continue;
    if (!(await input.isEnabled().catch(() => false))) continue;

    const descriptor = [
      (await input.getAttribute("name").catch(() => "")) || "",
      (await input.getAttribute("id").catch(() => "")) || "",
      (await input.getAttribute("placeholder").catch(() => "")) || "",
      (await input.getAttribute("type").catch(() => "")) || ""
    ].join(" ");

    // Never fill payment/card/cvv/password fields
    if (/card|cvv|cvc|expiry|exp|password|ssn|pin/i.test(descriptor)) {
      continue;
    }

    const match = SAFE_TEST_SHIPPING_DATA.find((entry) => entry.pattern.test(descriptor));
    if (match) {
      await typeIntoElement(
        page,
        input,
        match.value,
        { timeoutMs, humanLike: { minIntervalMs: 10, maxIntervalMs: 25, clearFirst: true } },
        logger
      );
    }
  }
}

/**
 * Runs the Phase 3 checkout funnel & evidence capture workflow:
 * PRODUCT -> CART -> CHECKOUT -> ORDER_REVIEW (stopping before any payment).
 */
export async function runCheckoutFunnel(
  options: CheckoutFunnelOptions
): Promise<CheckoutFunnelResult> {
  const logger = new NavigationLogger(options.onLog);
  const timeoutMs = options.timeoutMs ?? 30_000;
  const outputDir =
    options.outputDir ??
    path.resolve(process.cwd(), "..", "data", "scans", options.scanId ?? `scan-${Date.now()}`);

  const reachedStages: FunnelStage[] = [];
  const screenshots: ScreenshotCapture[] = [];
  const evidence: PageEvidence[] = [];
  let session: ManagedBrowserSession | undefined;
  let finalUrl = options.url;

  const notifyStatus = async (status: AutomationStatus): Promise<void> => {
    try {
      await options.onStatusChange?.(status);
    } catch {
      // Ignore callback errors so browser cleanup is never affected.
    }
  };

  try {
    validateNavigationUrl(options.url);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("invalid_url", options.url, { message });
    await notifyStatus("FAILED");
    return {
      success: false,
      finalUrl,
      reachedStages,
      screenshots,
      evidence,
      logs: logger.getEntries(),
      error: { code: "INVALID_URL", message }
    };
  }

  let result: CheckoutFunnelResult;

  try {
    await notifyStatus("STARTING");
    session = await launchBrowserSession(
      { headless: options.headless, timeoutMs },
      logger
    );

    await notifyStatus("NAVIGATING");
    const navResult = await navigateToUrl(session.page, options.url, { timeoutMs }, logger);
    finalUrl = navResult.finalUrl;
    await waitForPageReady(session.page, { timeoutMs }, logger);

    const recordStage = async (stage: FunnelStage) => {
      if (!reachedStages.includes(stage)) {
        reachedStages.push(stage);
      }
      screenshots.push(await captureStageScreenshot(session!.page, stage, outputDir, logger));
      evidence.push(await collectPageEvidence(session!.page, stage, logger));
    };

    // Stage 1: PRODUCT
    const initialType = await classifyPage(session.page, logger);
    if (initialType === "PRODUCT") {
      await recordStage("PRODUCT");
      const atc = await performAddToCart(session.page, { timeoutMs }, logger);
      if (!atc.addToCartSucceeded) {
        throw new Error("Add-to-cart interaction failed during checkout funnel");
      }

      // Navigate to cart if not already there
      const afterAtcType = await classifyPage(session.page, logger);
      if (afterAtcType !== "CART") {
        const cartLink = await findFirstVisibleLocator([
          session.page.getByRole("link", { name: /view cart|go to cart|cart|bag|basket/i }),
          session.page.getByRole("button", { name: /view cart|go to cart|cart|bag|basket/i })
        ]);
        if (cartLink) {
          await clickElement(session.page, cartLink, { timeoutMs }, logger);
          await waitForPageReady(session.page, { timeoutMs }, logger);
        }
      }
    }

    // Stage 2: CART
    if ((await classifyPage(session.page, logger)) === "CART") {
      await recordStage("CART");
      const checkoutBtn = await findFirstVisibleLocator([
        session.page.getByRole("button", { name: /proceed to checkout|checkout/i }),
        session.page.getByRole("link", { name: /proceed to checkout|checkout/i })
      ]);
      if (checkoutBtn) {
        await clickElement(session.page, checkoutBtn, { timeoutMs }, logger);
        await waitForPageReady(session.page, { timeoutMs }, logger);
      }
    }

    // Stage 3: CHECKOUT / SHIPPING
    if ((await classifyPage(session.page, logger)) === "CHECKOUT") {
      await recordStage("CHECKOUT");
      await fillSafeShippingFields(session.page, timeoutMs, logger);

      const continueBtn = await findFirstVisibleLocator([
        session.page.getByRole("button", { name: /continue|review order|next|proceed/i }),
        session.page.locator('button[type="submit"], input[type="submit"]')
      ]);
      if (continueBtn) {
        await clickElement(session.page, continueBtn, { timeoutMs }, logger);
        await waitForPageReady(session.page, { timeoutMs }, logger);
      }
    }

    // Stage 4: ORDER_REVIEW (terminal stage — never submit payment)
    if ((await classifyPage(session.page, logger)) === "ORDER_REVIEW") {
      await recordStage("ORDER_REVIEW");
    }

    finalUrl = session.page.url();
    const success = reachedStages.includes("ORDER_REVIEW");

    if (!success) {
      await notifyStatus("FAILED");
      const error: AutomationErrorInfo = {
        code: "ELEMENT_NOT_FOUND",
        message: `Checkout funnel stopped before ORDER_REVIEW. Reached stages: ${reachedStages.join(", ") || "none"}`
      };
      result = {
        success: false,
        finalUrl,
        reachedStages,
        screenshots,
        evidence,
        logs: logger.getEntries(),
        error
      };
    } else {
      result = {
        success: true,
        finalUrl,
        reachedStages,
        screenshots,
        evidence,
        logs: logger.getEntries()
      };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("checkout_funnel_failed", finalUrl, { message });
    await notifyStatus("FAILED");

    result = {
      success: false,
      finalUrl,
      reachedStages,
      screenshots,
      evidence,
      logs: logger.getEntries(),
      error: {
        code: message.toLowerCase().includes("timeout") ? "TIMEOUT" : "INTERACTION_FAILED",
        message
      }
    };
  } finally {
    await closeBrowserSession(session, logger);
  }

  result.logs = logger.getEntries();
  return result;
}
