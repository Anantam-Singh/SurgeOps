import { useState } from "react";
import { rupees, saved } from "./api";
import AddressBook from "./Address";
import { Row } from "./Shop";

export function useProfile(addresses) {
  const [profile, setProfile] = useState(() => saved.read("profile", null));
  const first = addresses.chosen ?? addresses.list[0];
  return {
    // Until it is filled in, the name and number from an address will do.
    name: profile?.name ?? first?.name ?? "",
    phone: profile?.phone ?? first?.phone ?? "",
    save: (next) => {
      saved.write("profile", next);
      setProfile(next);
    },
  };
}

function Details({ profile }) {
  const [draft, setDraft] = useState(null);
  if (!draft) {
    return (
      <section className="card profile-head">
        <span className="avatar" aria-hidden="true">{(profile.name.trim()[0] ?? "?").toUpperCase()}</span>
        <div>
          <h1>{profile.name || "Your profile"}</h1>
          <p>{profile.phone || "Add your name and number once, and every new address fills itself in."}</p>
        </div>
        <button className="add" onClick={() => setDraft({ name: profile.name, phone: profile.phone })}>{profile.name ? "Edit" : "Add details"}</button>
      </section>
    );
  }
  return (
    <form
      className="card stack"
      onSubmit={(e) => {
        e.preventDefault();
        profile.save({ name: draft.name.trim(), phone: draft.phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "") });
        setDraft(null);
      }}
    >
      <h1>Your details</h1>
      <label>Name<input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} autoComplete="name" required maxLength={80} pattern=".*\S.*" /></label>
      <label>Mobile number<input type="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} autoComplete="tel" required maxLength={16} pattern="(\+?91[\s\-]?|0)?[6-9]\d{4}[\s\-]?\d{5}" title="A 10-digit mobile number" /></label>
      <div className="order-actions">
        <button className="add">Save</button>
        <button type="button" className="plain" onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </form>
  );
}

export default function Profile({ profile, addresses, orders, shop, coupons, boughtBefore, onLocation }) {
  const active = orders?.filter((o) => ["received", "packing", "on_the_way"].includes(o.stage)).length;
  return (
    <div className="profile">
      <Details profile={profile} />
      <nav className="card links" aria-label="Your things">
        <a href="#/orders">Orders<small>{!orders ? "" : active ? `${active} in progress` : orders.length ? `${orders.length} so far` : "None yet"}</small></a>
        <a href="#/saved">Saved items<small>{shop.wishlist.length || "None yet"}</small></a>
      </nav>
      <section className="card">
        <h2>Addresses</h2>
        <AddressBook addresses={addresses} onOpen={onLocation} />
      </section>
      <section className="card">
        <h2>Coupons for you</h2>
        <ul>{coupons.map((c) => <li className="choice-row" key={c.code}><span>{c.title}<small>On orders from {rupees(c.minimum)}</small></span><strong>{c.code}</strong></li>)}</ul>
      </section>
      <Row title="Buy it again" shop={shop} products={shop.products.filter((p) => boughtBefore.includes(p.sku))} />
      <p className="size">There's no account to sign in to. Your profile, addresses and orders belong to this browser.</p>
    </div>
  );
}
