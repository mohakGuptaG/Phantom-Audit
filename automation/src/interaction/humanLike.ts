import { Locator, Page } from "playwright";
import { NavigationLogger } from "../logging/navigationLogger";

export type RandomFn = () => number;
export type WaitFn = (ms: number) => Promise<void>;

export interface BoundedDelayOptions {
  minMs?: number;
  maxMs?: number;
  randomFn?: RandomFn;
  waitFn?: WaitFn;
}

export interface SmoothScrollOptions {
  distancePx?: number;
  steps?: number;
  stepDelayMinMs?: number;
  stepDelayMaxMs?: number;
  randomFn?: RandomFn;
  waitFn?: WaitFn;
}

export interface SmoothMouseMoveOptions {
  steps?: number;
}

export interface HumanClickOptions {
  moveSteps?: number;
  preClickDelayMinMs?: number;
  preClickDelayMaxMs?: number;
  randomFn?: RandomFn;
  waitFn?: WaitFn;
}

export interface HumanTypeOptions {
  minIntervalMs?: number;
  maxIntervalMs?: number;
  clearFirst?: boolean;
  randomFn?: RandomFn;
  waitFn?: WaitFn;
}

const MAX_DELAY_MS = 10_000;
const MAX_SCROLL_STEPS = 20;
const MAX_SCROLL_DISTANCE_PX = 5_000;
const MAX_MOUSE_STEPS = 50;
const MAX_TYPE_INTERVAL_MS = 500;

const defaultWait: WaitFn = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Returns a bounded integer in [min, max] using the provided random generator.
 */
export function randomIntInRange(
  min: number,
  max: number,
  randomFn: RandomFn = Math.random
): number {
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) {
    throw new Error("Bounds must be safe integers");
  }
  if (min < 0 || max < min) {
    throw new Error(`Invalid bounds: min (${min}) must be >= 0 and <= max (${max})`);
  }

  const raw = randomFn();
  const safeRaw = Number.isFinite(raw) ? raw : 0.5;
  const clamped = Math.min(1 - Number.EPSILON, Math.max(0, safeRaw));
  return Math.floor(clamped * (max - min + 1)) + min;
}

/**
 * Waits for a bounded randomized duration between minMs and maxMs.
 */
export async function boundedDelay(
  options: BoundedDelayOptions = {},
  logger?: NavigationLogger
): Promise<number> {
  const minMs = options.minMs ?? 120;
  const maxMs = options.maxMs ?? 450;

  if (maxMs > MAX_DELAY_MS) {
    throw new Error(`maxMs (${maxMs}) exceeds maximum allowed delay (${MAX_DELAY_MS}ms)`);
  }

  const delayMs = randomIntInRange(minMs, maxMs, options.randomFn);
  const wait = options.waitFn ?? defaultWait;

  logger?.info("human_delay", undefined, { delayMs, minMs, maxMs });
  await wait(delayMs);
  return delayMs;
}

/**
 * Scrolls the page smoothly in bounded increments.
 */
export async function smoothScroll(
  page: Page,
  options: SmoothScrollOptions = {},
  logger?: NavigationLogger
): Promise<void> {
  const distancePx = options.distancePx ?? 400;
  const steps = options.steps ?? 4;

  if (!Number.isFinite(distancePx)) {
    throw new Error("distancePx must be a finite number");
  }
  if (Math.abs(distancePx) > MAX_SCROLL_DISTANCE_PX) {
    throw new Error(
      `distancePx (${distancePx}) exceeds maximum allowed distance (${MAX_SCROLL_DISTANCE_PX}px)`
    );
  }
  if (!Number.isInteger(steps) || steps < 1 || steps > MAX_SCROLL_STEPS) {
    throw new Error(`steps (${steps}) must be an integer between 1 and ${MAX_SCROLL_STEPS}`);
  }

  const deltaPerStep = distancePx / steps;
  logger?.info("human_scroll_start", page.url(), { distancePx, steps });

  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, deltaPerStep);
    await boundedDelay(
      {
        minMs: options.stepDelayMinMs ?? 40,
        maxMs: options.stepDelayMaxMs ?? 120,
        randomFn: options.randomFn,
        waitFn: options.waitFn
      },
      logger
    );
  }

  logger?.info("human_scroll_complete", page.url(), { distancePx, steps });
}

/**
 * Moves the mouse smoothly to the target coordinates using bounded steps.
 */
export async function smoothMouseMove(
  page: Page,
  target: { x: number; y: number },
  options: SmoothMouseMoveOptions = {},
  logger?: NavigationLogger
): Promise<void> {
  const steps = options.steps ?? 12;

  if (!Number.isFinite(target.x) || !Number.isFinite(target.y)) {
    throw new Error("Target coordinates must be finite numbers");
  }
  if (!Number.isInteger(steps) || steps < 1 || steps > MAX_MOUSE_STEPS) {
    throw new Error(`steps (${steps}) must be an integer between 1 and ${MAX_MOUSE_STEPS}`);
  }

  logger?.info("human_mouse_move", page.url(), { x: target.x, y: target.y, steps });
  await page.mouse.move(target.x, target.y, { steps });
}

/**
 * Scrolls an element into view, moves the mouse smoothly to its center,
 * waits a bounded delay, and clicks it.
 */
export async function humanLikeClick(
  page: Page,
  locator: Locator,
  options: HumanClickOptions = {},
  logger?: NavigationLogger
): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();

  if (box) {
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    await smoothMouseMove(
      page,
      { x: centerX, y: centerY },
      { steps: options.moveSteps },
      logger
    );
  }

  await boundedDelay(
    {
      minMs: options.preClickDelayMinMs ?? 80,
      maxMs: options.preClickDelayMaxMs ?? 250,
      randomFn: options.randomFn,
      waitFn: options.waitFn
    },
    logger
  );

  logger?.info("human_click", page.url());
  await locator.click();
}

/**
 * Focuses an input locator and types text with a bounded randomized keystroke interval.
 */
export async function humanLikeType(
  page: Page,
  locator: Locator,
  text: string,
  options: HumanTypeOptions = {},
  logger?: NavigationLogger
): Promise<void> {
  const minIntervalMs = options.minIntervalMs ?? 35;
  const maxIntervalMs = options.maxIntervalMs ?? 110;

  if (maxIntervalMs > MAX_TYPE_INTERVAL_MS) {
    throw new Error(
      `maxIntervalMs (${maxIntervalMs}) exceeds maximum allowed interval (${MAX_TYPE_INTERVAL_MS}ms)`
    );
  }

  await locator.scrollIntoViewIfNeeded();
  await locator.click();

  if (options.clearFirst) {
    await locator.fill("");
  }

  const wait = options.waitFn ?? defaultWait;
  const chars = Array.from(text);

  logger?.info("human_type_start", page.url(), { length: chars.length });
  for (let i = 0; i < chars.length; i++) {
    await locator.pressSequentially(chars[i]);
    if (i < chars.length - 1) {
      const delay = randomIntInRange(minIntervalMs, maxIntervalMs, options.randomFn);
      await wait(delay);
    }
  }
  logger?.info("human_type_complete", page.url(), { length: chars.length });
}
