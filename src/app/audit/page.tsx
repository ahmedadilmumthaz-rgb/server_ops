"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { OpsShell } from "@/components/OpsShell";

interface AuditRow {
  id: number;
  user_email: string | null;
  category: string;
  action: string;
  target: string | null;
  status: "success" | "failure";
  error_message: string | null;
  ip_address: string | null;
  created_at: string;
}

export default function AuditPage() {
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [category, setCategory] = useState("");

  const loadLogs = useCallback(async () => {
    const qs = category ? `?category=${encodeURIComponent(category)}` : "";
    const res = await fetch(`/api/audit${qs}`);
    const data = await res.json();
    if (res.ok) setLogs(data.logs || []);
  }, [category]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadLogs();
    }, 0);
    return () => clearTimeout(id);
  }, [loadLogs]);

  return (
    <OpsShell
      title="Audit Logs"
      subtitle="PostgreSQL-backed immutable record of authentication and system operations"
      actions={
        <>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="">All Categories</option>
            <option value="auth">Auth</option>
            <option value="system">System</option>
            <option value="systemctl">Systemctl</option>
            <option value="nginx">Nginx</option>
            <option value="ufw">UFW</option>
            <option value="pm2">PM2</option>
            <option value="database">Database</option>
            <option value="users">Users</option>
          </select>
          <button
            onClick={loadLogs}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </>
      }
    >
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-900 border-b border-slate-800 text-slate-400">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {logs.map((l) => (
                <tr key={l.id} className="hover:bg-slate-800/40">
                  <td className="px-4 py-2.5 text-slate-400 whitespace-nowrap">
                    {new Date(l.created_at).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 text-slate-200">
                    {l.user_email || "-"}
                  </td>
                  <td className="px-4 py-2.5 uppercase font-semibold text-sky-400">
                    {l.category}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-100">
                    {l.action}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-300">
                    {l.target || "-"}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        l.status === "success"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-red-500/15 text-red-300"
                      }`}
                    >
                      {l.status}
                    </span>
                    {l.error_message && (
                      <div className="text-[11px] text-red-300 mt-0.5">
                        {l.error_message}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-400">
                    {l.ip_address || "-"}
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No audit log entries yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </OpsShell>
  );
}
