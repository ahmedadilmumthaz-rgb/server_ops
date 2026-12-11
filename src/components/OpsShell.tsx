"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  Cpu,
  Database,
  FileText,
  Globe,
  HardDrive,
  KeyRound,
  LogOut,
  Menu,
  Server,
  Shield,
  Terminal,
  Users,
  X,
} from "lucide-react";

interface SessionUser {
  id: number;
  email: string;
  name: string;
  role: "admin" | "operator";
}

interface ServerOption {
  id: string;
  name: string;
  baseUrl: string;
  isLocal: boolean;
  isActive: boolean;
}

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: Activity },
  { href: "/servers", label: "Fleet Servers", icon: HardDrive },
  { href: "/systemctl", label: "Systemctl", icon: Server },
  { href: "/nginx", label: "Nginx", icon: Globe },
  { href: "/ufw", label: "UFW Firewall", icon: Shield },
  { href: "/pm2", label: "PM2 Processes", icon: Cpu },
  { href: "/database", label: "PostgreSQL", icon: Database },
  { href: "/users", label: "Users", icon: Users, adminOnly: true },
  { href: "/security", label: "Security / 2FA", icon: KeyRound },
  { href: "/audit", label: "Audit Logs", icon: FileText },
];

export function OpsShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [servers, setServers] = useState<ServerOption[]>([]);
  const [activeServerId, setActiveServerId] = useState<string>("local");
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user) setUser(d.user);
      })
      .catch(() => {});

    fetch("/api/servers")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.servers) setServers(d.servers);
        if (d?.activeServerId) setActiveServerId(d.activeServerId);
      })
      .catch(() => {});
  }, []);

  async function handleSelectServer(serverId: string) {
    setActiveServerId(serverId);
    await fetch("/api/servers/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serverId }),
    });
    window.location.reload();
  }

  const activeServer = servers.find((s) => s.id === activeServerId);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <div className="flex items-center gap-2.5 px-2 py-3 mb-4 border-b border-slate-800/80">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400 border border-sky-500/30">
            <Terminal className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-slate-100">
              ServerOps
            </div>
            <div className="text-[11px] text-slate-400">Multi-VPS Hub</div>
          </div>
        </div>

        {servers.length > 0 && (
          <div className="mb-4">
            <label className="block px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Target Server
            </label>
            <select
              value={activeServerId}
              onChange={(e) => handleSelectServer(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs font-medium text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              {servers
                .filter((s) => s.isActive || s.id === activeServerId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </div>
        )}

        <nav className="space-y-1">
          {NAV_ITEMS.filter(
            (item) => !item.adminOnly || user?.role === "admin"
          ).map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active
                    ? "bg-sky-500/15 text-sky-400 border border-sky-500/25"
                    : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-100"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-800/80 pt-4">
        {user && (
          <div className="mb-3 px-2">
            <div className="text-xs font-medium text-slate-200 truncate">
              {user.name}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {user.email}
            </div>
            <span className="mt-1 inline-block rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sky-400">
              {user.role}
            </span>
          </div>
        )}
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-400 hover:bg-red-500/10 hover:text-red-400 transition"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 border-r border-slate-800/80 bg-slate-900/50">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-64 bg-slate-900 border-r border-slate-800">
            <div className="flex justify-end p-2">
              <button
                onClick={() => setMobileOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {sidebarContent}
          </div>
          <div
            className="flex-1 bg-black/60"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md px-6 py-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg border border-slate-800 p-2 text-slate-400 hover:text-slate-100"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight text-slate-100">
                  {title}
                </h1>
                {activeServer && !activeServer.isLocal && (
                  <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-300">
                    Remote: {activeServer.name}
                  </span>
                )}
              </div>
              {subtitle && (
                <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>
              )}
            </div>
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
