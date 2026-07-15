/**
 * product.controller.js
 * Request/response translation ONLY.
 * No database access, no business logic — delegates entirely to the service.
 */

const productService = require("./product.service");

async function createProduct(req, res, next) {
  try {
    const product = await productService.createProduct(req.body);
    res.status(201).json({ success: true, data: product, error: null });
  } catch (err) {
    next(err);
  }
}

async function getProduct(req, res, next) {
  try {
    const product = await productService.getProductById(req.params.id);
    res.status(200).json({ success: true, data: product, error: null });
  } catch (err) {
    next(err);
  }
}

async function listProducts(req, res, next) {
  try {
    const { category, tag, page, limit } = req.query;
    const result = await productService.listProducts({ category, tag, page, limit });

    res.status(200).json({
      success: true,
      data: result.items,
      error: null,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function updateProduct(req, res, next) {
  try {
    const product = await productService.updateProduct(req.params.id, req.body);
    res.status(200).json({ success: true, data: product, error: null });
  } catch (err) {
    next(err);
  }
}

async function deleteProduct(req, res, next) {
  try {
    await productService.deleteProduct(req.params.id);
    res.status(200).json({ success: true, data: { deleted: true }, error: null });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createProduct,
  getProduct,
  listProducts,
  updateProduct,
  deleteProduct,
};