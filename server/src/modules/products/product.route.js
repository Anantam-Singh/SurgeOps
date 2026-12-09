/**
 * product.route.js
 * HTTP surface for /api/products (see doc §5.1)
 */

const express = require("express");
const router = express.Router();
const requireAuth = require("../../middleware/requireAuth");
const productController = require("./product.controller");

// The catalog is a shared, read-only reference for every account — reads stay
// public, but mutations change what every account's orders price against, so
// they require an authenticated caller.
router.get("/", productController.listProducts);        // GET /api/products?category=&tag=&page=&limit=
router.get("/:id", productController.getProduct);        // GET /api/products/:id
router.post("/", requireAuth, productController.createProduct);       // POST /api/products
router.patch("/:id", requireAuth, productController.updateProduct);   // PATCH /api/products/:id
router.delete("/:id", requireAuth, productController.deleteProduct);  // DELETE /api/products/:id

module.exports = router;