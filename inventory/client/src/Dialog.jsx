import { useEffect, useRef } from "react";

/** Native modal dialog: traps focus, closes on Escape or a click outside. */
export default function Dialog({ label, onClose, className = "panel", children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}

export function Head({ title, onClose, children }) {
  return (
    <div className="panel-head">
      <div>
        <h2>{title}</h2>
        <p>{children}</p>
      </div>
      <button className="close" onClick={onClose} aria-label="Close">×</button>
    </div>
  );
}
