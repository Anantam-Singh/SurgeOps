// api/products.api.js
import { client } from "./client";

export const getProducts = () => client.get("/api/products");
export const getProductById = (id) => client.get(`/api/products/${id}`);
export const createProduct = (body) => client.post("/api/products", body);
export const updateProduct = (id, body) => client.patch(`/api/products/${id}`, body);
export const deleteProduct = (id) => client.delete(`/api/products/${id}`);
