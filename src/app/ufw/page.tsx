"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw, Shield, ShieldAlert, Trash2 } from "lucide-react";
import { OpsShell } from "@/components/OpsShell";
import { ConfirmModal } from "@/components/ConfirmModal";

interface UfwRule {
  number: number;
  to: string;
  action: string;
  from: string;
  v6: boolean;
}

export default function UfwPage() {
  const [linux, setLinux] = useState(true);
  const [active, setActive] = useState(false);
  const [defaults, setDefaults] = useState("");
  const [rules, setRules] = useState<UfwRule[]>([]);
  const [ruleAction, setRuleAction] = useState<
    "allow" | "deny" | "reject" | "limit"
  >("allow");
  const [port, setPort] = useState("");
  const [fromIp, setFromIp] = useState("any");
  const [editingRule, setEditingRule] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const loadUfw = useCallback(async () => {
    const res = await fetch("/api/ufw");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to load UFW status");
      return;
    }
    setLinux(data.linux !== false);
    setActive(Boolean(data.active));
    setDefaults(data.defaults || "");
    setRules(data.rules || []);
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadUfw();
    }, 0);
    return () => clearTimeout(id);
  }, [loadUfw]);

  async function runAction(payload: Record<string, unknown>) {
    setError("");
    setMsg("");
    const res = await fetch("/api/ufw", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "UFW operation failed");
      return;
    }
    setMsg(`UFW "${payload.action}" succeeded.`);
    await loadUfw();
  }

  async function handleSubmitRule(e: FormEvent) {
    e.preventDefault();
    await runAction({
      action: editingRule ? "update" : "add",
      ruleNumber: editingRule ?? undefined,
      ruleAction,
      port,
      fromIp,
    });
    setPort("");
    setFromIp("any");
    setEditingRule(null);
  }

  return (
    <OpsShell
      title="UFW Firewall"
      subtitle={defaults || "Uncomplicated Firewall rules and policy management"}
      actions={
        <>
          <button
            onClick={loadUfw}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            onClick={() => runAction({ action: "reload" })}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            Reload UFW
          </button>
          <button
            onClick={() =>
              runAction({ action: active ? "disable" : "enable" })
            }
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white ${
              active
                ? "bg-amber-600 hover:bg-amber-500"
                : "bg-emerald-600 hover:bg-emerald-500"
            }`}
          >
            {active ? (
              <ShieldAlert className="h-3.5 w-3.5" />
            ) : (
              <Shield className="h-3.5 w-3.5" />
            )}
            {active ? "Disable UFW" : "Enable UFW"}
          </button>
        </>
      }
    >
      {!linux && (
        <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Running on non-Linux dev host. UFW rules are managed on Linux VPS.
        </div>
      )}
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

      {/* Add / Edit Rule Form */}
      <form
        onSubmit={handleSubmitRule}
        className="mb-6 rounded-xl border border-slate-800 bg-slate-900/70 p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
      >
        <div>
          <label className="block text-xs text-slate-400 mb-1">Action</label>
          <select
            value={ruleAction}
            onChange={(e) =>
              setRuleAction(
                e.target.value as "allow" | "deny" | "reject" | "limit"
              )
            }
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          >
            <option value="allow">ALLOW</option>
            <option value="deny">DENY</option>
            <option value="reject">REJECT</option>
            <option value="limit">LIMIT</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">
            Port / Service (e.g. 443/tcp, 22, Nginx Full)
          </label>
          <input
            type="text"
            required
            value={port}
            onChange={(e) => setPort(e.target.value)}
            placeholder="80/tcp"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">
            From IP / CIDR (or any)
          </label>
          <input
            type="text"
            value={fromIp}
            onChange={(e) => setFromIp(e.target.value)}
            placeholder="any"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100"
          />
        </div>
        <div className="sm:col-span-2 flex gap-2">
          <button
            type="submit"
            className="flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" />
            {editingRule ? `Update Rule #${editingRule}` : "Add Rule"}
          </button>
          {editingRule && (
            <button
              type="button"
              onClick={() => {
                setEditingRule(null);
                setPort("");
                setFromIp("any");
              }}
              className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300"
            >
              Cancel
            </button>
          )}
        </div>
      </form>

      {/* Rules Table */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-900 border-b border-slate-800 text-slate-400">
            <tr>
              <th className="px-4 py-3 font-medium">#</th>
              <th className="px-4 py-3 font-medium">To (Port/Service)</th>
              <th className="px-4 py-3 font-medium">Action</th>
              <th className="px-4 py-3 font-medium">From</th>
              <th className="px-4 py-3 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {rules.map((r) => (
              <tr key={r.number} className="hover:bg-slate-800/40">
                <td className="px-4 py-3 font-mono text-slate-400">
                  {r.number}
                </td>
                <td className="px-4 py-3 font-mono text-slate-100">{r.to}</td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      r.action === "ALLOW"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : r.action === "LIMIT"
                        ? "bg-amber-500/15 text-amber-300"
                        : "bg-red-500/15 text-red-300"
                    }`}
                  >
                    {r.action}
                  </span>
                </td>
                <td className="px-4 py-3 font-mono text-slate-300">{r.from}</td>
                <td className="px-4 py-3 text-right space-x-2">
                  <button
                    onClick={() => {
                      setEditingRule(r.number);
                      setRuleAction(
                        r.action.toLowerCase() as
                          | "allow"
                          | "deny"
                          | "reject"
                          | "limit"
                      );
                      setPort(r.to.replace(/\s*\(v6\)/g, ""));
                      setFromIp(
                        r.from.toLowerCase().startsWith("anywhere")
                          ? "any"
                          : r.from.replace(/\s*\(v6\)/g, "")
                      );
                    }}
                    className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => setConfirmDelete(r.number)}
                    className="rounded p-1 text-red-400 hover:bg-red-500/15 align-middle"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {rules.length === 0 && (
              <tr>
                <td
                  colSpan={5}
                  className="px-4 py-8 text-center text-slate-500"
                >
                  No UFW rules configured.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <ConfirmModal
        open={confirmDelete !== null}
        title={`Delete UFW Rule #${confirmDelete}?`}
        description="Make sure you do not lock yourself out of SSH (port 22) or HTTP/HTTPS."
        confirmLabel="Delete Rule"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (confirmDelete !== null) {
            await runAction({ action: "delete", ruleNumber: confirmDelete });
          }
          setConfirmDelete(null);
        }}
      />
    </OpsShell>
  );
}
