import { Locator, Page } from "playwright";
import { clickElement, findFirstVisibleLocator } from "../browser/navigator";
import { NavigationLogger } from "../logging/navigationLogger";
import { ProductDetectionResult } from "../types";

const PRICE_REGEX = /(?:[$₹€£]\s*\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s*(?:USD|INR|EUR|GBP))/i;
const CART_CONFIRMATION_REGEX = /added to (?:your )?(?:cart|bag|basket)/i;

async function extractFirstText(candidates: Locator[]): Promise<string | undefined> {
  const locator = await findFirstVisibleLocator(candidates);
  if (!locator) {
    return undefined;
  }
  const text = (await locator.innerText()).trim();
  return text.length > 0 ? text : undefined;
}

function getAddToCartCandidates(page: Page): Locator[] {
  return [
    page.getByRole("button", { name: /add to (?:cart|bag|basket)/i }),
    page.locator('input[type="submit"][value*="add to cart" i]'),
    page.locator('[data-testid*="add-to-cart" i], [id*="add-to-cart" i]')
  ];
}

async function readCartCount(page: Page): Promise<string | undefined> {
  const badge = await findFirstVisibleLocator([
    page.locator('[data-testid*="cart-count" i], [class*="cart-count" i], #cart-count')
  ]);
  if (!badge) {
    return undefined;
  }
  return (await badge.innerText()).trim();
}

/**
 * Inspects the current page DOM for product detail signals (title, price, add-to-cart control).
 */
export async function detectProductPage(
  page: Page,
  logger?: NavigationLogger
): Promise<ProductDetectionResult> {
  const title = await extractFirstText([
    page.locator("h1"),
    page.locator('[itemprop="name"]'),
    page.locator('[data-testid*="product-title" i], [class*="product-title" i]')
  ]);

  const rawPrice = await extractFirstText([
    page.locator('[itemprop="price"]'),
    page.locator('[data-testid*="price" i], [class*="price" i]')
  ]);
  const priceText = rawPrice && PRICE_REGEX.test(rawPrice) ? rawPrice : undefined;

  const addToCartLocator = await findFirstVisibleLocator(getAddToCartCandidates(page));
  const addToCartFound = addToCartLocator !== null;

  const signalCount = [Boolean(title), Boolean(priceText), addToCartFound].filter(Boolean).length;
  const isProductPage = signalCount >= 2;

  logger?.info("product_detection_complete", page.url(), {
    isProductPage,
    hasTitle: Boolean(title),
    hasPrice: Boolean(priceText),
    addToCartFound
  });

  return {
    isProductPage,
    ...(title !== undefined ? { title } : {}),
    ...(priceText !== undefined ? { priceText } : {}),
    addToCartFound,
    addToCartSucceeded: false
  };
}

/**
 * Discovers an add-to-cart control, clicks it, and verifies observable cart confirmation.
 */
export async function performAddToCart(
  page: Page,
  options: { timeoutMs?: number } = {},
  logger?: NavigationLogger
): Promise<ProductDetectionResult> {
  const detection = await detectProductPage(page, logger);
  const timeoutMs = options.timeoutMs ?? 8_000;

  const addToCartLocator = await findFirstVisibleLocator(getAddToCartCandidates(page));
  if (!addToCartLocator) {
    logger?.warn("add_to_cart_not_found", page.url());
    return { ...detection, addToCartFound: false, addToCartSucceeded: false };
  }

  const previousUrl = page.url();
  const previousCartCount = await readCartCount(page);

  try {
    await clickElement(page, addToCartLocator, { timeoutMs }, logger);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger?.error("add_to_cart_click_failed", page.url(), { message });
    return { ...detection, addToCartFound: true, addToCartSucceeded: false };
  }

  const confirmationLocator = page.getByText(CART_CONFIRMATION_REGEX).first();
  const verified = await verifyCartUpdate(
    page,
    confirmationLocator,
    previousUrl,
    previousCartCount,
    timeoutMs
  );

  logger?.info("add_to_cart_outcome", page.url(), {
    addToCartFound: true,
    addToCartSucceeded: verified
  });

  return {
    ...detection,
    addToCartFound: true,
    addToCartSucceeded: verified
  };
}

async function verifyCartUpdate(
  page: Page,
  confirmationLocator: Locator,
  previousUrl: string,
  previousCartCount: string | undefined,
  timeoutMs: number
): Promise<boolean> {
  const deadline = Date.now() + Math.min(timeoutMs, 5_000);

  while (Date.now() < deadline) {
    if ((await confirmationLocator.count()) > 0 && (await confirmationLocator.isVisible())) {
      return true;
    }

    const currentUrl = page.url();
    if (currentUrl !== previousUrl && /cart|bag|basket/i.test(currentUrl)) {
      return true;
    }

    const currentCount = await readCartCount(page);
    if (
      currentCount !== undefined &&
      currentCount !== previousCartCount &&
      currentCount !== "0"
    ) {
      return true;
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  return false;
}
