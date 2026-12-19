import { client } from "./client";

// Catalog — used for the list of categories and to name products in transfers.
export const getProducts = () => client.get("/api/products");
