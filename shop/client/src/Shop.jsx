import { useEffect, useRef, useState } from "react";
import PackArt from "./PackArt";
import Heart from "./Heart";
import ProductCard, { BuyButton, Price, stockNote } from "./ProductCard";
import { capitalize } from "./api";
import { SORTS, arrange } from "./sorting";

export const aisleHref = (name) => `#/aisle/${encodeURIComponent(name)}`;
export const aisleOf = (p) => p.subCategory || capitalize(p.category);

export const Grid = ({ products, shop }) => (
  <ul className="grid">{products.map((p) => <ProductCard key={p.sku} product={p} shop={shop} />)}</ul>
);

/** A grid the shopper can sort, and clear of sold-out products. */
export function SortedGrid({ products, shop }) {
  const [sort, setSort] = useState("usual");
  const [inStock, setInStock] = useState(false);
  const shown = arrange(products, { sort, inStock });
  return (
    <>
      {products.length > 1 && (
        <div className="sorting">
          <label className="inline">Sort by <select value={sort} onChange={(e) => setSort(e.target.value)}>{Object.entries(SORTS).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}</select></label>
          <label className="inline"><input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} /> In stock only</label>
        </div>
      )}
      {shown.length ? <Grid products={shown} shop={shop} /> : <p className="hint">Everything here is sold out right now.</p>}
    </>
  );
}

/** One line of products that scrolls sideways when it doesn't fit. */
export function Row({ title, products, shop }) {
  const list = useRef(null);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    if (!list.current) return;
    const watch = new ResizeObserver(() => setOverflows(list.current.scrollWidth > list.current.clientWidth + 4));
    watch.observe(list.current);
    return () => watch.disconnect();
  }, [products.length]);
  if (products.length === 0) return null;
  const scroll = (direction) => list.current.scrollBy({ left: direction * list.current.clientWidth * 0.8, behavior: "smooth" });
  return (
    <section className="row">
      <div className="row-head">
        <h2>{title}</h2>
        {overflows && (
          <div className="arrows">
            <button onClick={() => scroll(-1)} aria-label={`Scroll ${title} back`}>‹</button>
            <button onClick={() => scroll(1)} aria-label={`Scroll ${title} forward`}>›</button>
          </div>
        )}
      </div>
      <ul className="strip" ref={list}>{products.map((p) => <ProductCard key={p.sku} product={p} shop={shop} />)}</ul>
    </section>
  );
}

export const Tiles = ({ aisles }) => (
  <nav className="tiles" aria-label="Aisles">
    {aisles.map(([name, items]) => (
      <a key={name} href={aisleHref(name)}>
        <span className="tile-art">{items.slice(0, 3).map((p) => <PackArt key={p.sku} pack={p.pack} />)}</span>
        {name}
      </a>
    ))}
  </nav>
);

const BANNER_AISLE = "Dairy and eggs";
const BANNER_PACKS = ["ESS-MILK-500", "ESS-EGGS-6", "ESS-BREAD-400", "PRD-BANANA-6"];
export const ROWS = { beverages: "Drinks and juices", snacks: "Snacks", essentials: "Dairy, bread and staples", produce: "Fruit and vegetables", household: "Home and personal care" };

export function Home({ shop, boughtBefore }) {
  const { products, aisles } = shop;
  const categories = [...new Set(products.map((p) => p.category))];
  return (
    <>
      {aisles.some(([name]) => name === BANNER_AISLE) && (
        <a className="banner" href={aisleHref(BANNER_AISLE)}>
          <div>
            <h2>Milk, eggs and bread for tomorrow morning</h2>
            <p>The basics, from a store near you.</p>
            <span className="banner-button">Shop now</span>
          </div>
          <div className="banner-art">
            {products.filter((p) => BANNER_PACKS.includes(p.sku)).map((p) => <PackArt key={p.sku} pack={p.pack} />)}
          </div>
        </a>
      )}
      <Tiles aisles={aisles} />
      <Row title="Buy it again" shop={shop} products={products.filter((p) => boughtBefore.includes(p.sku))} />
      <Row title="Selling fast right now" shop={shop} products={products.filter((p) => p.surge?.topSeller && p.available > 0)} />
      {categories.map((c) => <Row key={c} title={ROWS[c] ?? capitalize(c)} shop={shop} products={products.filter((p) => p.category === c)} />)}
    </>
  );
}

export function Aisle({ name, shop }) {
  const items = shop.aisles.find(([n]) => n === name)?.[1] ?? [];
  return (
    <div className="aisle">
      <nav className="rail" aria-label="Aisles">
        {shop.aisles.map(([n, products]) => (
          <a key={n} href={aisleHref(n)} aria-current={n === name ? "page" : undefined}>
            <span className="thumb"><PackArt pack={products[0].pack} /></span>
            {n}
          </a>
        ))}
      </nav>
      <section>
        <h1>{name}</h1>
        {items.length ? <SortedGrid key={name} products={items} shop={shop} /> : <p>This store doesn't have this aisle.</p>}
      </section>
    </div>
  );
}

export function Product({ sku, shop }) {
  const product = shop.products.find((p) => p.sku === sku);
  if (!product) return <p>This store doesn't sell that product. <a className="link" href="#/">See what it does sell</a></p>;
  const { name, size, surge, available } = product;
  const aisle = aisleOf(product);
  const bySku = new Map(shop.products.map((p) => [p.sku, p]));
  const goesWith = product.goesWith.map((s) => bySku.get(s)).filter((p) => p?.available > 0);
  const note = stockNote(product);
  return (
    <>
      <article className={`detail ${available === 0 ? "sold-out" : ""}`}>
        <div className="detail-art"><PackArt pack={product.pack} /></div>
        <div>
          <nav aria-label="Breadcrumb"><a className="link" href={aisleHref(aisle)}>{aisle}</a></nav>
          <div className="detail-name">
            <h1>{name}</h1>
            <Heart name={name} saved={shop.wishlist.includes(sku)} onToggle={() => shop.toggleSaved(sku)} />
          </div>
          <p className="size">{size}</p>
          {surge?.topSeller && available > 0 && <p className="stock-note">Selling fast at {shop.store?.name}</p>}
          {note && <p className="stock-note">{note}</p>}
          <div className="detail-buy">
            <Price product={product} />
            <BuyButton product={product} shop={shop} />
          </div>
          {available === 0 && <p className="size">{shop.isWaiting(sku) ? "We'll show you here, on this site, as soon as it is back." : "Tap Tell me and we'll show you here when it is back."}</p>}
          <p className="size">Free delivery from {shop.store?.name}. You can cancel until the store starts packing.</p>
        </div>
      </article>
      <Row title="Often bought with this" shop={shop} products={goesWith} />
      <Row title={`More from ${aisle.toLowerCase()}`} shop={shop} products={shop.products.filter((p) => aisleOf(p) === aisle && p.sku !== sku)} />
    </>
  );
}

export function Saved({ shop }) {
  const products = shop.products.filter((p) => shop.wishlist.includes(p.sku));
  return (
    <section>
      <h1>Saved for later</h1>
      {products.length ? <Grid products={products} shop={shop} /> : <p className="hint">Nothing saved yet. Tap the heart on a product to keep it here.</p>}
    </section>
  );
}
