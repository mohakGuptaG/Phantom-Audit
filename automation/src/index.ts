import {
  ManagedBrowserSession,
  closeBrowserSession,
  launchBrowserSession
} from "./browser/browserManager";
import {
  navigateToUrl,
  validateNavigationUrl,
  waitForPageReady
} from "./browser/navigator";
import { detectProductPage, performAddToCart } from "./detection/productDetector";
import { NavigationLogger } from "./logging/navigationLogger";
import {
  AutomationErrorInfo,
  AutomationRunOptions,
  AutomationRunResult,
  AutomationStatus,
  ProductDetectionResult
} from "./types";

export * from "./types";
export { runCheckoutFunnel } from "./browser/funnelNavigator";

const EMPTY_PRODUCT_RESULT: ProductDetectionResult = {
  isProductPage: false,
  addToCartFound: false,
  addToCartSucceeded: false
};

function classifyError(error: unknown, launched: boolean): AutomationErrorInfo {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();

  if (!launched) {
    return { code: "BROWSER_LAUNCH_FAILED", message };
  }
  if (lower.includes("timeout")) {
    return { code: "TIMEOUT", message };
  }
  if (lower.includes("navigation") || lower.includes("net::")) {
    return { code: "NAVIGATION_FAILED", message };
  }
  return { code: "UNKNOWN_ERROR", message };
}

/**
 * Runs the controlled Phase 2 product interaction workflow:
 * launch browser -> navigate -> detect product page -> add to cart -> cleanup.
 */
export async function runProductInteraction(
  options: AutomationRunOptions
): Promise<AutomationRunResult> {
  const logger = new NavigationLogger(options.onLog);
  let session: ManagedBrowserSession | undefined;
  let finalUrl = options.url;
  let product: ProductDetectionResult = { ...EMPTY_PRODUCT_RESULT };

  const notifyStatus = async (status: AutomationStatus): Promise<void> => {
    try {
      await options.onStatusChange?.(status);
    } catch (callbackError) {
      const message =
        callbackError instanceof Error ? callbackError.message : String(callbackError);
      logger.warn("status_callback_error", finalUrl, { status, message });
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
      product,
      logs: logger.getEntries(),
      error: { code: "INVALID_URL", message }
    };
  }

  let result: AutomationRunResult;

  try {
    await notifyStatus("STARTING");
    session = await launchBrowserSession(
      { headless: options.headless, timeoutMs: options.timeoutMs },
      logger
    );

    await notifyStatus("NAVIGATING");
    const navResult = await navigateToUrl(
      session.page,
      options.url,
      { timeoutMs: options.timeoutMs },
      logger
    );
    finalUrl = navResult.finalUrl;

    await waitForPageReady(session.page, { timeoutMs: options.timeoutMs }, logger);

    product = await detectProductPage(session.page, logger);

    if (product.isProductPage && product.addToCartFound) {
      product = await performAddToCart(
        session.page,
        { timeoutMs: options.timeoutMs },
        logger
      );
    }

    const success =
      product.isProductPage && product.addToCartFound && product.addToCartSucceeded;

    if (!success) {
      await notifyStatus("FAILED");
      const error: AutomationErrorInfo = !product.isProductPage || !product.addToCartFound
        ? {
            code: "ELEMENT_NOT_FOUND",
            message: !product.isProductPage
              ? "Target page was not detected as a product page"
              : "Add-to-cart control was not found on the product page"
          }
        : {
            code: "INTERACTION_FAILED",
            message: "Add-to-cart interaction could not be verified"
          };

      result = {
        success: false,
        finalUrl,
        product,
        logs: logger.getEntries(),
        error
      };
    } else {
      result = {
        success: true,
        finalUrl,
        product,
        logs: logger.getEntries()
      };
    }
  } catch (error) {
    const errorInfo = classifyError(error, Boolean(session));
    logger.error("automation_run_failed", finalUrl, {
      code: errorInfo.code,
      message: errorInfo.message
    });
    await notifyStatus("FAILED");

    result = {
      success: false,
      finalUrl,
      product,
      logs: logger.getEntries(),
      error: errorInfo
    };
  } finally {
    await closeBrowserSession(session, logger);
  }

  result.logs = logger.getEntries();
  return result;
}
