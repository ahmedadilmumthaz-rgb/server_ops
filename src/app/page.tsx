"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Cpu,
  HardDrive,
  MemoryStick,
  Network,
  Power,
  RefreshCw,
} from "lucide-react";
import { OpsShell } from "@/components/OpsShell";
import { ConfirmModal } from "@/components/ConfirmModal";

interface MetricsPayload {
  platform: string;
  hostname: string;
  os: string;
  kernel: string;
  arch: string;
  uptimeSeconds: number;
  cpu: {
    brand: string;
    cores: number;
    physicalCores: number;
    usagePercent: number;
    perCore: number[];
    loadAvg: number[];
  };
  memory: {
    totalMb: number;
    usedMb: number;
    freeMb: number;
    usedPercent: number;
    swapTotalMb: number;
    swapUsedMb: number;
  };
  disks: Array<{
    fs: string;
    mount: string;
    type: string;
    totalGb: number;
    usedGb: number;
    usePercent: number;
  }>;
  network: Array<{
    iface: string;
    operstate: string;
    rxBytes: number;
    txBytes: number;
    rxSec: number;
    txSec: number;
  }>;
  history: Array<{
    cpu_percent: number;
    mem_used_mb: number;
    mem_total_mb: number;
    load_avg_1m: number;
    created_at: string;
  }>;
}

function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${d}d ${h}h ${m}m`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export default function OverviewPage() {
  const [metrics, setMetrics] = useState<MetricsPayload | null>(null);
  const [error, setError] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [rebootOpen, setRebootOpen] = useState(false);
  const [rebootMsg, setRebootMsg] = useState("");

  const fetchMetrics = useCallback(async () => {
    try {
      const res = await fetch("/api/system/metrics");
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to load metrics");
        return;
      }
      setMetrics(data);
      setError("");
    } catch {
      setError("Failed to fetch system metrics");
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void fetchMetrics();
    }, 0);
    return () => clearTimeout(id);
  }, [fetchMetrics]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(fetchMetrics, 5000);
    return () => clearInterval(id);
  }, [autoRefresh, fetchMetrics]);

  async function handleReboot() {
    const res = await fetch("/api/system/reboot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: "REBOOT" }),
    });
    const data = await res.json();
    setRebootOpen(false);
    if (!res.ok) {
      setError(data.error || "Reboot failed");
    } else {
      setRebootMsg(data.message || "Reboot initiated.");
    }
  }

  return (
    <OpsShell
      title="Server Overview"
      subtitle={
        metrics
          ? `${metrics.hostname} • ${metrics.os} (${metrics.kernel}) • Uptime ${formatUptime(metrics.uptimeSeconds)}`
          : "Loading host telemetry..."
      }
      actions={
        <>
          <button
            onClick={() => setAutoRefresh((v) => !v)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              autoRefresh
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-slate-700 text-slate-400 hover:text-slate-200"
            }`}
          >
            {autoRefresh ? "Live (5s)" : "Paused"}
          </button>
          <button
            onClick={fetchMetrics}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            onClick={() => setRebootOpen(true)}
            className="flex items-center gap-1.5 rounded-lg bg-red-600/90 hover:bg-red-500 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Power className="h-3.5 w-3.5" />
            Reboot VPS
          </button>
        </>
      }
    >
      {error && (
        <div className="mb-4 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}
      {rebootMsg && (
        <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          {rebootMsg}
        </div>
      )}

      {metrics && (
        <div className="space-y-6">
          {/* Top KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
                <span>CPU Usage</span>
                <Cpu className="h-4 w-4 text-sky-400" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-100">
                {metrics.cpu.usagePercent}%
              </div>
              <div className="mt-2 h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{ width: `${Math.min(100, metrics.cpu.usagePercent)}%` }}
                />
              </div>
              <div className="mt-2 text-[11px] text-slate-400 truncate">
                {metrics.cpu.cores} cores • Load{" "}
                {metrics.cpu.loadAvg.join(" / ")}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
                <span>Memory (RAM)</span>
                <MemoryStick className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-100">
                {metrics.memory.usedPercent}%
              </div>
              <div className="mt-2 h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{
                    width: `${Math.min(100, metrics.memory.usedPercent)}%`,
                  }}
                />
              </div>
              <div className="mt-2 text-[11px] text-slate-400">
                {(metrics.memory.usedMb / 1024).toFixed(1)} GB /{" "}
                {(metrics.memory.totalMb / 1024).toFixed(1)} GB (Swap{" "}
                {metrics.memory.swapUsedMb}/{metrics.memory.swapTotalMb} MB)
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
                <span>Primary Disk</span>
                <HardDrive className="h-4 w-4 text-amber-400" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-100">
                {metrics.disks[0]?.usePercent ?? 0}%
              </div>
              <div className="mt-2 h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all"
                  style={{
                    width: `${Math.min(100, metrics.disks[0]?.usePercent ?? 0)}%`,
                  }}
                />
              </div>
              <div className="mt-2 text-[11px] text-slate-400">
                {metrics.disks[0]?.usedGb ?? 0} GB /{" "}
                {metrics.disks[0]?.totalGb ?? 0} GB ({metrics.disks[0]?.mount})
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
                <span>Network Interfaces</span>
                <Network className="h-4 w-4 text-purple-400" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-100">
                {metrics.network.length}
              </div>
              <div className="mt-2 text-[11px] text-slate-400 space-y-0.5">
                {metrics.network.slice(0, 2).map((n) => (
                  <div key={n.iface} className="truncate">
                    <span className="font-mono text-slate-300">{n.iface}</span>: ↓
                    {formatBytes(n.rxBytes)} / ↑{formatBytes(n.txBytes)}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Historical CPU Chart (from Postgres metric_snapshots) */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  CPU Utilization History
                </h2>
                <p className="text-xs text-slate-400">
                  Stored in PostgreSQL ({metrics.history.length} snapshots)
                </p>
              </div>
            </div>
            {metrics.history.length > 1 ? (
              <div className="h-36 flex items-end gap-1.5">
                {metrics.history.map((pt, i) => (
                  <div
                    key={i}
                    title={`${pt.cpu_percent}% @ ${new Date(pt.created_at).toLocaleTimeString()}`}
                    className="flex-1 bg-sky-500/30 hover:bg-sky-400/60 rounded-t transition-all min-w-[4px]"
                    style={{
                      height: `${Math.max(4, Math.min(100, pt.cpu_percent))}%`,
                    }}
                  />
                ))}
              </div>
            ) : (
              <div className="h-24 flex items-center justify-center text-xs text-slate-500">
                Collecting metric snapshots...
              </div>
            )}
          </div>

          {/* Disks & Per-Core Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <h2 className="text-sm font-semibold text-slate-100 mb-3">
                Storage Partitions
              </h2>
              <div className="space-y-3">
                {metrics.disks.map((d) => (
                  <div
                    key={`${d.fs}-${d.mount}`}
                    className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-3"
                  >
                    <div className="flex justify-between text-xs mb-1.5">
                      <span className="font-mono text-slate-200">
                        {d.mount}{" "}
                        <span className="text-slate-500">({d.fs})</span>
                      </span>
                      <span className="text-slate-300">
                        {d.usedGb} / {d.totalGb} GB ({d.usePercent}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-amber-500"
                        style={{ width: `${Math.min(100, d.usePercent)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <h2 className="text-sm font-semibold text-slate-100 mb-3">
                Per-Core Load ({metrics.cpu.brand})
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {metrics.cpu.perCore.map((val, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-2.5"
                  >
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>Core {idx}</span>
                      <span className="font-mono text-slate-200">{val}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-sky-500"
                        style={{ width: `${Math.min(100, val)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={rebootOpen}
        title="Reboot Baremetal Server"
        description="This will immediately issue `systemctl reboot` on the host VPS. All active SSH, Nginx, PM2, and PostgreSQL connections will drop until the server finishes booting."
        confirmLabel="Reboot Now"
        requireTyped="REBOOT"
        onCancel={() => setRebootOpen(false)}
        onConfirm={handleReboot}
      />
    </OpsShell>
  );
}
