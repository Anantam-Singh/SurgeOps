import React, { useState } from "react";
import { usePlatform } from "../../context/PlatformContext";
import { BASE_URL } from "../../api/client";

/** Minimal sign-in: email + password, or Google / GitHub. */
export const AuthView = () => {
  const { login, register, busy } = usePlatform();
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);

  const onSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      await (mode === "login" ? login : register)(email.trim(), password);
    } catch (err) {
      setError(err.message || "Sign-in failed");
    }
  };

  const oauth = (provider) => {
    window.location.href = `${BASE_URL}/api/auth/${provider}`;
  };

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-5 font-sans">
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-2.5 mb-6 justify-center">
          <img src="/logo.png" alt="" className="w-8 h-8 object-contain" />
          <span className="text-xl font-semibold text-slate-900 tracking-tight">SurgeOps</span>
        </div>

        <div className="card card-p space-y-5">
          <div>
            <h1 className="text-[17px] font-semibold text-slate-900">
              {mode === "login" ? "Sign in" : "Create an account"}
            </h1>
            <p className="text-[13px] text-slate-500 mt-0.5">Surge detection & inventory rebalancing engine.</p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => oauth("google")} className="btn btn-ghost justify-center">Google</button>
            <button type="button" onClick={() => oauth("github")} className="btn btn-ghost justify-center">GitHub</button>
          </div>

          <div className="flex items-center gap-3 text-[11px] text-slate-400 uppercase tracking-wide">
            <span className="flex-1 h-px bg-slate-200" /> or <span className="flex-1 h-px bg-slate-200" />
          </div>

          <form onSubmit={onSubmit} className="space-y-3">
            <label className="block">
              <span className="label-faint block mb-1">Email</span>
              <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="block">
              <span className="label-faint block mb-1">Password</span>
              <input
                className="input"
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>

            {error && <p role="alert" className="text-[13px] text-rose-700 bg-rose-50 rounded-lg px-3 py-2">{error}</p>}

            <button type="submit" disabled={busy === "auth"} className="btn btn-primary w-full justify-center">
              {busy === "auth" ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>

          <p className="text-[13px] text-slate-500 text-center">
            {mode === "login" ? "No account yet? " : "Already have an account? "}
            <button
              type="button"
              onClick={() => {
                setMode(mode === "login" ? "register" : "login");
                setError(null);
              }}
              className="text-accent font-medium hover:underline cursor-pointer"
            >
              {mode === "login" ? "Create one" : "Sign in"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
};

export default AuthView;
