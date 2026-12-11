import os from "node:os";
import { NextRequest, NextResponse } from "next/server";
import si from "systeminformation";
import { requireAuth } from "@/lib/auth/session";
import { query } from "@/lib/db/pool";
import { proxyToRemoteIfSelected } from "@/lib/ops/hubProxy";

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  const proxied = await proxyToRemoteIfSelected(req);
  if (proxied) return proxied;

  try {
    const [cpuLoad, mem, fsSize, osInfo, netStats, cpuInfo] = await Promise.all([
      si.currentLoad(),
      si.mem(),
      si.fsSize(),
      si.osInfo(),
      si.networkStats(),
      si.cpu(),
    ]);

    const loadAvg = os.loadavg();
    const totalMemMb = Math.round(mem.total / (1024 * 1024));
    const usedMemMb = Math.round(mem.active / (1024 * 1024));
    const totalDiskGb = Number(
      (
        fsSize.reduce((acc, d) => acc + (d.size || 0), 0) /
        (1024 * 1024 * 1024)
      ).toFixed(1)
    );
    const usedDiskGb = Number(
      (
        fsSize.reduce((acc, d) => acc + (d.used || 0), 0) /
        (1024 * 1024 * 1024)
      ).toFixed(1)
    );

    const cpuPercent = Number(cpuLoad.currentLoad.toFixed(1));
    const load1m = Number((loadAvg[0] ?? 0).toFixed(2));

    // Persist snapshot at most once every 30 seconds
    const lastSnap = await query<{ created_at: Date }>(
      "SELECT created_at FROM metric_snapshots ORDER BY created_at DESC LIMIT 1"
    );
    const lastTs = lastSnap.rows[0]?.created_at
      ? new Date(lastSnap.rows[0].created_at).getTime()
      : 0;
    if (Date.now() - lastTs > 30_000) {
      await query(
        `INSERT INTO metric_snapshots
           (cpu_percent, mem_used_mb, mem_total_mb, disk_used_gb, disk_total_gb, load_avg_1m)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [cpuPercent, usedMemMb, totalMemMb, usedDiskGb, totalDiskGb, load1m]
      );
    }

    const historyRes = await query<{
      cpu_percent: number;
      mem_used_mb: number;
      mem_total_mb: number;
      load_avg_1m: number;
      created_at: Date;
    }>(
      `SELECT cpu_percent, mem_used_mb, mem_total_mb, load_avg_1m, created_at
       FROM metric_snapshots
       ORDER BY created_at DESC
       LIMIT 36`
    );

    return NextResponse.json({
      platform: os.platform(),
      hostname: osInfo.hostname || os.hostname(),
      os: `${osInfo.distro} ${osInfo.release}`.trim(),
      kernel: osInfo.kernel,
      arch: osInfo.arch,
      uptimeSeconds: os.uptime(),
      cpu: {
        brand: `${cpuInfo.manufacturer} ${cpuInfo.brand}`.trim(),
        cores: cpuInfo.cores,
        physicalCores: cpuInfo.physicalCores,
        usagePercent: cpuPercent,
        perCore: cpuLoad.cpus.map((c) => Number(c.load.toFixed(1))),
        loadAvg: loadAvg.map((v) => Number(v.toFixed(2))),
      },
      memory: {
        totalMb: totalMemMb,
        usedMb: usedMemMb,
        freeMb: Math.max(0, totalMemMb - usedMemMb),
        usedPercent:
          totalMemMb > 0 ? Number(((usedMemMb / totalMemMb) * 100).toFixed(1)) : 0,
        swapTotalMb: Math.round(mem.swaptotal / (1024 * 1024)),
        swapUsedMb: Math.round(mem.swapused / (1024 * 1024)),
      },
      disks: fsSize.map((d) => ({
        fs: d.fs,
        mount: d.mount,
        type: d.type,
        totalGb: Number((d.size / (1024 * 1024 * 1024)).toFixed(1)),
        usedGb: Number((d.used / (1024 * 1024 * 1024)).toFixed(1)),
        usePercent: Number((d.use || 0).toFixed(1)),
      })),
      network: netStats.map((n) => ({
        iface: n.iface,
        operstate: n.operstate,
        rxBytes: n.rx_bytes,
        txBytes: n.tx_bytes,
        rxSec: n.rx_sec ?? 0,
        txSec: n.tx_sec ?? 0,
      })),
      history: historyRes.rows.reverse(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to collect metrics" },
      { status: 500 }
    );
  }
}
