"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, Mail, ShieldCheck, Terminal } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<"credentials" | "otp">("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const [method, setMethod] = useState<"email" | "totp">("email");
  const [totpAvailable, setTotpAvailable] = useState(false);
  const [deliveredVia, setDeliveredVia] = useState<string>("");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed.");
        return;
      }
      setChallengeToken(data.challengeToken);
      setMethod(data.method === "totp" ? "totp" : "email");
      setTotpAvailable(Boolean(data.totpAvailable));
      setDeliveredVia(data.deliveredVia || "");
      setStep("otp");

      if (data.method === "totp") {
        setInfo("Enter the 6-digit code from your Authenticator app.");
      } else {
        setInfo(
          data.deliveredVia === "mailgun"
            ? `A 6-digit verification code was sent to ${data.email}.`
            : `Dev mode: check server console for the 6-digit OTP for ${data.email}.`
        );
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleOtpSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeToken, code: otp.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Invalid verification code.");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSwitchOrResend(targetMethod: "email" | "totp") {
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/resend-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeToken, method: targetMethod }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not switch or resend 2FA code.");
        return;
      }
      setChallengeToken(data.challengeToken);
      setMethod(data.method === "totp" ? "totp" : "email");
      setDeliveredVia(data.deliveredVia || "");
      setOtp("");
      if (data.method === "totp") {
        setInfo("Switched to Authenticator App code.");
      } else {
        setInfo(
          data.deliveredVia === "mailgun"
            ? "A 6-digit verification code was sent to your email."
            : "Dev mode: check server console for the 6-digit OTP."
        );
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/80 p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 border border-sky-500/30">
            <Terminal className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-100">ServerOps</h1>
            <p className="text-xs text-slate-400">
              Protected by Email OTP & Authenticator 2FA
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {error}
          </div>
        )}
        {info && (
          <div className="mb-4 rounded-lg border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-sm text-sky-300">
            {info}
          </div>
        )}

        {step === "credentials" ? (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@yourdomain.com"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-10 pr-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-10 pr-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-sky-600 hover:bg-sky-500 py-2.5 text-sm font-semibold text-white transition disabled:opacity-50"
            >
              {loading ? "Verifying..." : "Continue to 2FA"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleOtpSubmit} className="space-y-4">
            <div className="flex items-center gap-2 text-sm text-slate-300">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span>
                {method === "totp"
                  ? "Authenticator App Code"
                  : `Email OTP ${deliveredVia === "mailgun" ? "(Mailgun)" : "(Dev Console)"}`}
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                6-Digit Verification Code
              </label>
              <div className="relative">
                <KeyRound className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  autoFocus
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                  placeholder="000000"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-10 pr-3 py-2.5 text-center font-mono text-lg tracking-[0.4em] text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || otp.length !== 6}
              className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 py-2.5 text-sm font-semibold text-white transition disabled:opacity-50"
            >
              {loading ? "Verifying..." : "Verify & Sign In"}
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setStep("credentials");
                  setOtp("");
                  setError("");
                  setInfo("");
                }}
                className="text-slate-400 hover:text-slate-200"
              >
                ← Back to login
              </button>

              {method === "totp" ? (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleSwitchOrResend("email")}
                  className="text-sky-400 hover:text-sky-300 disabled:opacity-50"
                >
                  Use Email OTP instead
                </button>
              ) : (
                <div className="flex items-center gap-3">
                  {totpAvailable && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleSwitchOrResend("totp")}
                      className="text-emerald-400 hover:text-emerald-300 disabled:opacity-50"
                    >
                      Use Authenticator
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleSwitchOrResend("email")}
                    className="text-sky-400 hover:text-sky-300 disabled:opacity-50"
                  >
                    Resend email
                  </button>
                </div>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
