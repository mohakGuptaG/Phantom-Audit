import { closeBrowserSession, launchBrowserSession, ManagedBrowserSession } from "../src/browser/browserManager";
import { detectProductPage, performAddToCart } from "../src/detection/productDetector";
import { NavigationLogger } from "../src/logging/navigationLogger";

describe("productDetector (controlled local HTML)", () => {
  let session: ManagedBrowserSession;

  beforeAll(async () => {
    session = await launchBrowserSession({ headless: true, timeoutMs: 15_000 });
  }, 20_000);

  afterAll(async () => {
    await closeBrowserSession(session);
  });

  it("detects a product page with title, price, and add-to-cart button", async () => {
    const logger = new NavigationLogger();
    await session.page.setContent(`
      <html>
        <body>
          <h1>Wireless Headphones</h1>
          <span class="price">$99.00</span>
          <button type="button">Add to Cart</button>
        </body>
      </html>
    `);

    const result = await detectProductPage(session.page, logger);

    expect(result).toEqual({
      isProductPage: true,
      title: "Wireless Headphones",
      priceText: "$99.00",
      addToCartFound: true,
      addToCartSucceeded: false
    });
    expect(logger.getEntries().some((e) => e.event === "product_detection_complete")).toBe(true);
  });

  it("identifies a non-product page accurately", async () => {
    await session.page.setContent(`
      <html>
        <body>
          <h1>About Us</h1>
          <p>Welcome to our store.</p>
        </body>
      </html>
    `);

    const result = await detectProductPage(session.page);
    expect(result.isProductPage).toBe(false);
    expect(result.addToCartFound).toBe(false);
  });

  it("detects a product page with title and price even when add-to-cart is missing", async () => {
    await session.page.setContent(`
      <html>
        <body>
          <h1>Vintage Camera</h1>
          <span class="price">$299.00</span>
        </body>
      </html>
    `);

    const result = await detectProductPage(session.page);
    expect(result).toEqual({
      isProductPage: true,
      title: "Vintage Camera",
      priceText: "$299.00",
      addToCartFound: false,
      addToCartSucceeded: false
    });
  });

  it("does not classify a page with only a title as a product page", async () => {
    await session.page.setContent(`
      <html>
        <body>
          <h1>Blog Post Title</h1>
          <p>Some article text without price or add-to-cart.</p>
        </body>
      </html>
    `);

    const result = await detectProductPage(session.page);
    expect(result.isProductPage).toBe(false);
    expect(result.title).toBe("Blog Post Title");
    expect(result.addToCartFound).toBe(false);
  });

  it("clicks add-to-cart and verifies observable cart confirmation", async () => {
    const logger = new NavigationLogger();
    await session.page.setContent(`
      <html>
        <body>
          <h1>Mechanical Keyboard</h1>
          <span class="price">$149.00</span>
          <span id="cart-count">0</span>
          <button id="atc" type="button">Add to Cart</button>
          <div id="status" style="display:none">Added to your cart</div>
          <script>
            document.getElementById('atc').addEventListener('click', () => {
              document.getElementById('cart-count').textContent = '1';
              document.getElementById('status').style.display = 'block';
            });
          </script>
        </body>
      </html>
    `);

    const result = await performAddToCart(session.page, { timeoutMs: 3000 }, logger);

    expect(result.isProductPage).toBe(true);
    expect(result.addToCartFound).toBe(true);
    expect(result.addToCartSucceeded).toBe(true);
    expect(logger.getEntries().some((e) => e.event === "add_to_cart_outcome")).toBe(true);
  });

  it("returns addToCartSucceeded=false when button is disabled", async () => {
    const logger = new NavigationLogger();
    await session.page.setContent(`
      <html>
        <body>
          <h1>Sold Out Item</h1>
          <span class="price">$49.00</span>
          <button type="button" disabled>Add to Cart</button>
        </body>
      </html>
    `);

    const result = await performAddToCart(session.page, { timeoutMs: 1500 }, logger);

    expect(result.addToCartFound).toBe(true);
    expect(result.addToCartSucceeded).toBe(false);
    expect(logger.getEntries().some((e) => e.event === "add_to_cart_click_failed")).toBe(true);
  });

  it("returns addToCartSucceeded=false when no confirmation is observable", async () => {
    await session.page.setContent(`
      <html>
        <body>
          <h1>Silent Button Item</h1>
          <span class="price">$29.00</span>
          <button type="button">Add to Cart</button>
        </body>
      </html>
    `);

    const result = await performAddToCart(session.page, { timeoutMs: 800 });

    expect(result.addToCartFound).toBe(true);
    expect(result.addToCartSucceeded).toBe(false);
  });
});
