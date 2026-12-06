import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { runCheckoutFunnel } from "../src/index";

describe("runCheckoutFunnel (Phase 3 integration)", () => {
  let server: http.Server;
  let baseUrl: string;
  let tempDir: string;

  beforeAll((done) => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "phantom-audit-funnel-"));

    server = http.createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });

      if (req.url === "/product") {
        res.end(`
          <html><body>
            <h1>Studio Headphones</h1>
            <span class="price">$199.00</span>
            <span id="cart-count">0</span>
            <button id="atc" type="button">Add to Cart</button>
            <div id="status" style="display:none">Added to your cart</div>
            <a id="view-cart" href="/cart" style="display:none">View Cart</a>
            <script>
              document.getElementById('atc').addEventListener('click', () => {
                document.getElementById('cart-count').textContent = '1';
                document.getElementById('status').style.display = 'block';
                document.getElementById('view-cart').style.display = 'inline-block';
              });
            </script>
          </body></html>
        `);
        return;
      }

      if (req.url === "/cart") {
        res.end(`
          <html><body>
            <h1>Your Cart</h1>
            <p>Subtotal: $199.00</p>
            <a href="/checkout">Proceed to Checkout</a>
          </body></html>
        `);
        return;
      }

      if (req.url === "/checkout") {
        res.end(`
          <html><body>
            <h1>Checkout — Shipping Information</h1>
            <form action="/review" method="GET">
              <label for="email">Email</label>
              <input id="email" name="email" type="email" />
              <label for="address">Address</label>
              <input id="address" name="address" type="text" />
              <button type="submit">Continue to Review</button>
            </form>
          </body></html>
        `);
        return;
      }

      if (req.url?.startsWith("/review")) {
        res.end(`
          <html><body>
            <h1>Order Review</h1>
            <p>Item: $199.00</p>
            <p>Handling fee: $9.99</p>
            <label><input type="checkbox" name="insurance" checked /> Add Shipping Protection ($4.99)</label>
            <p>Order Total: $213.98</p>
            <button type="button">Place Order</button>
          </body></html>
        `);
        return;
      }

      res.end("<html><body><h1>Unknown</h1></body></html>");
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
    fs.rmSync(tempDir, { recursive: true, force: true });
    server.close(done);
  });

  it("navigates PRODUCT -> CART -> CHECKOUT -> ORDER_REVIEW and captures screenshots + UI evidence", async () => {
    const result = await runCheckoutFunnel({
      url: `${baseUrl}/product`,
      outputDir: tempDir,
      headless: true,
      timeoutMs: 15_000
    });

    expect(result.success).toBe(true);
    expect(result.reachedStages).toEqual(["PRODUCT", "CART", "CHECKOUT", "ORDER_REVIEW"]);
    expect(result.screenshots).toHaveLength(4);

    for (const shot of result.screenshots) {
      expect(fs.existsSync(shot.filePath)).toBe(true);
      expect(fs.statSync(shot.filePath).size).toBeGreaterThan(0);
    }

    const reviewEvidence = result.evidence.find((e) => e.stage === "ORDER_REVIEW");
    expect(reviewEvidence).toBeDefined();
    expect(reviewEvidence!.prices).toContain("$199.00");
    expect(reviewEvidence!.fees.length).toBeGreaterThan(0);
    expect(reviewEvidence!.checkboxes.some((c) => c.checked === true)).toBe(true);
    expect(reviewEvidence!.buttons.some((b) => /place order/i.test(b.text))).toBe(true);
  }, 30_000);
});
