# Baremetal Linux VPS Deployment Guide

This guide walks through deploying **ServerOps** on a fresh Ubuntu (22.04 / 24.04) or Debian (12) baremetal VPS with PostgreSQL, Nginx, UFW, PM2, systemd, and HTTPS via **Cloudflare Origin Server Certificates** (Full Strict SSL).

---

## 1. Prerequisites on the VPS

SSH into your VPS as `root` (or a sudo-enabled user) and install the required system packages:

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git rsync openssl postgresql postgresql-contrib nginx ufw
```

Install **Node.js 22+ (or 24)** and **PM2**:

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2
```

Verify versions:

```bash
node -v
npm -v
psql --version
nginx -v
pm2 -v
```

---

## 2. Upload or Clone the Repository

On your VPS, place the repository in a staging directory (for example `/root/serverops-src` or `/tmp/serverops-src`), or clone it from your Git remote:

```bash
git clone <your-repo-url> /tmp/serverops-src
cd /tmp/serverops-src
```

---

## 3. Automated Bootstrap (Recommended)

Run the included bootstrap script:

```bash
sudo bash deploy/setup-vps.sh
```

What `deploy/setup-vps.sh` does:
1. Creates a dedicated `serverops` system user.
2. Syncs the application to `/opt/serverops`.
3. Creates the `serverops` PostgreSQL role and `serverops` database with a generated password.
4. Generates `/opt/serverops/.env` with `DATABASE_URL` and a random 64-char `AUTH_SECRET`.
5. Runs `npm ci` and `npm run build` as `serverops`.
6. Installs `/etc/sudoers.d/serverops` (`0440`) and validates it with `visudo -cf`.
7. Installs and enables `/etc/systemd/system/serverops.service`.

Skip to **Section 5** to configure Mailgun & Admin credentials in `.env`.

---

## 4. Manual Setup (Alternative)

If you prefer to configure each component manually:

### 4.1 Create System User & App Directory

```bash
sudo useradd --system --create-home --shell /bin/bash serverops
sudo mkdir -p /opt/serverops
sudo rsync -a --exclude node_modules --exclude .next /tmp/serverops-src/ /opt/serverops/
sudo chown -R serverops:serverops /opt/serverops
```

### 4.2 Configure PostgreSQL

```bash
DB_PASS=$(openssl rand -hex 16)
echo "Generated DB Password: ${DB_PASS}"

sudo -u postgres psql -c "CREATE USER serverops WITH PASSWORD '${DB_PASS}';"
sudo -u postgres psql -c "CREATE DATABASE serverops OWNER serverops;"
```

> **Note:** If you want ServerOps's `/database` page to also create/drop other databases and roles from the UI, grant `CREATEDB CREATEROLE` to `serverops` (or `SUPERUSER` if you want full DB admin control):
> ```bash
> sudo -u postgres psql -c "ALTER USER serverops WITH CREATEDB CREATEROLE;"
> ```

### 4.3 Build the Application

```bash
cd /opt/serverops
sudo -u serverops cp .env.example .env
sudo chmod 600 /opt/serverops/.env
# Edit /opt/serverops/.env before or after building (see Section 5)
sudo -u serverops npm ci
sudo -u serverops npm run build
```

### 4.4 Install Scoped Sudoers Rules

```bash
sudo cp /opt/serverops/deploy/sudoers-serverops /etc/sudoers.d/serverops
sudo chmod 440 /etc/sudoers.d/serverops
sudo visudo -cf /etc/sudoers.d/serverops
```

### 4.5 Install & Start the Systemd Service

```bash
sudo cp /opt/serverops/deploy/serverops.service /etc/systemd/system/serverops.service
sudo systemctl daemon-reload
sudo systemctl enable --now serverops
sudo systemctl status serverops --no-pager
```

---

## 5. Configure Environment Variables (`/opt/serverops/.env`)

Edit `/opt/serverops/.env`:

```bash
sudo nano /opt/serverops/.env
```

Key settings to update:

| Variable | Description |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string (`postgresql://serverops:...@127.0.0.1:5432/serverops`). |
| `AUTH_SECRET` | 64-char random hex string for JWT session signing (`openssl rand -hex 32`). |
| `MAILGUN_API_KEY` | Your Mailgun Private API key (`key-...`). |
| `MAILGUN_DOMAIN` | Verified Mailgun sending domain (e.g., `mg.yourdomain.com`). |
| `MAILGUN_FROM` | Sender address (e.g., `ServerOps <noreply@mg.yourdomain.com>`). |
| `MAILGUN_API_URL` | `https://api.mailgun.net` (US) or `https://api.eu.mailgun.net` (EU). |
| `ADMIN_EMAIL` | Initial admin account email seeded on first boot. |
| `ADMIN_PASSWORD` | Strong initial admin password. |
| `OPS_USE_SUDO` | Keep `true` when running as the `serverops` user. |
| `PM2_USER` | OS user that owns your PM2 daemon (e.g. `ahmedadil`). Leave empty if PM2 runs as `serverops`. |
| `PM2_BIN` | Full path to `pm2` binary (e.g. `/usr/bin/pm2` or nvm path). Defaults to `pm2`. |
| `NODE_AGENT_TOKEN` | Optional shared secret (`openssl rand -hex 32`) for remote Hub management. |

### 5.1 Enable Passwordless PM2 Access (`NOPASSWD`)

PM2 stores its daemon and process list per OS user (`~/.pm2`). If your apps run under your own user (e.g., `ahmedadil`) instead of `serverops`, grant `serverops` passwordless `sudo` access to run `pm2` as that user:

1. Find the exact `pm2` binary path while logged in as the PM2 owner user:
   ```bash
   which pm2
   # Example output: /usr/bin/pm2 (or /home/ahmedadil/.nvm/versions/node/v22.x.x/bin/pm2)
   ```

2. Add a scoped `NOPASSWD` rule to `/etc/sudoers.d/serverops` (replace `ahmedadil` and `/usr/bin/pm2` with your user and `which pm2` path):
   ```bash
   echo 'serverops ALL=(ahmedadil) NOPASSWD: /usr/bin/pm2 *' | sudo tee -a /etc/sudoers.d/serverops
   sudo visudo -cf /etc/sudoers.d/serverops
   ```

3. Set `PM2_USER` and `PM2_BIN` in `/opt/serverops/.env`:
   ```env
   PM2_USER=ahmedadil
   PM2_BIN=/usr/bin/pm2
   ```

4. Verify passwordless PM2 access works from the `serverops` user (it should print JSON without prompting for a password):
   ```bash
   sudo -u serverops sudo -n -H -u ahmedadil /usr/bin/pm2 jlist
   ```

5. Restart ServerOps after editing `.env`:

```bash
sudo systemctl restart serverops
```

---

## 6. Configure Nginx Reverse Proxy & Cloudflare Origin Certificate

ServerOps binds to `127.0.0.1:4500` by default (avoiding `3000`–`3009`, `4000`–`4174`, etc.). Expose it behind Nginx over HTTPS using a Cloudflare Origin Server Certificate.

### 6.1 Create & Install Cloudflare Origin Certificate

1. In the Cloudflare Dashboard, select your domain and go to **SSL/TLS → Origin Server → Create Certificate**.
2. Generate a certificate (e.g., RSA 2048 or ECDSA, 15 years) covering `ops.yourdomain.com` (or `*.yourdomain.com`).
3. Save the certificate and private key on your VPS:

```bash
sudo mkdir -p /etc/ssl/cloudflare
sudo nano /etc/ssl/cloudflare/origin.pem   # Paste Origin Certificate
sudo nano /etc/ssl/cloudflare/origin.key   # Paste Private Key
sudo chmod 644 /etc/ssl/cloudflare/origin.pem
sudo chmod 600 /etc/ssl/cloudflare/origin.key
```

4. In Cloudflare **SSL/TLS → Overview**, set encryption mode to **Full (strict)**, and make sure the DNS `A` record for `ops.yourdomain.com` is **Proxied** (orange cloud).

### 6.2 Enable the Nginx Site

```bash
sudo cp /opt/serverops/deploy/nginx-serverops.conf /etc/nginx/sites-available/serverops.conf
sudo nano /etc/nginx/sites-available/serverops.conf
# Replace `ops.yourdomain.com` with your actual domain or subdomain
```

Enable the site, test syntax, and reload Nginx:

```bash
sudo ln -sf /etc/nginx/sites-available/serverops.conf /etc/nginx/sites-enabled/serverops.conf
sudo nginx -t
sudo systemctl reload nginx
```

### 6.3 Configure UFW Firewall (Before Enabling!)

Always allow SSH and HTTP/HTTPS before enabling UFW so you don't lock yourself out:

```bash
sudo ufw allow OpenSSH
sudo ufw allow "Nginx Full"
sudo ufw --force enable
sudo ufw status verbose
```

> **Tip (Origin Hardening):** Because your domain is proxied through Cloudflare, you can also enable **Authenticated Origin Pulls** in Cloudflare (and uncomment `ssl_client_certificate` / `ssl_verify_client on` in `nginx-serverops.conf`) or restrict ports `80`/`443` in UFW to Cloudflare IP ranges.

---

## 7. First Login & 2FA Verification

1. Open `https://ops.yourdomain.com/login`.
2. Sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `/opt/serverops/.env`.
   - On the very first request, ServerOps automatically runs `src/lib/db/schema.sql` and seeds the admin user.
3. Check your inbox for the 6-digit Mailgun 2FA OTP and enter it to complete sign-in.
4. Once inside:
   - Open **Security / 2FA** (`/security`) to optionally enroll an **Authenticator App (TOTP)** via QR code.
   - Open **Users** (`/users`) to add additional `admin` or `operator` accounts.

---

## 8. Multi-Server Fleet Setup (One Dashboard for All VPS Hosts)

You can manage multiple baremetal VPS hosts from a single **Primary Hub** dashboard:

1. **On each remote VPS**, deploy ServerOps (or run it as a node agent) and generate a unique `NODE_AGENT_TOKEN` in `/opt/serverops/.env`:
   ```bash
   openssl rand -hex 32
   ```
   Set `NODE_AGENT_TOKEN=<generated-token>` in `/opt/serverops/.env` on the remote VPS, then restart:
   ```bash
   sudo systemctl restart serverops
   ```
2. **Expose the remote node securely** to your Primary Hub:
   - **Recommended (WireGuard / Private VPN):** Bind or allow port `4500` only on your WireGuard interface (e.g., `sudo ufw allow in on wg0 to any port 4500`) and use `http://<wireguard-ip>:4500` as the Base URL.
   - **Or via Cloudflare HTTPS:** Proxy `node2.yourdomain.com` through Nginx + Cloudflare Origin Certificate and use `https://node2.yourdomain.com`.
3. **On your Primary Hub dashboard**, open **Fleet Servers** (`/servers`), click **Add Remote Server**, and enter the server name, Base URL, and matching `NODE_AGENT_TOKEN`.
4. Use the **Target Server** dropdown in the sidebar (or **Manage Server** on `/servers`) to switch between servers—every module (`Overview`, `Systemctl`, `Nginx`, `UFW`, `PM2`, `PostgreSQL`, `Audit Logs`) automatically targets the selected server.

---

## 9. Updating & Redeploying

Every time you make changes locally and push to Git, pull and rebuild on your VPS (and any remote/local nodes):

### Step 1: Push Changes from Your Dev Machine

```bash
git add -A
git commit -m "Describe your update"
git push origin main
```

### Step 2: Pull, Build & Restart on the VPS

**Option A — One-command update script:**

```bash
sudo bash /opt/serverops/deploy/update.sh
```

**Option B — Manual commands:**

```bash
cd /opt/serverops
sudo -u serverops git pull --ff-only
sudo -u serverops npm ci
sudo -u serverops npm run build
sudo systemctl restart serverops
```

> **Note:** PostgreSQL schema updates in `src/lib/db/schema.sql` run automatically on the first request after `systemctl restart serverops`.
> If `deploy/sudoers-serverops` or `deploy/serverops.service` changed in an update, also re-copy them:
> ```bash
> sudo cp /opt/serverops/deploy/sudoers-serverops /etc/sudoers.d/serverops && sudo chmod 440 /etc/sudoers.d/serverops && sudo visudo -cf /etc/sudoers.d/serverops
> sudo cp /opt/serverops/deploy/serverops.service /etc/systemd/system/serverops.service && sudo systemctl daemon-reload && sudo systemctl restart serverops
> ```

### Step 3: Verify the Update

```bash
sudo systemctl status serverops --no-pager
curl -s http://127.0.0.1:4500/api/health
sudo journalctl -u serverops -n 50 --no-pager
```

---

## 10. Troubleshooting

- **PM2 shows empty list**: PM2 tracks processes per OS user. If your apps run under another user (e.g. `ubuntu` or `deploy`), either run PM2 under `serverops` or update `/opt/serverops/src/app/api/pm2/route.ts` / `sudoers` to invoke `pm2` as that user.
- **`sudo: a password is required` errors**: Verify `/etc/sudoers.d/serverops` has mode `0440` and passes `sudo visudo -cf /etc/sudoers.d/serverops`, and check that binary paths (`/usr/bin/systemctl`, `/usr/sbin/nginx`, `/usr/sbin/ufw`) match `which systemctl nginx ufw` on your distro.
- **Mailgun 401/403**: Double-check `MAILGUN_API_KEY`, `MAILGUN_DOMAIN`, and whether your domain is in the US (`https://api.mailgun.net`) or EU (`https://api.eu.mailgun.net`) region.
- **Database creation permission denied**: Grant `CREATEDB CREATEROLE` (or `SUPERUSER`) to the `serverops` PostgreSQL user if managing databases/roles from `/database`.
