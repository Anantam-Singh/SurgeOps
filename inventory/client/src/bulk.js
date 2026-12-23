/**
 * Reads a pasted list, such as rows copied from Excel or a supplier's message:
 * "Toned milk 20", "20 x Eggs", "Cola 500 ml<tab>24" or "BVG-COLA-500,24".
 */
const plain = (text) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
const HEADING = /^(item|items|product|products|name|sku|sr no|s no)\b/;

function distance(a, b) {
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    last = row;
  }
  return last[b.length];
}

/** { product, sure }: `sure` is false for a guess the person should check. */
function match(text, products) {
  const wanted = plain(text);
  if (!wanted) return { product: null, sure: false };
  const exact = products.find((p) => [p.sku, p.name, `${p.name} ${p.size}`].some((n) => plain(n) === wanted));
  if (exact) return { product: exact, sure: true };
  const words = wanted.split(" ");
  const containing = products.filter((p) => {
    const own = plain(`${p.name} ${p.size}`).split(" ");
    return words.every((w) => own.includes(w) || own.includes(w.replace(/s$/, "")) || own.includes(w.replace(/es$/, "")) || own.includes(`${w}s`));
  });
  if (containing.length === 1) return { product: containing[0], sure: false };
  if (containing.length > 1) return { product: null, sure: false };
  const [near] = products
    .map((p) => ({ p, off: Math.min(distance(wanted, plain(p.name)), distance(wanted, plain(`${p.name} ${p.size}`))) }))
    .sort((a, b) => a.off - b.off);
  return near && near.off <= Math.floor(wanted.length / 5) ? { product: near.p, sure: false } : { product: null, sure: false };
}

function readLine(line) {
  const cells = line.split(/\t|,|;|\|/).map((c) => c.trim()).filter(Boolean);
  const number = /^\d{1,6}$/;
  if (cells.length > 1) {
    const at = cells.findLastIndex((c) => number.test(c));
    if (at >= 0) return { name: cells.filter((_, i) => i !== at).join(" "), units: Number(cells[at]) };
    return { name: cells.join(" "), units: null };
  }
  const first = line.match(/^(\d{1,6})\s*(?:x|×|\*|-|\s)\s*(\D.*)$/i);
  const last = line.match(/^(.*\D)\s*(?:x|×|\*|-|:|=|\s)\s*(\d{1,6})(?:\s*(?:pcs?|pieces?|units?|nos?))?\.?$/i);
  if (last) return { name: last[1].replace(/[\s:=×*-]+$/, "").replace(/\sx$/i, ""), units: Number(last[2]) };
  if (first) return { name: first[2], units: Number(first[1]) };
  return { name: line, units: null };
}

export function readList(text, products) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line, i) => line && !(i === 0 && !/\d/.test(line) && HEADING.test(plain(line))))
    .map((line) => {
      const { name, units } = readLine(line);
      return { name: name.trim(), units, ...match(name, products) };
    });
}
