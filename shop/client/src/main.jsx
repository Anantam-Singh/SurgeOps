import { Component, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./style.css";

/** If a screen breaks, say so instead of leaving a blank page. */
class Fallback extends Component {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="wrap">
        <h1>This page didn't load properly</h1>
        <p className="hint">Your cart is saved. Reload the page to carry on.</p>
        <button className="add" onClick={() => window.location.reload()}>Reload</button>
      </main>
    );
  }
}

createRoot(document.getElementById("root")).render(<StrictMode><Fallback><App /></Fallback></StrictMode>);
