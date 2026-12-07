import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { closeBrowserSession, launchBrowserSession } from "../src/browser/browserManager";
import { collectPageEvidence } from "../src/evidence/evidenceCollector";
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

  it("collects select, checkbox/radio states, safe inputs, and redacts sensitive fields", async () => {
    const session = await launchBrowserSession({ headless: true, timeoutMs: 15_000 });
    try {
      await session.page.setContent(`
        <html><body>
          <form>
            <select name="shippingSpeed">
              <option value="standard">Standard (Free)</option>
              <option value="express" selected>Express ($15.00)</option>
            </select>
            <select name="cardType">
              <option value="secret-card" selected>Secret Card</option>
            </select>
            <select name="customSelect">
              <option value="ambig-opt" selected>Ambiguous Option</option>
            </select>
            <input type="checkbox" name="optIn" checked />
            <input type="checkbox" name="newsletter" />
            <input type="radio" name="plan" value="basic" checked />
            <input type="radio" name="plan" value="pro" />
            <input type="text" name="city" value="Demo City" />
            <input type="email" name="contactEmail" value="user@example.com" />
            <input type="tel" name="contactPhone" value="5551234567" />
            <input type="number" name="ambiguousNum" value="4242" />
            <input type="password" name="accountPassword" value="super-secret" />
            <input type="text" name="cardNumber" value="4111111111111111" />
            <input type="text" name="f1" id="f1" autocomplete="cc-csc" value="999" />
            <label for="f2">Security Code</label>
            <input type="text" name="f2" id="f2" value="1234" />
            <input type="text" name="customField" id="customField" value="ambiguous-val" />
            <input type="hidden" name="csrfToken" value="hidden-token" />
          </form>
        </body></html>
      `);

      const evidence = await collectPageEvidence(session.page, "CHECKOUT");

      const selectEl = evidence.inputs.find((i) => i.name === "shippingSpeed");
      expect(selectEl?.selectedValue).toBe("express");
      expect(selectEl?.selectedLabel).toBe("Express ($15.00)");

      const cardSelect = evidence.inputs.find((i) => i.name === "cardType");
      expect(cardSelect?.selectedValue).toBe("[REDACTED]");
      expect(cardSelect?.selectedLabel).toBe("[REDACTED]");

      const ambigSelect = evidence.inputs.find((i) => i.name === "customSelect");
      expect(ambigSelect?.selectedValue).toBeUndefined();
      expect(ambigSelect?.selectedLabel).toBeUndefined();

      expect(evidence.checkboxes.find((c) => c.name === "optIn")?.checked).toBe(true);
      expect(evidence.checkboxes.find((c) => c.name === "newsletter")?.checked).toBe(false);

      expect(evidence.radios.find((r) => r.checked === true)).toBeDefined();
      expect(evidence.radios.find((r) => r.checked === false)).toBeDefined();

      expect(evidence.inputs.find((i) => i.name === "city")?.value).toBe("Demo City");
      expect(evidence.inputs.find((i) => i.name === "contactEmail")?.value).toBeUndefined();
      expect(evidence.inputs.find((i) => i.name === "contactPhone")?.value).toBeUndefined();
      expect(evidence.inputs.find((i) => i.name === "ambiguousNum")?.value).toBeUndefined();
      expect(evidence.inputs.find((i) => i.name === "accountPassword")?.value).toBe("[REDACTED]");
      expect(evidence.inputs.find((i) => i.name === "cardNumber")?.value).toBe("[REDACTED]");
      expect(evidence.inputs.find((i) => i.name === "f1")?.value).toBe("[REDACTED]");
      expect(evidence.inputs.find((i) => i.name === "f2")?.value).toBe("[REDACTED]");
      expect(evidence.inputs.find((i) => i.name === "customField")?.value).toBeUndefined();
      expect(evidence.inputs.find((i) => i.name === "csrfToken")).toBeUndefined();

      const serialized = JSON.stringify(evidence);
      for (const secret of [
        "super-secret",
        "4111111111111111",
        "999",
        "1234",
        "secret-card",
        "Secret Card",
        "user@example.com",
        "5551234567",
        "4242",
        "ambiguous-val",
        "hidden-token"
      ]) {
        expect(serialized).not.toContain(secret);
      }
    } finally {
      await closeBrowserSession(session);
    }
  }, 25_000);

  it("does not crash when collecting evidence on an empty page", async () => {
    const session = await launchBrowserSession({ headless: true, timeoutMs: 15_000 });
    try {
      await session.page.setContent("<html><body></body></html>");
      const evidence = await collectPageEvidence(session.page, "UNKNOWN");
      expect(evidence.stage).toBe("UNKNOWN");
      expect(evidence.buttons).toEqual([]);
      expect(evidence.inputs).toEqual([]);
    } finally {
      await closeBrowserSession(session);
    }
  }, 25_000);
});
