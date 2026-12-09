import React, { useState, useEffect } from "react";
import { usePlatform } from "../../context/PlatformContext";
import { BASE_URL } from "../../api/client";
import {
  Mail,
  Lock,
  Plus,
  Trash2,
  Building2,
  Compass,
  Sliders,
  ArrowRight,
  Sparkles,
  ShieldAlert
} from "lucide-react";

function AuthErrorBanner({ message }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-lg bg-rose-50 border border-rose-100 px-3.5 py-3"
    >
      <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
      <p className="text-[13px] text-rose-700 leading-snug">{message}</p>
    </div>
  );
}

export const AuthView = () => {
  const { login, register, isLoading } = usePlatform();
  const [isRegister, setIsRegister] = useState(false);

  // Login Form States
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // Registration Form States
  const [registerEmail, setRegisterEmail] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [outlets, setOutlets] = useState([
    { name: "Downtown FC", city: "Bengaluru", capacity: 20000, sensitivity: "high" },
    { name: "East Hub FC", city: "Bengaluru", capacity: 15000, sensitivity: "medium" }
  ]);

  // OAuth States
  const [oauthLoading, setOauthLoading] = useState(null); // 'google' | 'github' | null
  const [oauthError, setOauthError] = useState("");

  // Credential errors surfaced from the backend (bad password, email already
  // registered, password too short, ...).
  const [authError, setAuthError] = useState("");

  // The backend redirects back here with ?authError=<provider> if the OAuth
  // handshake failed (denied consent, provider error, etc.) — see auth.route.js.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const failedProvider = params.get("authError");
    if (failedProvider) {
      setOauthError(
        `${failedProvider === "google" ? "Google" : "GitHub"} sign-in failed. Please try again or use email sign-in.`
      );
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const handleAddOutlet = () => {
    setOutlets([
      ...outlets,
      { name: `Outlet FC ${outlets.length + 1}`, city: "Bengaluru", capacity: 18000, sensitivity: "medium" }
    ]);
  };

  const handleRemoveOutlet = (index) => {
    setOutlets(outlets.filter((_, idx) => idx !== index));
  };

  const handleOutletChange = (index, field, value) => {
    const updated = [...outlets];
    updated[index][field] = value;
    setOutlets(updated);
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    if (!loginEmail || !loginPassword) return;
    setAuthError("");
    try {
      await login(loginEmail, loginPassword);
    } catch (err) {
      setAuthError(err.message || "Sign-in failed. Please try again.");
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    if (!registerEmail || !registerPassword) return;
    setAuthError("");
    try {
      await register(registerEmail, registerPassword, outlets);
    } catch (err) {
      setAuthError(err.message || "Registration failed. Please try again.");
    }
  };

  // Full-page redirect into the real OAuth flow (backend -> Google/GitHub -> backend
  // callback -> redirected back here with ?token=<jwt>, picked up in PlatformContext).
  const handleOauthClick = (provider) => {
    setOauthLoading(provider);
    setOauthError("");
    window.location.href = `${BASE_URL}/api/auth/${provider}`;
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col md:flex-row relative overflow-hidden font-sans selection:bg-accent/10 selection:text-accent">
      {/* Brand & Marketing Column (Left) */}
      <div className="md:w-[45%] p-8 md:p-16 flex flex-col justify-between border-b md:border-b-0 md:border-r border-slate-200 bg-white relative z-10">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-accent/10 rounded-xl text-accent flex items-center justify-center">
            <img src="/logo.png" alt="SurgeOps" className="w-9 h-9 object-contain" />
          </div>
          <div>
            <h1 className="text-sm font-black text-slate-900 tracking-widest uppercase leading-none">
              SurgeOps
            </h1>
            <span className="text-[10px] font-mono text-slate-500 font-bold tracking-wider mt-1 block">
              PREDICTIVE ENGINE
            </span>
          </div>
        </div>

        <div className="my-12 md:my-0 space-y-8">
          <div className="space-y-3">
            <span className="text-[10px] font-mono font-bold text-accent bg-accent/5 border border-accent/10 px-3 py-1 rounded-full uppercase tracking-widest">
              v2.8 Neural Engine
            </span>
            <h2 className="text-3xl md:text-4xl font-extrabold text-slate-900 tracking-tight leading-tight">
              Anomalies met with <span className="text-accent">instant dispatch.</span>
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed max-w-sm font-medium">
              Connect your local quick-commerce dark stores, predict hyper-local grocery surges, and trigger automated stock balancing dispatches in under 2 seconds.
            </p>
          </div>

          {/* Key Capabilities */}
          <div className="space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="p-1.5 rounded-lg bg-slate-50 border border-slate-200 mt-0.5 text-accent">
                <Compass className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-800">Autonomous Demand Forecasting</h4>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-normal font-medium">Reads real-time transaction velocities and matches baseline thresholds instantly.</p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div className="p-1.5 rounded-lg bg-slate-50 border border-slate-200 mt-0.5 text-accent">
                <Sliders className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-800">Granular Sensitivity Tuning</h4>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-normal font-medium">Configure local fulfillment outlets individually to avoid supply chain starvation.</p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div className="p-1.5 rounded-lg bg-slate-50 border border-slate-200 mt-0.5 text-accent">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-800">Multi-Store Outlet Topology</h4>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-normal font-medium">Add dark store networks with custom capacities and coordinates during setup.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Console stats */}
        <div className="text-[10px] font-mono text-slate-500 flex items-center gap-6 border-t border-slate-100 pt-6">
          <div>
            <span className="text-slate-500 font-bold block">SYS PORT</span>
            <span className="mt-0.5 block">3000 // PROXY</span>
          </div>
          <div>
            <span className="text-slate-500 font-bold block">COMPILER</span>
            <span className="mt-0.5 block">TS V5.4.2</span>
          </div>
          <div className="flex items-center gap-1.5 text-emerald-600 font-bold">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse"></span>
            <span>NODE ACTIVE</span>
          </div>
        </div>
      </div>

      {/* Forms & Authentication Column (Right) */}
      <div className="flex-1 p-8 md:p-16 flex flex-col justify-center items-center relative z-10 overflow-y-auto max-h-screen">
        <div className="w-full max-w-lg space-y-8 my-auto">
          {/* Form Header */}
          <div className="space-y-2 text-center md:text-left">
            <h3 className="text-2xl font-extrabold text-slate-900 tracking-tight">
              {isRegister ? "Set Up Your Dark Store Network" : "Access Operations Center"}
            </h3>
            <p className="text-xs text-slate-500 font-medium">
              {isRegister 
                ? "Enter your credentials and configure your physical outlets to initialize prediction pipelines."
                : "Sign in using your administrative credentials or authorized corporate identity providers."}
            </p>
          </div>

          {/* Unified auth card — matches the white/rounded-[2rem]/shadow-sm panel treatment used across the dashboard */}
          <div className="bg-white border border-slate-200/60 rounded-[2rem] shadow-sm p-6 md:p-8 space-y-6">
          {/* Mode Switcher Buttons */}
          <div className="bg-slate-100 border border-slate-200 p-1 rounded-2xl flex items-center">
            <button
              onClick={() => { setIsRegister(false); setOauthError(""); }}
              className={`flex-1 text-center py-2.5 rounded-xl text-xs font-bold font-sans transition-all cursor-pointer ${
                !isRegister 
                  ? "bg-white text-slate-900 border border-slate-200/60 shadow-sm" 
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              Sign In
            </button>
            <button
              onClick={() => { setIsRegister(true); setOauthError(""); }}
              className={`flex-1 text-center py-2.5 rounded-xl text-xs font-bold font-sans transition-all cursor-pointer ${
                isRegister 
                  ? "bg-white text-slate-900 border border-slate-200/60 shadow-sm" 
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              Register & Add Outlets
            </button>
          </div>

          {/* Social OAuth Integration Spaces */}
          <div className="space-y-3">
            <div className="relative flex items-center justify-center">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200"></div>
              </div>
              <span className="relative z-10 px-4 bg-white text-[10px] font-bold text-slate-500 uppercase tracking-widest font-mono">
                Corporate Identity Single-Sign-On
              </span>
            </div>

            {oauthError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-[11px] font-medium flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{oauthError}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <button
                type="button"
                disabled={isLoading || oauthLoading !== null}
                onClick={() => handleOauthClick("google")}
                className="flex items-center justify-center gap-2 px-4 py-3 bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 rounded-xl transition-all cursor-pointer shadow-2xs disabled:opacity-50"
              >
                {oauthLoading === "google" ? (
                  <span className="w-4 h-4 rounded-full border-2 border-slate-300 border-t-accent animate-spin" />
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05"/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" fill="#EA4335"/>
                  </svg>
                )}
                <span>Google Sign-In</span>
              </button>

              <button
                type="button"
                disabled={isLoading || oauthLoading !== null}
                onClick={() => handleOauthClick("github")}
                className="flex items-center justify-center gap-2 px-4 py-3 bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 rounded-xl transition-all cursor-pointer shadow-2xs disabled:opacity-50"
              >
                {oauthLoading === "github" ? (
                  <span className="w-4 h-4 rounded-full border-2 border-slate-300 border-t-accent animate-spin" />
                ) : (
                  <svg className="w-4 h-4 text-slate-800" viewBox="0 0 24 24" fill="currentColor">
                    <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
                  </svg>
                )}
                <span>GitHub Sign-In</span>
              </button>
            </div>
          </div>

          <div className="relative flex items-center justify-center">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200"></div>
            </div>
            <span className="relative z-10 px-4 bg-white text-[10px] font-bold text-slate-500 uppercase tracking-widest font-mono">
              Or Use Dedicated Account
            </span>
          </div>

          {/* Sign In Mode */}
          {!isRegister ? (
            <form onSubmit={handleLoginSubmit} className="space-y-5">
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono font-bold text-slate-500 uppercase tracking-widest">
                  Administrative Email Address
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-3 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-accent/15 focus:border-accent transition-all"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="login-password" className="label block">
                  Password
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    id="login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="••••••••"
                    className="input pl-10 py-3"
                  />
                </div>
              </div>

              {authError && <AuthErrorBanner message={authError} />}

              <button
                type="submit"
                disabled={isLoading}
                className="btn btn-primary w-full py-3.5"
              >
                {isLoading ? (
                  <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                ) : (
                  <>
                    <span>Sign in</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          ) : (
            /* Register Mode with Outlets Config */
            <form onSubmit={handleRegisterSubmit} className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-mono font-bold text-slate-500 uppercase tracking-widest">
                    Corporate Email Address
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <Mail className="w-4 h-4" />
                    </div>
                    <input
                      type="email"
                      required
                      value={registerEmail}
                      onChange={(e) => setRegisterEmail(e.target.value)}
                      placeholder="name@company.com"
                      className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-3 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-accent/15 focus:border-accent transition-all"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="register-password" className="label block">
                    Create password
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      id="register-password"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={registerPassword}
                      onChange={(e) => setRegisterPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="input pl-10 py-3"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">Minimum 8 characters.</p>
                </div>
              </div>

              {/* Dynamic Outlets Card List */}
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                  <span className="text-[10px] font-mono font-bold text-slate-700 uppercase tracking-widest flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-accent" />
                    Registered Outlets ({outlets.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleAddOutlet}
                    className="inline-flex items-center gap-1 px-3 py-1 bg-accent/10 hover:bg-accent/20 border border-accent/30 text-accent text-[10px] font-mono uppercase tracking-wider font-extrabold rounded-lg transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Add Outlet
                  </button>
                </div>

                {outlets.length === 0 ? (
                  <div className="p-6 text-center text-slate-500 text-[11px] font-mono border border-dashed border-slate-200 rounded-2xl bg-slate-50">
                    No outlets added yet. You can register some now, or skip and add them later — your account starts with an empty network either way.
                  </div>
                ) : (
                  <div className="space-y-3 max-h-[220px] overflow-y-auto pr-1">
                    {outlets.map((outlet, index) => (
                      <div
                        key={index}
                        className="p-4 bg-slate-100/60 border border-slate-200 rounded-2xl space-y-3 relative group"
                      >
                        {/* Delete Button */}
                        <button
                          type="button"
                          onClick={() => handleRemoveOutlet(index)}
                          className="absolute top-3.5 right-3.5 p-1.5 hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-transparent hover:border-rose-200 rounded-lg transition-colors cursor-pointer"
                          title="Remove Dark Store"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {/* Name */}
                          <div className="space-y-1">
                            <label className="text-[9px] font-mono font-bold text-slate-500 uppercase tracking-wider">
                              Dark Store / Outlet Name
                            </label>
                            <input
                              type="text"
                              required
                              value={outlet.name}
                              onChange={(e) => handleOutletChange(index, "name", e.target.value)}
                              placeholder="e.g. Koramangala Hub"
                              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-accent focus:ring-2 focus:ring-accent/15"
                            />
                          </div>

                          {/* City */}
                          <div className="space-y-1">
                            <label className="text-[9px] font-mono font-bold text-slate-500 uppercase tracking-wider">
                              City Location
                            </label>
                            <input
                              type="text"
                              required
                              value={outlet.city}
                              onChange={(e) => handleOutletChange(index, "city", e.target.value)}
                              placeholder="Bengaluru"
                              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-accent focus:ring-2 focus:ring-accent/15"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          {/* Max Capacity */}
                          <div className="space-y-1">
                            <label className="text-[9px] font-mono font-bold text-slate-500 uppercase tracking-wider">
                              Max Storage Capacity (Units)
                            </label>
                            <input
                              type="number"
                              required
                              min="1000"
                              max="100000"
                              value={outlet.capacity}
                              onChange={(e) => handleOutletChange(index, "capacity", parseInt(e.target.value) || 20000)}
                              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-slate-800 outline-none focus:border-accent focus:ring-2 focus:ring-accent/15"
                            />
                          </div>

                          {/* Surge Sensitivity */}
                          <div className="space-y-1">
                            <label className="text-[9px] font-mono font-bold text-slate-500 uppercase tracking-wider">
                              Surge Aggression Sensitivity
                            </label>
                            <select
                              value={outlet.sensitivity}
                              onChange={(e) => handleOutletChange(index, "sensitivity", e.target.value)}
                              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-accent capitalize cursor-pointer focus:ring-2 focus:ring-accent/15"
                            >
                              <option value="high">High Sensitivity</option>
                              <option value="medium">Medium Sensitivity</option>
                              <option value="low">Low Sensitivity</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {authError && <AuthErrorBanner message={authError} />}

              <button type="submit" disabled={isLoading} className="btn btn-primary w-full py-3.5">
                {isLoading ? (
                  <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                ) : (
                  <>
                    <span>Create account ({outlets.length} outlets)</span>
                    <Sparkles className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AuthView;
