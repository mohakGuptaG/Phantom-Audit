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
const SENSITIVE_FIELD_REGEX = /password|passwd|passcode|secret|token|card|ccnum|cc-|cvv|cvc|csc|expiry|\bexp\b|\bssn\b|\bsin\b|tax.?id|passport|driver|license|\bpin\b|\bauth\b|\botp\b|\b2fa\b|\bmfa\b|security.?code|routing|iban|account.?number/i;
const SAFE_FIELD_REGEX = /\b(city|state|province|region|country|zip|postal|address|street|apt|suite|shipping(?:speed)?|delivery|company|organization|notes|comment|quantity|qty|coupon|promo|search|query)\b/i;

function classifyInputPrivacy(
  type: string | null,
  descriptor: string
): "sensitive" | "safe" | "ambiguous" {
  if (type === "password" || type === "hidden") {
    return "sensitive";
  }
  if (SENSITIVE_FIELD_REGEX.test(descriptor)) {
    return "sensitive";
  }
  if (type === "search" || SAFE_FIELD_REGEX.test(descriptor)) {
    return "safe";
  }
  return "ambiguous";
}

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

    let value: string | undefined;
    let selectedValue: string | undefined;
    let selectedLabel: string | undefined;

    const getDescriptor = async (): Promise<string> =>
      el
        .evaluate((node) => {
          const input = node as HTMLElement;
          const idAttr = input.getAttribute("id");
          const labelFor = idAttr
            ? document.querySelector(`label[for="${CSS.escape(idAttr)}"]`)?.textContent ?? ""
            : "";
          const wrappingLabel = input.closest("label")?.textContent ?? "";
          return [
            input.getAttribute("name") ?? "",
            idAttr ?? "",
            input.getAttribute("autocomplete") ?? "",
            input.getAttribute("placeholder") ?? "",
            input.getAttribute("aria-label") ?? "",
            labelFor,
            wrappingLabel
          ].join(" ");
        })
        .catch(() => `${name ?? ""} ${id ?? ""}`);

    let elementText = text.trim();
    if (tag === "select") {
      const privacy = classifyInputPrivacy(type, await getDescriptor());
      if (privacy === "sensitive") {
        elementText = "[REDACTED]";
        selectedValue = "[REDACTED]";
        selectedLabel = "[REDACTED]";
      } else if (privacy === "safe") {
        const selectInfo = await el
          .evaluate((node) => {
            const select = node as HTMLSelectElement;
            const opt = select.selectedOptions?.[0];
            return {
              value: select.value ?? "",
              label: opt?.text?.trim() ?? ""
            };
          })
          .catch(() => undefined);
        if (selectInfo) {
          selectedValue = selectInfo.value;
          selectedLabel = selectInfo.label;
        }
      } else {
        elementText = "";
      }
    } else if (
      (tag === "input" || tag === "textarea") &&
      type !== "checkbox" &&
      type !== "radio" &&
      type !== "submit" &&
      type !== "button"
    ) {
      const privacy = classifyInputPrivacy(type, await getDescriptor());
      if (privacy === "sensitive") {
        value = "[REDACTED]";
      } else if (privacy === "safe") {
        const rawVal = await el.inputValue().catch(() => undefined);
        if (rawVal !== undefined && rawVal.length > 0) {
          value = rawVal;
        }
      }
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
      text: elementText,
      ...(type ? { type } : {}),
      ...(name ? { name } : {}),
      ...(id ? { id } : {}),
      ...(href ? { href } : {}),
      ...(checked !== undefined ? { checked } : {}),
      ...(disabled ? { disabled } : {}),
      ...(value !== undefined ? { value } : {}),
      ...(selectedValue !== undefined ? { selectedValue } : {}),
      ...(selectedLabel !== undefined ? { selectedLabel } : {}),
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
  const visibleText = await page
    .locator("body")
    .evaluate(
      (body, { source, flags }) => {
        const sensitiveRe = new RegExp(source, flags);
        const clone = body.cloneNode(true) as HTMLElement;
        for (const select of Array.from(clone.querySelectorAll("select"))) {
          const idAttr = select.getAttribute("id");
          const labelFor = idAttr
            ? clone.querySelector(`label[for="${CSS.escape(idAttr)}"]`)?.textContent ?? ""
            : "";
          const wrappingLabel = select.closest("label")?.textContent ?? "";
          const descriptor = [
            select.getAttribute("name") ?? "",
            idAttr ?? "",
            select.getAttribute("autocomplete") ?? "",
            select.getAttribute("placeholder") ?? "",
            select.getAttribute("aria-label") ?? "",
            labelFor,
            wrappingLabel
          ].join(" ");
          if (sensitiveRe.test(descriptor)) {
            const wrappingLabel = select.closest("label");

            const associatedLabel = idAttr
            ? clone.querySelector(`label[for="${CSS.escape(idAttr)}"]`)
            : null;

            // Redact labels that may contain sensitive field text.
            if (wrappingLabel) {
              wrappingLabel.textContent = "[REDACTED]";
            }

            if (associatedLabel && associatedLabel !== wrappingLabel) {
              associatedLabel.textContent = "[REDACTED]";
            }

            // If the select is not inside a label, redact it directly.
            if (!wrappingLabel) {
              select.textContent = "[REDACTED]";
            }
          }
        }
        return (clone.innerText || clone.textContent || "").trim();
      },
      { source: SENSITIVE_FIELD_REGEX.source, flags: SENSITIVE_FIELD_REGEX.flags }
    )
    .catch(() => "");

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
