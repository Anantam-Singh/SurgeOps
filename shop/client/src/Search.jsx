import { useEffect, useMemo, useRef, useState } from "react";
import { capitalize, saved } from "./api";
import { searchProducts } from "./matching";
import { Grid, Row, SortedGrid, Tiles } from "./Shop";
import { useVoice } from "./voice";

const KEEP_RECENT = 6;
const LABELS = { beverages: "Drinks", snacks: "Snacks", essentials: "Dairy and staples", produce: "Fruit and vegetables", household: "Home and care" };
const labelOf = (category) => LABELS[category] ?? capitalize(category);
export const searchHref = (query, category = "") => `#/search/${encodeURIComponent(query)}/${encodeURIComponent(category)}`;

const remember = (query) => {
  const list = saved.read("searches", []).filter((q) => q.toLowerCase() !== query.toLowerCase());
  saved.write("searches", [query, ...list].slice(0, KEEP_RECENT));
};

/** The box in the header. Typing or speaking opens the search page. */
export function SearchBox({ query, onQuery, onOpen }) {
  const input = useRef(null);
  const voice = useVoice((text, isFinal) => {
    onQuery(text);
    if (isFinal) remember(text);
  });
  return (
    <form
      className={`search ${voice.listening ? "listening" : ""}`}
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (query.trim()) remember(query.trim());
        input.current.blur(); // puts the phone's keyboard away
      }}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 5 5" /></svg>
      <input
        ref={input}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        placeholder={voice.listening ? "Listening… say what you need" : "Search for milk, chips or soap"}
        aria-label="Search products"
        value={query}
        maxLength={80}
        onClick={onOpen}
        onChange={(e) => (voice.clearProblem(), onQuery(e.target.value))}
      />
      {query && !voice.listening && (
        <button type="button" className="clear" aria-label="Clear search" onClick={() => (onQuery(""), input.current.focus())}>×</button>
      )}
      {voice.supported && (
        <button type="button" className="mic" aria-pressed={voice.listening} aria-label={voice.listening ? "Stop listening" : "Search by voice"} onClick={voice.start}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
        </button>
      )}
      {voice.problem && <p className="search-problem" role="alert">{voice.problem}</p>}
    </form>
  );
}

export function SearchPage({ query, category, shop, boughtBefore }) {
  const { products, aisles } = shop;
  const [recent, setRecent] = useState(() => saved.read("searches", []));
  const categories = useMemo(() => [...new Set(products.map((p) => p.category))], [products]);
  const inCategory = category ? products.filter((p) => p.category === category) : products;
  const typed = query.trim();
  const { matches, related } = useMemo(() => searchProducts(inCategory, typed), [products, typed, category]); // eslint-disable-line react-hooks/exhaustive-deps
  const elsewhere = typed && category && !matches.length ? searchProducts(products, typed).matches.length : 0;

  // Remembered once the shopper stops typing on something that was found.
  useEffect(() => {
    if (typed.length < 3 || !matches.length) return;
    const timer = setTimeout(() => remember(typed), 2500);
    return () => clearTimeout(timer);
  }, [typed, matches.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setRecent(saved.read("searches", [])), [typed]);

  return (
    <section className="stack">
      <h1 className={typed ? "" : "sr"}>{typed ? `Results for “${typed}”` : "Search"}</h1>
      <nav className="chips scroll" aria-label="Search in a category">
        {["", ...categories].map((c) => (
          <a key={c} href={searchHref(query, c)} aria-current={c === category ? "true" : undefined}>{c ? labelOf(c) : "All"}</a>
        ))}
      </nav>

      {typed ? (
        <>
          {matches.length > 0 && <SortedGrid products={matches} shop={shop} />}
          {!matches.length && (
            <p className="hint">
              {category ? `${labelOf(category)} has no match for “${typed}”.` : related.length ? "We don't sell exactly that. These come closest." : "We don't sell that yet. Try another word, like milk or chips."}{" "}
              {elsewhere > 0 && <a className="link" href={searchHref(query)}>See {elsewhere} in all categories</a>}
            </p>
          )}
          {!matches.length && !related.length && !category && <Tiles aisles={aisles} />}
          {related.length > 0 && (
            <section>
              <h2>{matches.length ? "Related items" : "Closest items"}</h2>
              <Grid products={related} shop={shop} />
            </section>
          )}
        </>
      ) : category ? (
        <SortedGrid key={category} products={inCategory} shop={shop} />
      ) : (
        <>
          {recent.length > 0 && (
            <section>
              <div className="row-head">
                <h2>Recent searches</h2>
                <button className="plain" onClick={() => (saved.write("searches", []), setRecent([]))}>Clear</button>
              </div>
              <div className="chips">{recent.map((q) => <a key={q} href={searchHref(q)}>{q}</a>)}</div>
            </section>
          )}
          <section>
            <h2>Browse by category</h2>
            <Tiles aisles={aisles} />
          </section>
          <Row title="Buy it again" shop={shop} products={products.filter((p) => boughtBefore.includes(p.sku))} />
        </>
      )}
    </section>
  );
}
