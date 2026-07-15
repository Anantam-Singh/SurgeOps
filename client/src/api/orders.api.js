// api/orders.api.js
import { client } from "./client";

export const getOrders = (params) => client.get("/api/orders", { params });
export const getOrderById = (id) => client.get(`/api/orders/${id}`);
export const createOrder = (body) => client.post("/api/orders", body);
