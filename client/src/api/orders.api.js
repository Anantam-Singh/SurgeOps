// api/orders.api.js
import { client } from "./client";

export const getOrders = (params) => client.get("/api/orders", { params });
export const getOrderById = (id) => client.get(`/api/orders/${id}`);
export const createOrder = (body) => client.post("/api/orders", body);

// Generates a realistic burst of traffic for one store server-side (varied
// baskets spread across a window) and sweeps detection once — see
// server/src/modules/orders/orderSimulator.js.
export const simulateBurst = (body) => client.post("/api/orders/simulate", body);
