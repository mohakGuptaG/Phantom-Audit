import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import { AutomationStatus, runProductInteraction } from "../src/index";

describe("runProductInteraction integration", () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll((done) => {
    const fixturePath = path.join(__dirname, "fixtures", "demo-product.html");
    const productHtml = fs.readFileSync(fixturePath, "utf-8");

    server = http.createServer((req, res) => {
      if (req.url === "/product") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(productHtml);
        return;
      }

      if (req.url === "/non-product") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end("<html><body><h1>About Store</h1><p>Information page.</p></body></html>");
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });

    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address === "object") {
        baseUrl = `http://127.0.0.1:${address.port}`;
      }
      done();
    });
  });

  afterAll((done) => {
    server.close(done);
  });

  it("opens browser, loads demo product, detects product, and succeeds add-to-cart", async () => {
    const statuses: AutomationStatus[] = [];

    const result = await runProductInteraction({
      url: `${baseUrl}/product`,
      headless: true,
      timeoutMs: 15_000,
      onStatusChange: (status) => {
        statuses.push(status);
      }
    });

    expect(result.success).toBe(true);
    expect(result.finalUrl).toBe(`${baseUrl}/product`);
    expect(result.product).toEqual({
      isProductPage: true,
      title: "Noise-Cancelling Studio Headphones",
      priceText: "$199.00",
      addToCartFound: true,
      addToCartSucceeded: true
    });
    expect(result.error).toBeUndefined();
    expect(statuses).toEqual(["STARTING", "NAVIGATING"]);
    expect(result.logs.some((e) => e.event === "browser_closed")).toBe(true);
  }, 25_000);

  it("returns INVALID_URL failure for unsupported protocol", async () => {
    const statuses: AutomationStatus[] = [];

    const result = await runProductInteraction({
      url: "ftp://example.com/product",
      onStatusChange: (status) => {
        statuses.push(status);
      }
    });

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("INVALID_URL");
    expect(statuses).toEqual(["FAILED"]);
  });

  it("returns ELEMENT_NOT_FOUND failure on a non-product page", async () => {
    const statuses: AutomationStatus[] = [];

    const result = await runProductInteraction({
      url: `${baseUrl}/non-product`,
      headless: true,
      timeoutMs: 15_000,
      onStatusChange: (status) => {
        statuses.push(status);
      }
    });

    expect(result.success).toBe(false);
    expect(result.product.isProductPage).toBe(false);
    expect(result.error?.code).toBe("ELEMENT_NOT_FOUND");
    expect(statuses).toEqual(["STARTING", "NAVIGATING", "FAILED"]);
    expect(result.logs.some((e) => e.event === "browser_closed")).toBe(true);
  }, 25_000);
});
