import { fullAddress } from "./delivery";

/** Opens the form for the place already chosen on the map, or the map if there is none. */
export const askForAddress = (place, onOpen) =>
  onOpen(place ? { address: { location: place.location, area: place.area }, needDetails: true, step: "details" } : { needDetails: true });

/** Saved addresses. With `choosable`, one can be picked for the order. */
export default function AddressBook({ addresses, onOpen, choosable }) {
  const { list, chosen, place, choose, remove } = addresses;
  const add = () => onOpen({ needDetails: true });
  return (
    <>
      <ul className="addresses">
        {list.map((a) => {
          const text = <span><strong>{a.label}</strong>, {a.name}<small>{fullAddress(a)}</small>{a.phone && <small>{a.phone}</small>}{!a.location && <small className="stock-note">Set this address on the map to use it.</small>}</span>;
          return (
            <li className="choice-row" key={a.id}>
              {choosable ? (
                <label className="choice">
                  <input type="radio" name="address" checked={chosen?.id === a.id} onChange={() => (a.location ? choose(a.id) : onOpen({ address: a, needDetails: true }))} />
                  {text}
                </label>
              ) : text}
              {(!choosable || chosen?.id === a.id) && (
                <>
                  <button className="plain" onClick={() => onOpen({ address: a, needDetails: true, step: a.location ? "details" : "map" })} aria-label={`Edit ${a.label} address`}>Edit</button>
                  <button className="plain" onClick={() => remove(a.id)} aria-label={`Delete ${a.label} address`}>Delete</button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {choosable && !chosen && place ? (
        <>
          <p>{place.area}</p>
          <button className="add wide" onClick={() => askForAddress(place, onOpen)}>Add your house number</button>
        </>
      ) : (
        <button className="plain" onClick={add}>Add an address</button>
      )}
    </>
  );
}
