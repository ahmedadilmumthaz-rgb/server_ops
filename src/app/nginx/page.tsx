"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  FileText,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Trash2,
  XCircle,
} from "lucide-react";
import { OpsShell } from "@/components/OpsShell";
import { ConfirmModal } from "@/components/ConfirmModal";

interface NginxSite {
  name: string;
  enabled: boolean;
}

const DEFAULT_NGINX_SITE = `server {
    listen 80;
    server_name example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
`;

export default function NginxPage() {
  const [linux, setLinux] = useState(true);
  const [active, setActive] = useState(false);
  const [version, setVersion] = useState("");
  const [configTestOk, setConfigTestOk] = useState(false);
  const [configTestOutput, setConfigTestOutput] = useState("");
  const [sites, setSites] = useState<NginxSite[]>([]);
  const [selectedSite, setSelectedSite] = useState<string | null>(null);
  const [siteContent, setSiteContent] = useState("");
  const [newSiteModal, setNewSiteModal] = useState(false);
  const [newSiteName, setNewSiteName] = useState("");
  const [logs, setLogs] = useState<{ errorLog: string; accessLog: string } | null>(
    null
  );
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const loadNginx = useCallback(async () => {
    const res = await fetch("/api/nginx");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to load nginx");
      return;
    }
    setLinux(data.linux !== false);
    setActive(Boolean(data.active));
    setVersion(data.version || "");
    setConfigTestOk(Boolean(data.configTestOk));
    setConfigTestOutput(data.configTestOutput || "");
    setSites(data.sites || []);
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadNginx();
    }, 0);
    return () => clearTimeout(id);
  }, [loadNginx]);

  async function openSite(name: string) {
    setSelectedSite(name);
    setLogs(null);
    const res = await fetch(`/api/nginx?site=${encodeURIComponent(name)}`);
    const data = await res.json();
    if (res.ok) {
      setSiteContent(data.content || "");
    } else {
      setError(data.error || "Failed to read site config");
    }
  }

  async function loadLogs() {
    setSelectedSite(null);
    const res = await fetch("/api/nginx?logs=true");
    const data = await res.json();
    if (res.ok) {
      setLogs({ errorLog: data.errorLog, accessLog: data.accessLog });
    }
  }

  async function runAction(action: string, site?: string, content?: string) {
    setError("");
    setMsg("");
    const res = await fetch("/api/nginx", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, site, content }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || `Failed to ${action}`);
      return;
    }
    setMsg(
      action === "test"
        ? `nginx -t: ${data.output}`
        : `Nginx "${action}" completed.`
    );
    await loadNginx();
  }

  return (
    <OpsShell
      title="Nginx Web Server"
      subtitle={version || "Manage virtual hosts, config syntax, reloads, and logs"}
      actions={
        <>
          <button
            onClick={loadLogs}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <FileText className="h-3.5 w-3.5" />
            Logs
          </button>
          <button
            onClick={() => runAction("test")}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            Test Config (nginx -t)
          </button>
          <button
            onClick={() => runAction("reload")}
            className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reload
          </button>
          <button
            onClick={() => runAction("restart")}
            className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
          >
            <RotateCw className="h-3.5 w-3.5" />
            Restart
          </button>
          <button
            onClick={() => {
              setNewSiteName("");
              setNewSiteModal(true);
            }}
            className="flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            New Site
          </button>
        </>
      }
    >
      {!linux && (
        <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Running on non-Linux dev host. Nginx controls activate on Linux VPS.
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

      {linux && (
        <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 flex items-center justify-between">
            <span className="text-sm text-slate-300">Nginx Service</span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                active
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-red-500/15 text-red-300"
              }`}
            >
              {active ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <XCircle className="h-3.5 w-3.5" />
              )}
              {active ? "Active" : "Inactive"}
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-slate-300">Syntax Check</span>
              <span
                className={`text-xs font-semibold ${
                  configTestOk ? "text-emerald-400" : "text-red-400"
                }`}
              >
                {configTestOk ? "OK" : "Error"}
              </span>
            </div>
            {configTestOutput && (
              <pre className="mt-2 text-[11px] font-mono text-slate-400 truncate">
                {configTestOutput}
              </pre>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
          <div className="border-b border-slate-800 px-4 py-3 text-xs font-semibold text-slate-300 uppercase tracking-wider">
            Sites Available ({sites.length})
          </div>
          <div className="divide-y divide-slate-800/60">
            {sites.map((s) => (
              <div
                key={s.name}
                onClick={() => openSite(s.name)}
                className={`flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-slate-800/40 ${
                  selectedSite === s.name ? "bg-sky-500/10" : ""
                }`}
              >
                <div>
                  <div className="font-mono text-sm text-slate-100">{s.name}</div>
                  <span
                    className={`text-[11px] ${
                      s.enabled ? "text-emerald-400" : "text-slate-500"
                    }`}
                  >
                    {s.enabled ? "enabled" : "disabled"}
                  </span>
                </div>
                <div
                  className="flex items-center gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    onClick={() =>
                      runAction(s.enabled ? "disable" : "enable", s.name)
                    }
                    className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                  >
                    {s.enabled ? "Disable" : "Enable"}
                  </button>
                  <button
                    onClick={() => setConfirmDelete(s.name)}
                    className="rounded p-1 text-red-400 hover:bg-red-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {sites.length === 0 && (
              <div className="p-6 text-center text-xs text-slate-500">
                No sites found in sites-available.
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          {selectedSite ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-sm font-semibold text-slate-100">
                  {selectedSite}
                </span>
                <button
                  onClick={() => runAction("save", selectedSite, siteContent)}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Config
                </button>
              </div>
              <textarea
                rows={20}
                value={siteContent}
                onChange={(e) => setSiteContent(e.target.value)}
                className="w-full rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
              />
            </div>
          ) : logs ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-xs font-semibold text-slate-300 mb-1">
                  error.log (last 100 lines)
                </h3>
                <pre className="max-h-60 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-red-200/80 border border-slate-800">
                  {logs.errorLog || "Empty"}
                </pre>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-slate-300 mb-1">
                  access.log (last 100 lines)
                </h3>
                <pre className="max-h-60 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-300 border border-slate-800">
                  {logs.accessLog || "Empty"}
                </pre>
              </div>
            </div>
          ) : (
            <div className="py-16 text-center text-xs text-slate-500">
              Select a site on the left to edit its Nginx configuration, or
              click Logs to inspect error/access logs.
            </div>
          )}
        </div>
      </div>

      {newSiteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-900 p-6">
            <h3 className="text-lg font-semibold text-slate-100 mb-3">
              Create Nginx Site
            </h3>
            <input
              type="text"
              value={newSiteName}
              onChange={(e) => setNewSiteName(e.target.value)}
              placeholder="myapp.conf"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 mb-4"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setNewSiteModal(false)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  await runAction("save", newSiteName, DEFAULT_NGINX_SITE);
                  setNewSiteModal(false);
                  await openSite(newSiteName);
                }}
                className="rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-sm font-semibold text-white"
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmDelete)}
        title={`Delete site "${confirmDelete}"?`}
        description="This removes the symlink from sites-enabled, deletes the config from sites-available, and reloads Nginx."
        confirmLabel="Delete Site"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (confirmDelete) await runAction("delete", confirmDelete);
          if (selectedSite === confirmDelete) setSelectedSite(null);
          setConfirmDelete(null);
        }}
      />
    </OpsShell>
  );
}
