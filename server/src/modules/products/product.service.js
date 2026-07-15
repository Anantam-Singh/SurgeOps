/**
 * product.service.js
 * All business logic + validation for products.
 * Never builds Mongo queries directly — always goes through the repository.
 */

const productRepository = require("./product.repository");
const AppError = require("../../middleware/AppError");

async function createProduct(payload) {
  const { sku, name, category } = payload;

  if (!sku || !name || !category) {
    throw new AppError(
      "VALIDATION_ERROR",
      "sku, name, and category are required",
      400
    );
  }

  const existing = await productRepository.findBySku(sku);
  if (existing) {
    throw new AppError("CONFLICT", `Product with sku '${sku}' already exists`, 409);
  }

  return productRepository.create(payload);
}

async function getProductById(id) {
  const product = await productRepository.findById(id);
  if (!product) {
    throw new AppError("NOT_FOUND", "Product not found", 404);
  }
  return product;
}

async function listProducts(query) {
  const { category, tag, page, limit } = query;
  return productRepository.findAll({ category, tag }, { page, limit });
}

async function updateProduct(id, updates) {
  // Prevent sku collisions on partial update
  if (updates.sku) {
    const existing = await productRepository.findBySku(updates.sku);
    if (existing && existing._id.toString() !== id) {
      throw new AppError(
        "CONFLICT",
        `Product with sku '${updates.sku}' already exists`,
        409
      );
    }
  }

  const updated = await productRepository.updateById(id, updates);
  if (!updated) {
    throw new AppError("NOT_FOUND", "Product not found", 404);
  }
  return updated;
}

async function deleteProduct(id) {
  const deleted = await productRepository.deleteById(id);
  if (!deleted) {
    throw new AppError("NOT_FOUND", "Product not found", 404);
  }
  return deleted;
}

module.exports = {
  createProduct,
  getProductById,
  listProducts,
  updateProduct,
  deleteProduct,
};