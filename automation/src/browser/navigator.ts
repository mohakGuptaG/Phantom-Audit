import { Locator, Page } from "playwright";
import {
  HumanClickOptions,
  HumanTypeOptions,
  SmoothScrollOptions,
  humanLikeClick,
  humanLikeType,
  smoothScroll
} from "../interaction/humanLike";
import { NavigationLogger } from "../logging/navigationLogger";

export type LoadReadinessState = "domcontentloaded" | "load" | "commit";

export interface NavigateOptions {
  timeoutMs?: number;
  waitUntil?: LoadReadinessState;
}

export interface NavigationResult {
  requestedUrl: string;
  finalUrl: string;
  status?: number;
}

export type TransitionCondition =
  | {
      type: "locator_state";
      locator: Locator;
      state: "visible" | "hidden" | "attached" | "detached";
      timeoutMs?: number;
    }
  | {
      type: "url_change";
      previousUrl: string;
      timeoutMs?: number;
    }
  | {
      type: "navigation";
      trigger?: () => Promise<unknown>;
      timeoutMs?: number;
    };

const DEFAULT_NAV_TIMEOUT_MS = 30_000;
const DEFAULT_WAIT_TIMEOUT_MS = 10_000;
const MAX_WAIT_TIMEOUT_MS = 30_000;

function boundTimeout(timeoutMs?: number, fallback = DEFAULT_WAIT_TIMEOUT_MS): number {
  const value = timeoutMs ?? fallback;
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid timeoutMs: ${value}`);
  }
  return Math.min(value, MAX_WAIT_TIMEOUT_MS);
}

/**
 * Validates that a URL is well-formed and uses HTTP or HTTPS.
 */
export function validateNavigationUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("URL must not be empty");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Malformed URL: ${rawUrl}`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
  }

  return parsed.toString();
}

/**
 * Navigates to a validated HTTP/HTTPS URL and waits for the configured readiness state.
 */
export async function navigateToUrl(
  page: Page,
  url: string,
  options: NavigateOptions = {},
  logger?: NavigationLogger
): Promise<NavigationResult> {
  const validatedUrl = validateNavigationUrl(url);
  const waitUntil = options.waitUntil ?? "domcontentloaded";
  const timeout = boundTimeout(options.timeoutMs, DEFAULT_NAV_TIMEOUT_MS);

  logger?.info("navigation_start", validatedUrl, { waitUntil, timeoutMs: timeout });

  try {
    const response = await page.goto(validatedUrl, { waitUntil, timeout });
    const finalUrl = page.url();
    const status = response?.status();

    if (response && !response.ok()) {
      logger?.warn("navigation_http_error", finalUrl, { status });
    }

    logger?.info("navigation_success", finalUrl, { status, waitUntil });
    return {
      requestedUrl: validatedUrl,
      finalUrl,
      ...(status !== undefined ? { status } : {})
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger?.error("navigation_failed", validatedUrl, { message });
    throw error;
  }
}

/**
 * Waits for the page to reach the specified load readiness state.
 */
export async function waitForPageReady(
  page: Page,
  options: { timeoutMs?: number; waitUntil?: "domcontentloaded" | "load" } = {},
  logger?: NavigationLogger
): Promise<void> {
  const waitUntil = options.waitUntil ?? "domcontentloaded";
  const timeout = boundTimeout(options.timeoutMs, DEFAULT_NAV_TIMEOUT_MS);

  await page.waitForLoadState(waitUntil, { timeout });
  logger?.info("page_ready", page.url(), { waitUntil });
}

/**
 * Waits for a condition-based UI transition with a bounded timeout.
 */
export async function waitForTransition(
  page: Page,
  condition: TransitionCondition,
  logger?: NavigationLogger
): Promise<void> {
  const timeout = boundTimeout(condition.timeoutMs, DEFAULT_WAIT_TIMEOUT_MS);

  if (condition.type === "locator_state") {
    await condition.locator.waitFor({ state: condition.state, timeout });
    logger?.info("transition_locator_state", page.url(), { state: condition.state });
    return;
  }

  if (condition.type === "url_change") {
    await page.waitForFunction(
      (prev: string) => window.location.href !== prev,
      condition.previousUrl,
      { timeout }
    );
    logger?.info("transition_url_changed", page.url(), {
      previousUrl: condition.previousUrl
    });
    return;
  }

  const navPromise = page.waitForNavigation({ waitUntil: "domcontentloaded", timeout });
  if (condition.trigger) {
    await condition.trigger();
  }
  await navPromise;
  logger?.info("transition_navigation", page.url());
}

/**
 * Returns the first visible locator from a list of candidate locators, or null.
 */
export async function findFirstVisibleLocator(
  candidates: Locator[]
): Promise<Locator | null> {
  for (const candidate of candidates) {
    const first = candidate.first();
    if ((await first.count()) > 0 && (await first.isVisible())) {
      return first;
    }
  }
  return null;
}

/**
 * Waits for an element to be visible and enabled, then clicks it using human-like interaction.
 */
export async function clickElement(
  page: Page,
  locator: Locator,
  options: { timeoutMs?: number; humanLike?: HumanClickOptions } = {},
  logger?: NavigationLogger
): Promise<void> {
  const timeout = boundTimeout(options.timeoutMs, DEFAULT_WAIT_TIMEOUT_MS);
  await locator.waitFor({ state: "visible", timeout });

  const enabled = await locator.isEnabled();
  if (!enabled) {
    const message = "Target element is disabled and cannot be clicked";
    logger?.error("click_element_disabled", page.url(), { message });
    throw new Error(message);
  }

  await humanLikeClick(page, locator, options.humanLike, logger);
}

/**
 * Scrolls an element into view and optionally performs a smooth scroll around it.
 */
export async function scrollToElement(
  page: Page,
  locator: Locator,
  options: SmoothScrollOptions = {},
  logger?: NavigationLogger
): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  if (options.distancePx !== undefined) {
    await smoothScroll(page, options, logger);
  }
}

/**
 * Waits for an input element to be visible and enabled, then types text using human-like intervals.
 */
export async function typeIntoElement(
  page: Page,
  locator: Locator,
  text: string,
  options: { timeoutMs?: number; humanLike?: HumanTypeOptions } = {},
  logger?: NavigationLogger
): Promise<void> {
  const timeout = boundTimeout(options.timeoutMs, DEFAULT_WAIT_TIMEOUT_MS);
  await locator.waitFor({ state: "visible", timeout });

  const enabled = await locator.isEnabled();
  if (!enabled) {
    const message = "Target input is disabled and cannot receive text";
    logger?.error("type_element_disabled", page.url(), { message });
    throw new Error(message);
  }

  await humanLikeType(page, locator, text, options.humanLike, logger);
}
