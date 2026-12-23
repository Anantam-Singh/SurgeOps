export default function Heart({ name, saved, onToggle }) {
  return (
    <button className="heart" aria-pressed={saved} aria-label={`Save ${name} for later`} onClick={onToggle}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5S3.5 15.5 3.5 9.3A4.8 4.8 0 0 1 12 6.3a4.8 4.8 0 0 1 8.5 3c0 6.2-8.5 11.2-8.5 11.2z" /></svg>
    </button>
  );
}
