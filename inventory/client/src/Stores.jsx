import { plural, rupees } from "./api";
import { ordersOf, shelvesOf } from "./levels";

/** Pick a store; each card says what needs doing there. */
export default function Stores({ board, onChoose }) {
  return (
    <>
      <h1>Choose your store</h1>
      <ul className="stores">
        {board.stores.map((s) => {
          const low = shelvesOf(board, s).filter((x) => x.low).length;
          const fresh = ordersOf(board, s, "received");
          const today = board.today.find((t) => t.storeId === s._id);
          const rush = board.surges.filter((x) => x.storeId === s._id).map((x) => x.category);
          return (
            <li key={s._id}>
              <button onClick={() => onChoose(s._id)}>
                <strong>{s.name}</strong>
                <span className={fresh ? "todo" : ""}>{fresh ? `${plural(fresh, "new order")} to pack` : "No new orders"}</span>
                <span className={low ? "bad" : ""}>{low ? `${plural(low, "item")} running low` : "Nothing running low"}</span>
                {rush.length > 0 && <span className="rush">Selling fast: {rush.join(", ")}</span>}
                <small>{today ? `${plural(today.orders, "order")} today, ${rupees(today.revenue)}` : "No sales yet today"}</small>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
