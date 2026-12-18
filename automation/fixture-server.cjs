const http = require("http");

const server = http.createServer((req, res) => {
  res.setHeader("Content-Type", "text/html");

  if (req.url === "/product") {
    res.end(`
      <h1>Test Product</h1>
      <p>Price: $199.00</p>
      <button onclick="location.href='/cart'">Add to Cart</button>
    `);
  } else if (req.url === "/cart") {
    res.end(`
      <h1>Your Cart</h1>
      <p>Test Product - $199.00</p>
      <button onclick="location.href='/checkout'">Proceed to Checkout</button>
    `);
  } else if (req.url === "/checkout") {
    res.end(`
      <h1>Checkout</h1>
      <form action="/review" method="GET">
        <input name="email" type="email" placeholder="Email">
        <input name="address" placeholder="Address">
        <button type="submit">Continue</button>
      </form>
    `);
  } else if (req.url.startsWith("/review")) {
    res.end(`
      <h1>Order Review</h1>
      <p>Product: $199.00</p>
      <p>Handling Fee: $10.00</p>
      <label><input type="checkbox" checked> Shipping Insurance</label>
      <p>Total: $209.00</p>
      <button>Place Order</button>
    `);
  } else {
    res.statusCode = 404;
    res.end("Not found");
  }
});

server.listen(3100, "127.0.0.1", () => {
  console.log("Checkout fixture running at http://127.0.0.1:3100/product");
});
