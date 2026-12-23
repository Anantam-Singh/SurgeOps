import PackArt from "./PackArt";
import Heart from "./Heart";
import { rupees } from "./api";

const LOW_STOCK = 5;
export const productHref = (sku) => `#/product/${encodeURIComponent(sku)}`;

export function Stepper({ product, qty, onChange }) {
  return (
    <div className="stepper" role="group" aria-label={`${product.name} in your cart`}>
      <button type="button" onClick={() => onChange(qty - 1)} aria-label={`Remove one ${product.name}`}>−</button>
      <span aria-live="polite">{qty}</span>
      <button type="button" onClick={() => onChange(qty + 1)} disabled={qty >= product.maxPerOrder} aria-label={`Add one ${product.name}`}>+</button>
    </div>
  );
}

/** "Add", the quantity, or "Sold out". */
export function BuyButton({ product, shop }) {
  const qty = shop.cart[product.sku] ?? 0;
  const change = (n) => shop.setQty(product.sku, n);
  if (product.available === 0) {
    const waiting = shop.isWaiting(product.sku);
    return (
      <button type="button" className="tell" aria-pressed={waiting} onClick={() => shop.toggleWaiting(product.sku)} aria-label={`Tell me when ${product.name} is back`}>
        {waiting ? "We'll tell you" : "Tell me"}
      </button>
    );
  }
  if (qty > 0) return <Stepper product={product} qty={qty} onChange={change} />;
  return <button type="button" className="add" onClick={() => change(1)} aria-label={`Add ${product.name}`}>Add</button>;
}

export function Price({ product: { unitPrice, listPrice } }) {
  return (
    <p className="price">
      {rupees(unitPrice)}
      {unitPrice > listPrice && <small>usually {rupees(listPrice)}</small>}
    </p>
  );
}

/** The one thing worth knowing about this product's stock, if anything. */
export function stockNote({ available, surge, maxPerOrder }) {
  if (available === 0) return "Sold out";
  if (available <= LOW_STOCK) return `Only ${available} left`;
  if (surge) return `Up to ${maxPerOrder} per order`;
  return null;
}

export default function ProductCard({ product, shop }) {
  const { sku, name, size, available, surge } = product;
  const soldOut = available === 0;
  const note = stockNote(product);
  return (
    <li className={`product ${soldOut ? "sold-out" : ""}`}>
      <a className="art" href={productHref(sku)} tabIndex={-1} aria-hidden="true">
        <PackArt pack={product.pack} />
        {surge?.topSeller && !soldOut && <span className="flag">Selling fast</span>}
      </a>
      <Heart name={name} saved={shop.wishlist.includes(sku)} onToggle={() => shop.toggleSaved(sku)} />
      <h3><a href={productHref(sku)}>{name}</a></h3>
      <p className="size">{size}</p>
      {note && <p className="stock-note">{note}</p>}
      <div className="buy">
        <Price product={product} />
        <BuyButton product={product} shop={shop} />
      </div>
    </li>
  );
}
