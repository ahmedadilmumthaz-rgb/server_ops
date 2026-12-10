"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw, RotateCw, Trash2, XCircle } from "lucide-react";
import { OpsShell } from "@/components/OpsShell";
import { ConfirmModal } from "@/components/ConfirmModal";

interface DbPayload {
  version: string;
  currentDatabase: string;
  databases: Array<{ name: string; owner: string; size_pretty: string }>;
  activity: Array<{
    pid: number;
    datname: string | null;
    usename: string | null;
    client_addr: string | null;
    state: string | null;
    query: string | null;
  }>;
  roles: Array<{
    rolname: string;
    rolsuper: boolean;
    rolcanlogin: boolean;
    rolcreatedb: boolean;
  }>;
  tables: Array<{
    table_name: string;
    row_estimate: number;
    total_size: string;
  }>;
}

export default function DatabasePage() {
  const [data, setData] = useState<DbPayload | null>(null);
  const [newDbName, setNewDbName] = useState("");
  const [newRoleName, setNewRoleName] = useState("");
  const [newRolePwd, setNewRolePwd] = useState("");
  const [confirmDrop, setConfirmDrop] = useState<{
    type: "db" | "role";
    name: string;
  } | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const loadDb = useCallback(async () => {
    const res = await fetch("/api/database");
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Failed to load PostgreSQL metrics");
      return;
    }
    setData(json);
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadDb();
    }, 0);
    return () => clearTimeout(id);
  }, [loadDb]);

  async function postDb(payload: Record<string, unknown>) {
    setError("");
    setMsg("");
    const res = await fetch("/api/database", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Database operation failed");
      return false;
    }
    setMsg(`Action "${payload.action}" completed.`);
    await loadDb();
    return true;
  }

  async function handleCreateDb(e: FormEvent) {
    e.preventDefault();
    if (await postDb({ action: "create_db", name: newDbName })) {
      setNewDbName("");
    }
  }

  async function handleCreateRole(e: FormEvent) {
    e.preventDefault();
    if (
      await postDb({
        action: "create_role",
        name: newRoleName,
        password: newRolePwd,
        canLogin: true,
      })
    ) {
      setNewRoleName("");
      setNewRolePwd("");
    }
  }

  return (
    <OpsShell
      title="PostgreSQL Database"
      subtitle={data?.version || "Monitor databases, roles, connections, and service"}
      actions={
        <>
          <button
            onClick={loadDb}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            onClick={() => postDb({ action: "reload_service" })}
            className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
          >
            Reload Service
          </button>
          <button
            onClick={() => postDb({ action: "restart_service" })}
            className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
          >
            <RotateCw className="h-3.5 w-3.5" />
            Restart Service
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

      {data && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Databases */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <h2 className="text-sm font-semibold text-slate-100 mb-3">
                Databases ({data.databases.length})
              </h2>
              <form onSubmit={handleCreateDb} className="flex gap-2 mb-4">
                <input
                  type="text"
                  required
                  value={newDbName}
                  onChange={(e) => setNewDbName(e.target.value)}
                  placeholder="new_database_name"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-mono text-slate-100"
                />
                <button
                  type="submit"
                  className="flex items-center gap-1 rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create DB
                </button>
              </form>
              <div className="divide-y divide-slate-800/60 text-xs">
                {data.databases.map((db) => (
                  <div
                    key={db.name}
                    className="flex items-center justify-between py-2.5"
                  >
                    <div>
                      <span className="font-mono font-medium text-slate-100">
                        {db.name}
                      </span>
                      <span className="ml-2 text-slate-500">
                        owner: {db.owner}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-slate-300">{db.size_pretty}</span>
                      {!["postgres", "template0", "template1"].includes(
                        db.name
                      ) && (
                        <button
                          onClick={() =>
                            setConfirmDrop({ type: "db", name: db.name })
                          }
                          className="text-red-400 hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Roles */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <h2 className="text-sm font-semibold text-slate-100 mb-3">
                Database Roles ({data.roles.length})
              </h2>
              <form onSubmit={handleCreateRole} className="flex gap-2 mb-4">
                <input
                  type="text"
                  required
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  placeholder="role_name"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-mono text-slate-100"
                />
                <input
                  type="password"
                  value={newRolePwd}
                  onChange={(e) => setNewRolePwd(e.target.value)}
                  placeholder="password"
                  className="w-36 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="submit"
                  className="flex items-center gap-1 rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Role
                </button>
              </form>
              <div className="divide-y divide-slate-800/60 text-xs max-h-60 overflow-y-auto">
                {data.roles.map((r) => (
                  <div
                    key={r.rolname}
                    className="flex items-center justify-between py-2"
                  >
                    <div>
                      <span className="font-mono text-slate-100">
                        {r.rolname}
                      </span>
                      <span className="ml-2 text-[11px] text-slate-500">
                        {r.rolsuper ? "superuser" : r.rolcanlogin ? "login" : "nologin"}
                      </span>
                    </div>
                    {r.rolname !== "postgres" && (
                      <button
                        onClick={() =>
                          setConfirmDrop({ type: "role", name: r.rolname })
                        }
                        className="text-red-400 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Active Connections */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
            <div className="border-b border-slate-800 px-4 py-3 text-xs font-semibold text-slate-300 uppercase tracking-wider">
              Active Connections & Queries ({data.activity.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-900 border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">PID</th>
                    <th className="px-4 py-2.5">DB / User</th>
                    <th className="px-4 py-2.5">State</th>
                    <th className="px-4 py-2.5">Query</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {data.activity.map((a) => (
                    <tr key={a.pid} className="hover:bg-slate-800/40">
                      <td className="px-4 py-2 font-mono text-slate-300">
                        {a.pid}
                      </td>
                      <td className="px-4 py-2 font-mono text-slate-200">
                        {a.datname || "-"} / {a.usename || "-"}
                      </td>
                      <td className="px-4 py-2 text-slate-300">
                        {a.state || "-"}
                      </td>
                      <td className="px-4 py-2 font-mono text-[11px] text-slate-400 max-w-md truncate">
                        {a.query || "-"}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <button
                          title="Terminate PID"
                          onClick={() =>
                            postDb({ action: "terminate_pid", pid: a.pid })
                          }
                          className="text-red-400 hover:text-red-300"
                        >
                          <XCircle className="h-4 w-4 inline" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Current DB Tables */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <h2 className="text-sm font-semibold text-slate-100 mb-3">
              Tables in {data.currentDatabase}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              {data.tables.map((t) => (
                <div
                  key={t.table_name}
                  className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 flex justify-between"
                >
                  <span className="font-mono text-slate-200">
                    {t.table_name}
                  </span>
                  <span className="text-slate-400">
                    ~{t.row_estimate} rows ({t.total_size})
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmDrop)}
        title={`Drop ${confirmDrop?.type === "db" ? "Database" : "Role"} "${confirmDrop?.name}"?`}
        description="This action is permanent and cannot be undone."
        confirmLabel="Drop Permanently"
        onCancel={() => setConfirmDrop(null)}
        onConfirm={async () => {
          if (confirmDrop) {
            await postDb({
              action: confirmDrop.type === "db" ? "drop_db" : "drop_role",
              name: confirmDrop.name,
            });
          }
          setConfirmDrop(null);
        }}
      />
    </OpsShell>
  );
}
