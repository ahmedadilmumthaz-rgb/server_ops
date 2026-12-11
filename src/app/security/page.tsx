"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Mail, ShieldCheck, Trash2 } from "lucide-react";
import { OpsShell } from "@/components/OpsShell";

export default function SecurityPage() {
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [setupData, setSetupData] = useState<{
    secret: string;
    otpauthUri: string;
    qrDataUrl: string;
  } | null>(null);
  const [code, setCode] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [showDisable, setShowDisable] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/totp");
      const data = await res.json();
      if (res.ok) setTotpEnabled(Boolean(data.totpEnabled));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadStatus();
    }, 0);
    return () => clearTimeout(id);
  }, [loadStatus]);

  async function startSetup() {
    setError("");
    setMsg("");
    const res = await fetch("/api/auth/totp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "setup" }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to generate TOTP secret");
      return;
    }
    setSetupData(data);
    setCode("");
  }

  async function confirmSetup(e: FormEvent) {
    e.preventDefault();
    if (!setupData) return;
    setError("");
    setMsg("");
    const res = await fetch("/api/auth/totp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "confirm",
        secret: setupData.secret,
        code,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Invalid authenticator code");
      return;
    }
    setTotpEnabled(true);
    setSetupData(null);
    setCode("");
    setMsg("Authenticator App 2FA is now enabled for your account.");
  }

  async function handleDisable(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    const res = await fetch("/api/auth/totp", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: disablePassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to disable TOTP");
      return;
    }
    setTotpEnabled(false);
    setShowDisable(false);
    setDisablePassword("");
    setMsg("Authenticator App 2FA has been disabled. Email OTP remains active.");
  }

  return (
    <OpsShell
      title="Security & 2FA"
      subtitle="Configure Mailgun Email OTP and Authenticator App (TOTP) two-factor authentication"
    >
      {error && (
        <div className="mb-4 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}
      {msg && (
        <div className="mb-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
          {msg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Email OTP Card */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-sky-500/15 p-2.5 text-sky-400">
                <Mail className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-100">
                  Mailgun Email OTP
                </h2>
                <p className="text-xs text-slate-400">
                  6-digit one-time code sent to your account email
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Always Available
            </span>
          </div>
          <p className="mt-4 text-xs text-slate-400 leading-relaxed">
            Email OTP is always enabled as your baseline 2FA method and serves as
            a fallback if you ever lose access to your authenticator device.
          </p>
        </div>

        {/* Authenticator App Card */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-emerald-500/15 p-2.5 text-emerald-400">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-100">
                  Authenticator App (TOTP)
                </h2>
                <p className="text-xs text-slate-400">
                  Google Authenticator, 1Password, Authy, Bitwarden, etc.
                </p>
              </div>
            </div>
            {!loading && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  totpEnabled
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "bg-slate-800 text-slate-400"
                }`}
              >
                {totpEnabled ? "Enabled" : "Not Configured"}
              </span>
            )}
          </div>

          {!totpEnabled && !setupData && (
            <div className="mt-5">
              <p className="text-xs text-slate-400 mb-4">
                When enabled, ServerOps will prompt for your 6-digit
                authenticator code by default on sign-in (with Email OTP
                available as a fallback).
              </p>
              <button
                onClick={startSetup}
                className="flex items-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-sm font-semibold text-white"
              >
                <ShieldCheck className="h-4 w-4" />
                Set Up Authenticator App
              </button>
            </div>
          )}

          {setupData && (
            <form onSubmit={confirmSetup} className="mt-5 space-y-4">
              <div className="flex flex-col sm:flex-row gap-4 items-center rounded-xl border border-slate-800 bg-slate-950 p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={setupData.qrDataUrl}
                  alt="TOTP QR Code"
                  className="h-40 w-40 rounded-lg bg-white p-2 shrink-0"
                />
                <div className="space-y-2 min-w-0">
                  <div className="text-xs font-medium text-slate-200">
                    1. Scan this QR code in your Authenticator app
                  </div>
                  <div className="text-xs text-slate-400">
                    Or enter this setup key manually:
                  </div>
                  <div className="rounded bg-slate-900 border border-slate-800 px-2.5 py-1.5 font-mono text-xs text-sky-300 break-all select-all">
                    {setupData.secret}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  2. Enter the 6-digit code from your app to activate
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                    placeholder="000000"
                    className="w-40 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-center font-mono text-base tracking-[0.3em] text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={code.length !== 6}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                  >
                    Verify & Enable
                  </button>
                  <button
                    type="button"
                    onClick={() => setSetupData(null)}
                    className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </form>
          )}

          {totpEnabled && !showDisable && (
            <div className="mt-5 flex items-center justify-between rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-4 py-3">
              <span className="text-xs text-emerald-200">
                Authenticator App 2FA is active on your account.
              </span>
              <button
                onClick={() => setShowDisable(true)}
                className="flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Disable
              </button>
            </div>
          )}

          {totpEnabled && showDisable && (
            <form onSubmit={handleDisable} className="mt-5 space-y-3">
              <label className="block text-xs text-slate-400">
                Enter your current password to disable Authenticator 2FA
              </label>
              <div className="flex gap-2">
                <input
                  type="password"
                  required
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  placeholder="Current password"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-red-600 hover:bg-red-500 px-4 py-2 text-sm font-semibold text-white"
                >
                  Confirm Disable
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDisable(false);
                    setDisablePassword("");
                  }}
                  className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </OpsShell>
  );
}
