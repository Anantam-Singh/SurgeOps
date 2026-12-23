/** Draws a product's pack from its shape and two colours (set in Inventory). */
const EDGE = "rgb(18 40 43 / 0.18)";

const SHAPES = {
  bottle: (c, a) => (
    <>
      <rect x="51" y="8" width="18" height="10" rx="3" fill={a} />
      <path d="M53 18h14v10c0 7 11 10 11 22v52a8 8 0 0 1-8 8H50a8 8 0 0 1-8-8V50c0-12 11-15 11-22z" fill={c} stroke={EDGE} />
      <rect x="42" y="58" width="36" height="28" fill={a} />
      <path d="M48 72h24" stroke={c} strokeWidth="6" strokeLinecap="round" />
    </>
  ),
  can: (c, a) => (
    <>
      <path d="M42 20h36l5 9v66l-5 9H42l-5-9V29z" fill={c} stroke={EDGE} />
      <path d="M42 20h36l5 9H37z" fill="#dfe6e8" />
      <circle cx="60" cy="63" r="17" fill={a} />
      <path d="M60 46v34M43 63h34" stroke={c} strokeWidth="3" />
    </>
  ),
  carton: (c, a) => (
    <>
      <path d="M38 34 48 14h24l10 20v72H38z" fill={c} stroke={EDGE} />
      <path d="M38 34 48 14h24l10 20z" fill={a} />
      <circle cx="60" cy="66" r="15" fill={a} />
      <path d="M52 92h16" stroke={a} strokeWidth="5" strokeLinecap="round" />
    </>
  ),
  packet: (c, a) => (
    <>
      <path d="M32 16q28 6 56 0-5 45 0 90-28-6-56 0 5-45 0-90z" fill={c} stroke={EDGE} />
      <path d="M33 25h54M33 97h54" stroke={EDGE} strokeWidth="2" strokeDasharray="3 3" />
      <ellipse cx="60" cy="58" rx="22" ry="15" fill={a} transform="rotate(-12 60 58)" />
      <path d="M49 60q11-7 22-4" stroke={c} strokeWidth="4" strokeLinecap="round" fill="none" />
    </>
  ),
  box: (c, a) => (
    <>
      <path d="M24 38h72v60H24z" fill={c} stroke={EDGE} />
      <path d="M24 38 34 26h72L96 38zM96 38l10-12v60L96 98z" fill={c} />
      <path d="M96 38l10-12v60L96 98z" fill={EDGE} />
      <circle cx="46" cy="70" r="14" fill={a} />
      <circle cx="72" cy="70" r="14" fill={a} />
    </>
  ),
  bar: (c, a) => (
    <g transform="rotate(-18 60 60)">
      <path d="M12 42h96l-4 6 4 6-4 6 4 6-4 6 4 6H12l4-6-4-6 4-6-4-6 4-6z" fill={c} stroke={EDGE} />
      <rect x="34" y="48" width="52" height="24" fill={a} />
      <path d="M44 60h32" stroke={c} strokeWidth="6" strokeLinecap="round" />
    </g>
  ),
  pouch: (c, a) => (
    <>
      <path d="M34 18h52l4 80q-30 12-60 0z" fill={c} stroke={EDGE} />
      <path d="M31.5 70q28-16 57 0l1.5 28q-30 12-60 0z" fill={a} />
      <path d="M46 40h28M50 50h20" stroke={a} strokeWidth="5" strokeLinecap="round" />
    </>
  ),
  tub: (c, a) => (
    <>
      <path d="M30 42h60l-7 58a6 6 0 0 1-6 5H43a6 6 0 0 1-6-5z" fill={c} stroke={EDGE} />
      <rect x="25" y="30" width="70" height="13" rx="4" fill={a} />
      <path d="M33 62h54l-3 24H36z" fill={a} />
    </>
  ),
  eggs: (c, a) => (
    <>
      {[36, 60, 84].map((x) => <ellipse key={x} cx={x} cy="54" rx="13" ry="18" fill={a} stroke={EDGE} />)}
      <path d="M18 60q9 12 18 0 6 12 12 0 6 12 12 0 6 12 12 0 6 12 12 0 9 12 18 0l-6 34a6 6 0 0 1-6 5H30a6 6 0 0 1-6-5z" fill={c} />
    </>
  ),
  loaf: (c, a) => (
    <>
      <path d="M20 58q-6-24 16-24h48q22 0 16 24l-4 36a6 6 0 0 1-6 5H30a6 6 0 0 1-6-5z" fill={c} stroke={EDGE} />
      <path d="M44 34q-6 16 0 22M62 34q-6 16 0 22M80 34q-6 16 0 22" stroke={a} strokeWidth="6" strokeLinecap="round" fill="none" />
    </>
  ),
  sack: (c, a) => (
    <>
      <path d="M34 24q26 8 52 0l6 74a8 8 0 0 1-8 8H36a8 8 0 0 1-8-8z" fill={c} stroke={EDGE} />
      <path d="M36 14h48l2 10q-26 8-52 0z" fill={a} />
      <rect x="40" y="50" width="40" height="32" rx="3" fill={a} />
      <path d="M48 66h24" stroke={c} strokeWidth="6" strokeLinecap="round" />
    </>
  ),
  block: (c, a) => (
    <>
      <path d="M18 48 34 34h70L88 48z" fill={c} />
      <path d="M88 48l16-14v36L88 86z" fill={c} />
      <path d="M88 48l16-14v36L88 86z" fill={EDGE} />
      <rect x="18" y="48" width="70" height="38" fill={c} stroke={EDGE} />
      <rect x="18" y="57" width="70" height="20" fill={a} />
      <path d="M34 67h38" stroke={c} strokeWidth="5" strokeLinecap="round" />
    </>
  ),
  roll: (c, a) => (
    <>
      <path d="M26 34h68v58a34 10 0 0 1-68 0z" fill={c} stroke={EDGE} />
      <path d="M26 54a34 10 0 0 0 68 0v22a34 10 0 0 1-68 0z" fill={a} />
      <ellipse cx="60" cy="34" rx="34" ry="11" fill={c} stroke={EDGE} />
      <ellipse cx="60" cy="34" rx="11" ry="4" fill="#8b7355" />
    </>
  ),
  tube: (c, a) => (
    <g transform="rotate(-24 60 60)">
      <path d="M14 42h6l62 8v20l-62 8h-6z" fill={c} stroke={EDGE} />
      <path d="M34 44l30 4v24l-30 4z" fill={a} />
      <rect x="82" y="52" width="16" height="16" rx="3" fill={a} />
    </g>
  ),
  onion: (c, a) => (
    <>
      <path d="M60 14q-3 14 4 20 34 8 34 38 0 28-38 30-38-2-38-30 0-30 34-38 4-8 4-20z" fill={c} />
      <path d="M58 36q-22 18-18 60M62 36q22 18 18 60M60 36v66" stroke={a} strokeWidth="3" fill="none" />
    </>
  ),
  potato: (c, a) => (
    <>
      <path d="M22 62q0-32 34-34 44-2 44 32 0 34-38 36-40 0-40-34z" fill={c} />
      {[[44, 50], [70, 44], [82, 66], [56, 74], [38, 68]].map(([x, y]) => <ellipse key={x} cx={x} cy={y} rx="4" ry="2.5" fill={a} />)}
    </>
  ),
  tomato: (c, a) => (
    <>
      <path d="M60 34q42-10 42 28 0 38-42 38T18 62q0-38 42-28z" fill={c} />
      <path d="M60 36 42 24l12 2 6-12 6 12 12-2zM60 36l-14 8M60 36l14 8" fill={a} stroke={a} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M32 58q2-10 10-12" stroke="#fff" strokeOpacity="0.5" strokeWidth="5" strokeLinecap="round" fill="none" />
    </>
  ),
  carrot: (c, a) => (
    <g transform="rotate(38 60 60)">
      <path d="M44 34q16-10 32 0-2 46-16 78-14-32-16-78z" fill={c} />
      <path d="M60 32V6M56 32Q40 24 42 8M64 32Q80 24 78 8" stroke={a} strokeWidth="7" strokeLinecap="round" fill="none" />
      <path d="M46 48h12M74 60H64M50 74h8" stroke="#000" strokeOpacity="0.15" strokeWidth="3" strokeLinecap="round" />
    </g>
  ),
  cucumber: (c, a) => (
    <>
      <rect x="6" y="42" width="84" height="26" rx="13" fill={c} transform="rotate(-32 48 55)" />
      <circle cx="80" cy="82" r="21" fill={c} />
      <circle cx="80" cy="82" r="17" fill={a} />
      {[0, 60, 120, 180, 240, 300].map((r) => <ellipse key={r} cx="80" cy="74" rx="2" ry="4" fill="#fff" transform={`rotate(${r} 80 82)`} />)}
    </>
  ),
  banana: (c, a) => (
    <>
      <path d="M36 18q-2 52 58 62 8 2 6 10-4 6-14 8-70 4-60-78z" fill={c} />
      <path d="M36 18q10 44 60 64" stroke={a} strokeOpacity="0.35" strokeWidth="3" fill="none" />
      <path d="M26 20l3-10h7v10z" fill={a} />
    </>
  ),
  apple: (c, a) => (
    <>
      <path d="M60 38q-10-8-22-4-20 6-16 32 6 34 26 34 6 0 12-4 6 4 12 4 20 0 26-34 4-26-16-32-12-4-22 4z" fill={c} />
      <path d="M60 38q0-14 6-20" stroke="#6b4a2b" strokeWidth="5" strokeLinecap="round" fill="none" />
      <path d="M66 26q8-14 24-12-4 16-24 12z" fill={a} />
      <path d="M32 58q2-10 9-12" stroke="#fff" strokeOpacity="0.5" strokeWidth="5" strokeLinecap="round" fill="none" />
    </>
  ),
  lemon: (c, a) => (
    <>
      <path d="M14 62q8-4 14-14 12-18 34-18 24 0 34 20 4 8 12 12-8 4-12 12-10 20-34 20-22 0-34-18-6-10-14-14z" fill={c} />
      <path d="M62 30Q64 12 86 12 84 30 62 30z" fill={a} />
      <path d="M36 56q8-14 20-16" stroke="#fff" strokeOpacity="0.6" strokeWidth="5" strokeLinecap="round" fill="none" />
    </>
  ),
};

export default function PackArt({ pack }) {
  const draw = SHAPES[pack.shape] ?? SHAPES.box;
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" className="pack">
      {draw(pack.color, pack.accent)}
    </svg>
  );
}
