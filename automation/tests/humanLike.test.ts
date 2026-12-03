import { Locator, Page } from "playwright";
import {
  boundedDelay,
  humanLikeClick,
  humanLikeType,
  randomIntInRange,
  smoothMouseMove,
  smoothScroll
} from "../src/interaction/humanLike";
import { NavigationLogger } from "../src/logging/navigationLogger";

describe("humanLike interaction helpers", () => {
  describe("randomIntInRange", () => {
    it("returns bounded integers for min and max random values", () => {
      expect(randomIntInRange(10, 20, () => 0)).toBe(10);
      expect(randomIntInRange(10, 20, () => 0.999999)).toBe(20);
      expect(randomIntInRange(5, 5, () => 0.5)).toBe(5);
    });

    it("handles invalid RNG output safely", () => {
      expect(randomIntInRange(10, 20, () => Number.NaN)).toBe(15);
      expect(randomIntInRange(10, 20, () => -5)).toBe(10);
      expect(randomIntInRange(10, 20, () => 5)).toBe(20);
    });

    it("throws on invalid bounds", () => {
      expect(() => randomIntInRange(-1, 10)).toThrow();
      expect(() => randomIntInRange(20, 10)).toThrow();
      expect(() => randomIntInRange(Number.NaN, 10)).toThrow();
      expect(() => randomIntInRange(1.5, 10)).toThrow();
      expect(() => randomIntInRange(1, 10.5)).toThrow();
      expect(() => randomIntInRange(0, Number.MAX_SAFE_INTEGER + 1)).toThrow();
    });
  });

  describe("boundedDelay", () => {
    it("waits for a deterministic bounded duration and logs it", async () => {
      const waitFn = jest.fn().mockResolvedValue(undefined);
      const logger = new NavigationLogger();

      const delay = await boundedDelay(
        { minMs: 100, maxMs: 200, randomFn: () => 0.5, waitFn },
        logger
      );

      expect(delay).toBeGreaterThanOrEqual(100);
      expect(delay).toBeLessThanOrEqual(200);
      expect(waitFn).toHaveBeenCalledWith(delay);
      expect(logger.getEntries().some((e) => e.event === "human_delay")).toBe(true);
    });

    it("throws when maxMs exceeds safety cap", async () => {
      await expect(boundedDelay({ minMs: 100, maxMs: 20_000 })).rejects.toThrow();
    });
  });

  describe("smoothScroll", () => {
    it("scrolls in bounded steps and logs start/complete", async () => {
      const wheel = jest.fn().mockResolvedValue(undefined);
      const mockPage = {
        url: () => "https://example.com/product",
        mouse: { wheel }
      } as unknown as Page;
      const waitFn = jest.fn().mockResolvedValue(undefined);
      const logger = new NavigationLogger();

      await smoothScroll(
        mockPage,
        { distancePx: 300, steps: 3, randomFn: () => 0, waitFn },
        logger
      );

      expect(wheel).toHaveBeenCalledTimes(3);
      expect(wheel).toHaveBeenCalledWith(0, 100);
      expect(logger.getEntries().map((e) => e.event)).toContain("human_scroll_complete");
    });

    it("throws when steps or distancePx exceed maximum", async () => {
      const mockPage = { url: () => "https://example.com" } as unknown as Page;
      await expect(smoothScroll(mockPage, { steps: 100 })).rejects.toThrow();
      await expect(smoothScroll(mockPage, { distancePx: 10_000 })).rejects.toThrow();
      await expect(smoothScroll(mockPage, { distancePx: -10_000 })).rejects.toThrow();
    });
  });

  describe("smoothMouseMove", () => {
    it("moves mouse with bounded steps", async () => {
      const move = jest.fn().mockResolvedValue(undefined);
      const mockPage = {
        url: () => "https://example.com",
        mouse: { move }
      } as unknown as Page;

      await smoothMouseMove(mockPage, { x: 100, y: 200 }, { steps: 10 });
      expect(move).toHaveBeenCalledWith(100, 200, { steps: 10 });
    });

    it("throws on invalid coordinates or steps", async () => {
      const mockPage = { url: () => "https://example.com" } as unknown as Page;
      await expect(
        smoothMouseMove(mockPage, { x: Number.NaN, y: 10 })
      ).rejects.toThrow();
      await expect(
        smoothMouseMove(mockPage, { x: 10, y: 10 }, { steps: 0 })
      ).rejects.toThrow();
    });
  });

  describe("humanLikeClick", () => {
    it("scrolls into view, moves to center, waits, and clicks", async () => {
      const move = jest.fn().mockResolvedValue(undefined);
      const mockPage = {
        url: () => "https://example.com",
        mouse: { move }
      } as unknown as Page;
      const mockLocator = {
        scrollIntoViewIfNeeded: jest.fn().mockResolvedValue(undefined),
        boundingBox: jest.fn().mockResolvedValue({ x: 10, y: 20, width: 100, height: 40 }),
        click: jest.fn().mockResolvedValue(undefined)
      } as unknown as Locator;
      const waitFn = jest.fn().mockResolvedValue(undefined);

      await humanLikeClick(mockPage, mockLocator, { waitFn, randomFn: () => 0.5 });

      expect(move).toHaveBeenCalledWith(60, 40, { steps: 12 });
      expect(mockLocator.click).toHaveBeenCalledTimes(1);
    });
  });

  describe("humanLikeType", () => {
    it("clicks, optionally clears, and types with bounded per-character intervals", async () => {
      const mockPage = { url: () => "https://example.com" } as unknown as Page;
      const mockLocator = {
        scrollIntoViewIfNeeded: jest.fn().mockResolvedValue(undefined),
        click: jest.fn().mockResolvedValue(undefined),
        fill: jest.fn().mockResolvedValue(undefined),
        pressSequentially: jest.fn().mockResolvedValue(undefined)
      } as unknown as Locator;

      const rngValues = [0, 1];
      let idx = 0;
      const waitFn = jest.fn().mockResolvedValue(undefined);

      await humanLikeType(mockPage, mockLocator, "hi!", {
        minIntervalMs: 35,
        maxIntervalMs: 110,
        clearFirst: true,
        randomFn: () => rngValues[idx++ % rngValues.length],
        waitFn
      });

      expect(mockLocator.fill).toHaveBeenCalledWith("");
      expect(mockLocator.pressSequentially).toHaveBeenNthCalledWith(1, "h");
      expect(mockLocator.pressSequentially).toHaveBeenNthCalledWith(2, "i");
      expect(mockLocator.pressSequentially).toHaveBeenNthCalledWith(3, "!");
      expect(waitFn).toHaveBeenCalledTimes(2);
      expect(waitFn).toHaveBeenNthCalledWith(1, 35);
      expect(waitFn).toHaveBeenNthCalledWith(2, 110);
    });

    it("throws when maxIntervalMs exceeds safety cap", async () => {
      const mockPage = { url: () => "https://example.com" } as unknown as Page;
      const mockLocator = {} as unknown as Locator;

      await expect(
        humanLikeType(mockPage, mockLocator, "hi", { maxIntervalMs: 1000 })
      ).rejects.toThrow();
    });
  });
});
