"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  XCircle,
} from "lucide-react";
import { OpsShell } from "@/components/OpsShell";
import { ConfirmModal } from "@/components/ConfirmModal";

interface FleetServer {
  id: string;
  name: string;
  baseUrl: string;
  isLocal: boolean;
  isActive: boolean;
  notes: string | null;
  lastSeenAt: string | null;
  online: boolean;
  error?: string;
  hostname?: string;
  os?: string;
  uptimeSeconds?: number;
  cpuPercent?: number;
  memUsedPercent?: number;
  memTotalGb?: number;
  diskUsedPercent?: number;
}

function formatUptime(sec?: number): string {
  if (!sec) return "-";
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  return `${d}d ${h}h`;
}

export default function ServersPage() {
  const router = useRouter();
  const [servers, setServers] = useState<FleetServer[]>([]);
  const [activeServerId, setActiveServerId] = useState("local");
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<FleetServer | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const loadFleet = useCallback(async () => {
    const res = await fetch("/api/servers?metrics=true");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to load fleet");
      return;
    }
    setServers(data.servers || []);
    setActiveServerId(data.activeServerId || "local");
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadFleet();
    }, 0);
    return () => clearTimeout(id);
  }, [loadFleet]);

  async function handleSelect(serverId: string, dest = "/") {
    await fetch("/api/servers/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serverId }),
    });
    router.push(dest);
    setTimeout(() => window.location.reload(), 50);
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    const res = await fetch("/api/servers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, baseUrl, token, notes }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to add server");
      return;
    }
    setAddOpen(false);
    setName("");
    setBaseUrl("");
    setToken("");
    setNotes("");
    setMsg("Remote server registered.");
    await loadFleet();
  }

  return (
    <OpsShell
      title="Fleet Servers"
      subtitle="Monitor and switch between all connected baremetal Linux VPS hosts"
      actions={
        <>
          <button
            onClick={loadFleet}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Fleet
          </button>
          <button
            onClick={() => setAddOpen(true)}
            className="flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Remote Server
          </button>
        </>
      }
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

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {servers.map((s) => {
          const isSelected = s.id === activeServerId;
          return (
            <div
              key={s.id}
              className={`rounded-xl border p-5 flex flex-col justify-between transition ${
                isSelected
                  ? "border-sky-500/60 bg-slate-900/90 shadow-lg shadow-sky-500/5"
                  : "border-slate-800 bg-slate-900/70"
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="rounded-lg bg-slate-800 p-2 text-sky-400">
                      <Server className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-100 truncate">
                        {s.name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 truncate">
                        {s.baseUrl}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold shrink-0 ${
                      s.online
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-red-500/15 text-red-300"
                    }`}
                  >
                    {s.online ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <XCircle className="h-3 w-3" />
                    )}
                    {s.online ? "Online" : "Offline"}
                  </span>
                </div>

                {s.online ? (
                  <div className="mt-4 space-y-2 text-xs">
                    <div className="flex justify-between text-slate-400">
                      <span>Host / OS</span>
                      <span className="text-slate-200 truncate max-w-[180px]">
                        {s.hostname} • {s.os}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-2">
                        <div className="text-[10px] text-slate-400">CPU</div>
                        <div className="font-mono font-semibold text-slate-100">
                          {s.cpuPercent ?? 0}%
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-2">
                        <div className="text-[10px] text-slate-400">RAM</div>
                        <div className="font-mono font-semibold text-slate-100">
                          {s.memUsedPercent ?? 0}%
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-2">
                        <div className="text-[10px] text-slate-400">Disk</div>
                        <div className="font-mono font-semibold text-slate-100">
                          {s.diskUsedPercent ?? 0}%
                        </div>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Uptime: {formatUptime(s.uptimeSeconds)}
                      {s.notes ? ` • ${s.notes}` : ""}
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 rounded-lg bg-red-500/10 border border-red-500/30 p-2.5 text-xs text-red-300">
                    {s.error || "Unable to reach node agent."}
                  </div>
                )}
              </div>

              <div className="mt-5 pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
                <button
                  onClick={() => handleSelect(s.id, "/")}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    isSelected
                      ? "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                      : "bg-sky-600 hover:bg-sky-500 text-white"
                  }`}
                >
                  <span>{isSelected ? "Active • Open" : "Manage Server"}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>

                {!s.isLocal && (
                  <button
                    title="Remove server"
                    onClick={() => setConfirmDelete(s)}
                    className="rounded p-1.5 text-red-400 hover:bg-red-500/15"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleAdd}
            className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-900 p-6 space-y-3"
          >
            <h3 className="text-lg font-semibold text-slate-100">
              Add Remote ServerOps Node
            </h3>
            <p className="text-xs text-slate-400">
              Install ServerOps on the target VPS with{" "}
              <code className="text-sky-300">NODE_AGENT_TOKEN</code> set in its{" "}
              <code className="text-sky-300">.env</code>, then connect it here
              (via WireGuard IP or Cloudflare HTTPS URL).
            </p>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Server Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="prod-eu-2"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Base URL
              </label>
              <input
                type="url"
                required
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="http://10.0.0.2:4500 or https://node2.yourdomain.com"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Node Agent Token
              </label>
              <input
                type="password"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Matching NODE_AGENT_TOKEN from target .env"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Notes (optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Frankfurt • API + Worker"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-sm font-semibold text-white"
              >
                Save Server
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmDelete)}
        title={`Remove "${confirmDelete?.name}"?`}
        description="This removes the server from your Hub fleet list. The remote VPS itself is not modified."
        confirmLabel="Remove"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (confirmDelete) {
            await fetch(`/api/servers?id=${confirmDelete.id}`, {
              method: "DELETE",
            });
            if (activeServerId === confirmDelete.id) {
              await handleSelect("local", "/servers");
            } else {
              await loadFleet();
            }
          }
          setConfirmDelete(null);
        }}
      />
    </OpsShell>
  );
}
