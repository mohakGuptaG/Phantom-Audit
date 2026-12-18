const fs = require("fs");
const http = require("http");
const { runCheckoutFunnel } = require("./dist/index");

const outputDir = "./phase3-evidence";

const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });

  if (req.url === "/product") {
    return res.end(`
      <html><body>
        <h1>Studio Headphones</h1>
        <span class="price">$199.00</span>
        <span id="cart-count">0</span>
        <button id="atc">Add to Cart</button>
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
  }

  if (req.url === "/cart") {
    return res.end(`
      <html><body>
        <h1>Your Cart</h1>
        <p>Subtotal: $199.00</p>
        <a href="/checkout">Proceed to Checkout</a>
      </body></html>
    `);
  }

  if (req.url === "/checkout") {
    return res.end(`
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
  }

  if (req.url.startsWith("/review")) {
    return res.end(`
      <html><body>
        <h1>Order Review</h1>
        <p>Item: $199.00</p>
        <p>Handling fee: $9.99</p>
        <label><input type="checkbox" checked /> Add Shipping Protection ($4.99)</label>
        <p>Order Total: $213.98</p>
        <button type="button">Place Order</button>
      </body></html>
    `);
  }

  res.end("<html><body><h1>Unknown</h1></body></html>");
});

(async () => {
  fs.mkdirSync(outputDir, { recursive: true });

  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));

  const url = `http://127.0.0.1:${server.address().port}/product`;

  try {
    const result = await runCheckoutFunnel({
      url,
      outputDir,
      headless: true,
      timeoutMs: 15000
    });

    console.log("FUNNEL RESULT:");
    console.log(JSON.stringify(result, null, 2));

    console.log("\nPERSISTED SCREENSHOTS:");
    for (const screenshot of result.screenshots || []) {
      console.log(screenshot.filePath);
    }

    if (!result.success) process.exitCode = 1;
  } finally {
    server.close();
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
