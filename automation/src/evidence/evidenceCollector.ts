import * as fs from "fs";
import * as path from "path";
import { Locator, Page } from "playwright";
import { NavigationLogger } from "../logging/navigationLogger";
import {
  BoundingBox,
  FunnelStage,
  PageEvidence,
  PageType,
  ScreenshotCapture,
  UIElementEvidence
} from "../types";

const PRICE_REGEX = /(?:[$₹€£]\s*\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s*(?:USD|INR|EUR|GBP))/gi;
const FEE_LINE_REGEX = /(?:handling|convenience|service|shipping|delivery|processing|protection|insurance|tax|fee)[^.\n]{0,80}/gi;

async function extractElements(
  locator: Locator,
  tagFallback: string,
  maxItems = 50
): Promise<UIElementEvidence[]> {
  const count = Math.min(await locator.count(), maxItems);
  const results: UIElementEvidence[] = [];

  for (let i = 0; i < count; i++) {
    const el = locator.nth(i);
    const visible = await el.isVisible().catch(() => false);
    if (!visible) continue;

    const [tag, text, type, name, id, href, box, disabled] = await Promise.all([
      el.evaluate((node) => node.tagName.toLowerCase()).catch(() => tagFallback),
      el.innerText().catch(() => ""),
      el.getAttribute("type").catch(() => null),
      el.getAttribute("name").catch(() => null),
      el.getAttribute("id").catch(() => null),
      el.getAttribute("href").catch(() => null),
      el.boundingBox().catch(() => null),
      el.isDisabled().catch(() => false)
    ]);

    let checked: boolean | undefined;
    if (type === "checkbox" || type === "radio") {
      checked = await el.isChecked().catch(() => undefined);
    }

    const boundingBox: BoundingBox | undefined = box
      ? {
          x: Math.round(box.x),
          y: Math.round(box.y),
          width: Math.round(box.width),
          height: Math.round(box.height)
        }
      : undefined;

    results.push({
      tag,
      text: text.trim(),
      ...(type ? { type } : {}),
      ...(name ? { name } : {}),
      ...(id ? { id } : {}),
      ...(href ? { href } : {}),
      ...(checked !== undefined ? { checked } : {}),
      ...(disabled ? { disabled } : {}),
      ...(boundingBox ? { boundingBox } : {})
    });
  }

  return results;
}

/**
 * Captures a PNG screenshot for the given funnel stage and writes it to disk.
 */
export async function captureStageScreenshot(
  page: Page,
  stage: FunnelStage,
  outputDir: string,
  logger?: NavigationLogger
): Promise<ScreenshotCapture> {
  await fs.promises.mkdir(outputDir, { recursive: true });
  const fileName = `${stage.toLowerCase()}.png`;
  const filePath = path.join(outputDir, fileName);

  await page.screenshot({ path: filePath, fullPage: true });
  const capturedAt = new Date().toISOString();

  logger?.info("screenshot_captured", page.url(), { stage, filePath });
  return { stage, filePath, capturedAt };
}

/**
 * Extracts structured DOM/UI evidence from the current page.
 */
export async function collectPageEvidence(
  page: Page,
  stage: PageType,
  logger?: NavigationLogger
): Promise<PageEvidence> {
  const visibleText = ((await page.locator("body").innerText().catch(() => "")) || "").trim();

  const [buttons, checkboxes, radios, inputs, labels, links] = await Promise.all([
    extractElements(page.locator('button, input[type="submit"], input[type="button"]'), "button"),
    extractElements(page.locator('input[type="checkbox"]'), "input"),
    extractElements(page.locator('input[type="radio"]'), "input"),
    extractElements(page.locator('input:not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]), select, textarea'), "input"),
    extractElements(page.locator("label"), "label"),
    extractElements(page.locator("a[href]"), "a")
  ]);

  const prices = Array.from(new Set(visibleText.match(PRICE_REGEX) ?? []));
  const fees = Array.from(new Set(visibleText.match(FEE_LINE_REGEX) ?? []));

  logger?.info("evidence_collected", page.url(), {
    stage,
    buttons: buttons.length,
    checkboxes: checkboxes.length,
    radios: radios.length,
    inputs: inputs.length,
    prices: prices.length,
    fees: fees.length
  });

  return {
    stage,
    url: page.url(),
    visibleText,
    buttons,
    checkboxes,
    radios,
    inputs,
    labels,
    links,
    prices,
    fees
  };
}
