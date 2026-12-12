# ServerOps — Baremetal Linux VPS Control Plane

A full-stack Next.js (TypeScript) + PostgreSQL operations dashboard for managing a baremetal Linux VPS, protected by password authentication + Mailgun Email 2FA OTP.

## Features

- **Server Resources & Reboot** (`/`): Live CPU, per-core load, RAM/Swap, disk partitions, network I/O, historical CPU snapshots in PostgreSQL, and double-confirmed VPS reboot.
- **Systemctl** (`/systemctl`): List units, start/stop/restart/reload/enable/disable, inspect `systemctl status` & `journalctl` logs, and create/edit/delete custom `.service` unit files.
- **Nginx** (`/nginx`): Service status, `nginx -t` syntax check, reload/restart, virtual host editor, enable/disable/delete sites, and error/access log viewer.
- **UFW Firewall** (`/ufw`): Enable/disable/reload UFW and add, edit, or delete numbered firewall rules.
- **PM2** (`/pm2`): Monitor processes, start/stop/restart/delete/`pm2 save`, launch new processes, and tail logs.
- **PostgreSQL** (`/database`): Inspect DB sizes, active queries (`pg_stat_activity`), terminate PIDs, create/drop databases & roles, and reload/restart `postgresql`.
- **Mailgun 2FA Auth & Audit** (`/login`, `/users`, `/audit`): Password + 6-digit Mailgun Email OTP, PostgreSQL-backed sessions, user management, and immutable audit logs.

## Local Development

1. Copy `.env.example` to `.env.local` and set `DATABASE_URL` and `AUTH_SECRET`.
2. Start PostgreSQL and run:
   ```bash
   npm install
   npm run dev
   ```
3. In development without `MAILGUN_API_KEY`, the 6-digit 2FA OTP is printed to the server console.

## Baremetal Linux VPS Deployment

See the full step-by-step guide in [deploy/DEPLOYMENT.md](deploy/DEPLOYMENT.md) (covering prerequisites, PostgreSQL, `.env`, scoped `sudoers`, `systemd`, Nginx + Cloudflare Origin Server Certificates, UFW, and troubleshooting).

For **local/CGNAT servers without a public IP**, see [deploy/DEPLOYMENT_CLOUDFLARE_TUNNEL.md](deploy/DEPLOYMENT_CLOUDFLARE_TUNNEL.md) to expose and connect them via **Cloudflare Tunnel (`cloudflared`)** subdomains.

Quick start on your Ubuntu/Debian VPS (with Node.js 22+, PostgreSQL, Nginx, UFW, and PM2 installed):

```bash
sudo bash deploy/setup-vps.sh
```

Then configure `/opt/serverops/.env` with your `MAILGUN_API_KEY`, `MAILGUN_DOMAIN`, `MAILGUN_FROM`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`, and restart:

```bash
sudo systemctl restart serverops
```

Enable the Nginx reverse proxy (with Certbot HTTPS recommended):

```bash
sudo cp deploy/nginx-serverops.conf /etc/nginx/sites-available/serverops.conf
sudo ln -s /etc/nginx/sites-available/serverops.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```
