import { Page } from "playwright";
import { NavigationLogger } from "../logging/navigationLogger";
import { PageType } from "../types";
import { detectProductPage } from "./productDetector";

/**
 * Classifies the current page into a checkout funnel stage:
 * PRODUCT, CART, CHECKOUT, ORDER_REVIEW, or UNKNOWN.
 */
export async function classifyPage(
  page: Page,
  logger?: NavigationLogger
): Promise<PageType> {
  const url = page.url().toLowerCase();
  const bodyText = ((await page.locator("body").innerText().catch(() => "")) || "").toLowerCase();

  // 1. Order Review / Payment Summary (check before generic checkout)
  const hasReviewUrl = /review|summary|confirm/.test(url);
  const hasReviewHeading =
    (await page.locator("h1, h2").filter({ hasText: /order review|payment summary|review your order/i }).count()) > 0;
  const hasPlaceOrderBtn =
    (await page.getByRole("button", { name: /place order|complete order|confirm order|pay now/i }).count()) > 0;

  if (hasReviewHeading || (hasReviewUrl && (hasPlaceOrderBtn || /order total|summary/i.test(bodyText)))) {
    logger?.info("page_classified", page.url(), { pageType: "ORDER_REVIEW" });
    return "ORDER_REVIEW";
  }

  // 2. Checkout / Shipping Information
  const hasCheckoutUrl = /checkout|shipping/.test(url);
  const hasCheckoutHeading =
    (await page.locator("h1, h2").filter({ hasText: /checkout|shipping|delivery/i }).count()) > 0;
  const hasShippingInputs =
    (await page.locator('input[name*="address" i], input[name*="zip" i], input[name*="postal" i], input[name*="city" i], input[name*="email" i]').count()) > 0;

  if (hasCheckoutHeading || (hasCheckoutUrl && hasShippingInputs)) {
    logger?.info("page_classified", page.url(), { pageType: "CHECKOUT" });
    return "CHECKOUT";
  }

  // 3. Cart
  const hasCartUrl = /cart|bag|basket/.test(url);
  const hasCartHeading =
    (await page.locator("h1, h2").filter({ hasText: /your cart|shopping cart|shopping bag|basket/i }).count()) > 0;
  const hasProceedToCheckout =
    (await page
      .getByRole("button", { name: /proceed to checkout|checkout/i })
      .or(page.getByRole("link", { name: /proceed to checkout|checkout/i }))
      .count()) > 0;

  if (hasCartHeading || (hasCartUrl && hasProceedToCheckout)) {
    logger?.info("page_classified", page.url(), { pageType: "CART" });
    return "CART";
  }

  // 4. Product
  const productResult = await detectProductPage(page, logger);
  if (productResult.isProductPage) {
    logger?.info("page_classified", page.url(), { pageType: "PRODUCT" });
    return "PRODUCT";
  }

  logger?.info("page_classified", page.url(), { pageType: "UNKNOWN" });
  return "UNKNOWN";
}
