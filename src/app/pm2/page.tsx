"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import { OpsShell } from "@/components/OpsShell";
import { ConfirmModal } from "@/components/ConfirmModal";

interface Pm2Proc {
  pm_id: number;
  name: string;
  pid: number;
  status: string;
  cpu: number;
  memoryMb: number;
  restarts: number;
  uptimeMs: number;
  mode: string;
  instances: number;
  script: string;
  cwd: string;
}

export default function Pm2Page() {
  const [linux, setLinux] = useState(true);
  const [processes, setProcesses] = useState<Pm2Proc[]>([]);
  const [logsTarget, setLogsTarget] = useState<string | null>(null);
  const [logsText, setLogsText] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newScript, setNewScript] = useState("");
  const [newCwd, setNewCwd] = useState("");
  const [newInstances, setNewInstances] = useState(1);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const loadPm2 = useCallback(async () => {
    const res = await fetch("/api/pm2");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to load PM2");
      return;
    }
    setLinux(data.linux !== false);
    setProcesses(data.processes || []);
    if (data.available === false && data.error) {
      setError(data.error);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadPm2();
    }, 0);
    return () => clearTimeout(id);
  }, [loadPm2]);

  async function viewLogs(name: string) {
    setLogsTarget(name);
    const res = await fetch(`/api/pm2?logs=${encodeURIComponent(name)}`);
    const data = await res.json();
    if (res.ok) setLogsText(data.logs || "No logs.");
  }

  async function runAction(action: string, target?: string) {
    setError("");
    setMsg("");
    const res = await fetch("/api/pm2", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, target }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || `PM2 ${action} failed`);
      return;
    }
    setMsg(`PM2 "${action}" completed.`);
    await loadPm2();
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/pm2", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create",
        name: newName,
        script: newScript,
        cwd: newCwd,
        instances: newInstances,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to start PM2 process");
      return;
    }
    setCreateOpen(false);
    setNewName("");
    setNewScript("");
    setNewCwd("");
    setMsg(`Started PM2 process "${data.name}".`);
    await loadPm2();
  }

  return (
    <OpsShell
      title="PM2 Process Manager"
      subtitle="Monitor Node/daemon processes, restart, reload, view logs, and save dump"
      actions={
        <>
          <button
            onClick={loadPm2}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            onClick={() => runAction("save")}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Save className="h-3.5 w-3.5" />
            pm2 save
          </button>
          <button
            onClick={() => setCreateOpen(true)}
            className="flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            Start Process
          </button>
        </>
      }
    >
      {!linux && (
        <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Running on non-Linux dev host. PM2 controls activate on Linux VPS.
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

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden mb-6">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-900 border-b border-slate-800 text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">ID / Name</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">PID</th>
                <th className="px-4 py-3 font-medium">CPU / RAM</th>
                <th className="px-4 py-3 font-medium">Restarts</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {processes.map((p) => (
                <tr key={p.pm_id} className="hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <div className="font-mono font-semibold text-slate-100">
                      [{p.pm_id}] {p.name}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate max-w-xs">
                      {p.script}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        p.status === "online"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-red-500/15 text-red-300"
                      }`}
                    >
                      {p.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-300">{p.pid}</td>
                  <td className="px-4 py-3 font-mono text-slate-300">
                    {p.cpu}% / {p.memoryMb} MB
                  </td>
                  <td className="px-4 py-3 text-slate-300">{p.restarts}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                    <button
                      title="Logs"
                      onClick={() => viewLogs(p.name)}
                      className="rounded p-1.5 text-slate-300 hover:bg-slate-800"
                    >
                      <Terminal className="h-3.5 w-3.5" />
                    </button>
                    <button
                      title="Start"
                      onClick={() => runAction("start", p.name)}
                      className="rounded p-1.5 text-emerald-400 hover:bg-emerald-500/15"
                    >
                      <Play className="h-3.5 w-3.5" />
                    </button>
                    <button
                      title="Restart"
                      onClick={() => runAction("restart", p.name)}
                      className="rounded p-1.5 text-sky-400 hover:bg-sky-500/15"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      title="Stop"
                      onClick={() => runAction("stop", p.name)}
                      className="rounded p-1.5 text-amber-400 hover:bg-amber-500/15"
                    >
                      <Square className="h-3.5 w-3.5" />
                    </button>
                    <button
                      title="Delete"
                      onClick={() => setConfirmDelete(p.name)}
                      className="rounded p-1.5 text-red-400 hover:bg-red-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {processes.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No PM2 processes found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {logsTarget && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="font-mono text-xs font-semibold text-slate-200">
              PM2 Logs: {logsTarget}
            </span>
            <button
              onClick={() => viewLogs(logsTarget)}
              className="text-xs text-sky-400 hover:text-sky-300"
            >
              Refresh Logs
            </button>
          </div>
          <pre className="max-h-72 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-300 border border-slate-800">
            {logsText}
          </pre>
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-900 p-6 space-y-3"
          >
            <h3 className="text-lg font-semibold text-slate-100">
              Start New PM2 Process
            </h3>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Name</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="api-worker"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Script / Command
              </label>
              <input
                type="text"
                required
                value={newScript}
                onChange={(e) => setNewScript(e.target.value)}
                placeholder="/var/www/api/dist/index.js"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Working Directory (optional)
              </label>
              <input
                type="text"
                value={newCwd}
                onChange={(e) => setNewCwd(e.target.value)}
                placeholder="/var/www/api"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Instances
              </label>
              <input
                type="number"
                min={1}
                max={16}
                value={newInstances}
                onChange={(e) => setNewInstances(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-sm font-semibold text-white"
              >
                Start
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmDelete)}
        title={`Delete PM2 process "${confirmDelete}"?`}
        description="This stops and removes the process from PM2's process list."
        confirmLabel="Delete Process"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (confirmDelete) await runAction("delete", confirmDelete);
          setConfirmDelete(null);
        }}
      />
    </OpsShell>
  );
}
