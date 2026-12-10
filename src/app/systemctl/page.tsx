"use client";

import { useCallback, useEffect, useState } from "react";
import {
  FileCode2,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Square,
  Trash2,
} from "lucide-react";
import { OpsShell } from "@/components/OpsShell";
import { ConfirmModal } from "@/components/ConfirmModal";

interface SystemdUnit {
  unit: string;
  load: string;
  active: string;
  sub: string;
  description: string;
  unitFileState?: string;
}

const DEFAULT_UNIT_TEMPLATE = `[Unit]
Description=My Custom Service
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/var/www/app
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
`;

export default function SystemctlPage() {
  const [linux, setLinux] = useState(true);
  const [units, setUnits] = useState<SystemdUnit[]>([]);
  const [filter, setFilter] = useState("");
  const [selectedUnit, setSelectedUnit] = useState<string | null>(null);
  const [unitDetails, setUnitDetails] = useState<{
    statusOutput: string;
    logsOutput: string;
    unitFileContent: string;
  } | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editContent, setEditContent] = useState(DEFAULT_UNIT_TEMPLATE);
  const [editMode, setEditMode] = useState<"create" | "update">("create");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const loadUnits = useCallback(async () => {
    const res = await fetch("/api/systemctl");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to load units");
      return;
    }
    setLinux(data.linux !== false);
    setUnits(data.units || []);
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadUnits();
    }, 0);
    return () => clearTimeout(id);
  }, [loadUnits]);

  async function inspectUnit(unit: string) {
    setSelectedUnit(unit);
    setUnitDetails(null);
    const res = await fetch(`/api/systemctl?unit=${encodeURIComponent(unit)}`);
    const data = await res.json();
    if (res.ok) {
      setUnitDetails({
        statusOutput: data.statusOutput,
        logsOutput: data.logsOutput,
        unitFileContent: data.unitFileContent,
      });
    }
  }

  async function runAction(action: string, unit: string) {
    setError("");
    setMsg("");
    const res = await fetch("/api/systemctl", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, unit }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || `Failed to ${action} ${unit}`);
      return;
    }
    setMsg(`Executed "${action}" on ${unit}`);
    await loadUnits();
    if (selectedUnit === unit) {
      await inspectUnit(unit);
    }
  }

  async function handleSaveUnit() {
    setError("");
    setMsg("");
    const res = await fetch("/api/systemctl", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: editMode,
        unit: editName,
        content: editContent,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to save unit");
      return;
    }
    setEditorOpen(false);
    setMsg(`Saved systemd unit ${data.unit} and ran daemon-reload.`);
    await loadUnits();
  }

  const filtered = units.filter(
    (u) =>
      u.unit.toLowerCase().includes(filter.toLowerCase()) ||
      u.description.toLowerCase().includes(filter.toLowerCase())
  );

  return (
    <OpsShell
      title="Systemctl Services"
      subtitle="Monitor, control, edit, and inspect systemd units & journald logs"
      actions={
        <>
          <button
            onClick={loadUnits}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            onClick={() => {
              setEditMode("create");
              setEditName("");
              setEditContent(DEFAULT_UNIT_TEMPLATE);
              setEditorOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            New Unit
          </button>
        </>
      }
    >
      {!linux && (
        <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Running in non-Linux dev environment. Deploy on your Linux VPS to
          manage live systemd units.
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

      <div className="mb-4 relative max-w-md">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
        <input
          type="text"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter services by name or description..."
          className="w-full rounded-lg border border-slate-800 bg-slate-900 pl-9 pr-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
          <div className="overflow-x-auto max-h-[640px]">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-900 border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Unit</th>
                  <th className="px-4 py-3 font-medium">State</th>
                  <th className="px-4 py-3 font-medium">Boot</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filtered.map((u) => (
                  <tr
                    key={u.unit}
                    onClick={() => inspectUnit(u.unit)}
                    className={`cursor-pointer hover:bg-slate-800/40 ${
                      selectedUnit === u.unit ? "bg-sky-500/10" : ""
                    }`}
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-mono font-medium text-slate-100">
                        {u.unit}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate max-w-xs">
                        {u.description}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          u.active === "active"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : u.active === "failed"
                            ? "bg-red-500/15 text-red-300"
                            : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {u.active} ({u.sub})
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-400">
                      {u.unitFileState}
                    </td>
                    <td
                      className="px-4 py-2.5 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        <button
                          title="Start"
                          onClick={() => runAction("start", u.unit)}
                          className="rounded p-1.5 text-emerald-400 hover:bg-emerald-500/15"
                        >
                          <Play className="h-3.5 w-3.5" />
                        </button>
                        <button
                          title="Restart"
                          onClick={() => runAction("restart", u.unit)}
                          className="rounded p-1.5 text-sky-400 hover:bg-sky-500/15"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          title="Stop"
                          onClick={() => runAction("stop", u.unit)}
                          className="rounded p-1.5 text-amber-400 hover:bg-amber-500/15"
                        >
                          <Square className="h-3.5 w-3.5" />
                        </button>
                        <button
                          title="Delete custom unit"
                          onClick={() => setConfirmDelete(u.unit)}
                          className="rounded p-1.5 text-red-400 hover:bg-red-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      No systemd units found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Inspector Panel */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100 font-mono truncate">
              {selectedUnit || "Select a service"}
            </h2>
            {selectedUnit && unitDetails && (
              <div className="flex gap-1.5">
                <button
                  onClick={() => runAction("enable", selectedUnit)}
                  className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                >
                  Enable
                </button>
                <button
                  onClick={() => runAction("disable", selectedUnit)}
                  className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                >
                  Disable
                </button>
                <button
                  onClick={() => {
                    setEditMode("update");
                    setEditName(selectedUnit);
                    setEditContent(
                      unitDetails.unitFileContent || DEFAULT_UNIT_TEMPLATE
                    );
                    setEditorOpen(true);
                  }}
                  className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-sky-300 hover:bg-slate-700"
                >
                  <FileCode2 className="h-3 w-3" />
                  Edit
                </button>
              </div>
            )}
          </div>

          {unitDetails ? (
            <>
              <div>
                <div className="text-[11px] font-medium text-slate-400 mb-1">
                  Status
                </div>
                <pre className="max-h-44 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-300 border border-slate-800">
                  {unitDetails.statusOutput}
                </pre>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-400 mb-1">
                  Journald Logs (last 100 lines)
                </div>
                <pre className="max-h-64 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-300 border border-slate-800">
                  {unitDetails.logsOutput || "No logs available."}
                </pre>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500">
              Click any service row to view status, unit file, and journald
              logs.
            </div>
          )}
        </div>
      </div>

      {/* Unit Editor Modal */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-slate-800 bg-slate-900 p-6">
            <h3 className="text-lg font-semibold text-slate-100 mb-4">
              {editMode === "create"
                ? "Create Systemd Service Unit"
                : `Edit ${editName}`}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Unit Name (e.g. my-app.service)
                </label>
                <input
                  type="text"
                  disabled={editMode === "update"}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="my-app.service"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Unit File Content
                </label>
                <textarea
                  rows={14}
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setEditorOpen(false)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveUnit}
                className="rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-sm font-semibold text-white"
              >
                Save & Reload Daemon
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmDelete)}
        title={`Delete ${confirmDelete}?`}
        description="This will stop, disable, and delete the unit file from /etc/systemd/system and run daemon-reload."
        confirmLabel="Delete Unit"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (confirmDelete) await runAction("delete", confirmDelete);
          setConfirmDelete(null);
        }}
      />
    </OpsShell>
  );
}
