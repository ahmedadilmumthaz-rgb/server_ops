# Local Server Deployment Guide (No Public IP + Cloudflare Tunnel)

This guide covers deploying **ServerOps** on a local or CGNAT-behind Linux server **without a public IP or router port forwarding**, and exposing it on a subdomain (e.g., `https://node1.yourdomain.com`) via **Cloudflare Tunnel (`cloudflared`)**.

You can use the tunneled subdomain either:
- **Standalone**, by signing in directly at `https://node1.yourdomain.com/login` (protected by Mailgun Email OTP + Authenticator 2FA), or
- **As a Fleet Node** managed from your Primary ServerOps Hub (`/servers`).

---

## 1. How It Works

- ServerOps listens only on loopback (`127.0.0.1:4500`).
- `cloudflared` runs as a systemd service on the local server and opens an **outbound** encrypted tunnel to Cloudflare's edge.
- Cloudflare terminates HTTPS for `node1.yourdomain.com` automatically—**no Nginx, no Origin Certificate, and no open ports `80`/`443` in UFW are required** on the local server.

---

## 2. Deploy ServerOps on the Local Server

1. Install system prerequisites:
   ```bash
   sudo apt update && sudo apt upgrade -y
   sudo apt install -y curl git rsync openssl postgresql postgresql-contrib ufw
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs
   sudo npm install -g pm2
   ```

2. Clone/copy the repository and run the bootstrap script:
   ```bash
   git clone <your-repo-url> /tmp/serverops-src
   cd /tmp/serverops-src
   sudo bash deploy/setup-vps.sh
   ```

3. Edit `/opt/serverops/.env`:
   ```bash
   sudo nano /opt/serverops/.env
   ```
   - Set `DATABASE_URL`, `AUTH_SECRET`, `MAILGUN_*`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`.
   - If this server will be managed from a Primary Hub, generate and set a `NODE_AGENT_TOKEN`:
     ```bash
     openssl rand -hex 32
     ```
     ```env
     NODE_AGENT_TOKEN=<paste-generated-token>
     ```
   - If PM2 runs under your local user (not `serverops`), configure `PM2_USER`, `PM2_BIN`, and the `NOPASSWD` sudoers rule as described in [DEPLOYMENT.md (Section 5.1)](DEPLOYMENT.md#51-enable-passwordless-pm2-access-nopasswd).

4. Restart ServerOps and verify it is listening locally:
   ```bash
   sudo systemctl restart serverops
   curl -s http://127.0.0.1:4500/api/health
   # Expected: {"status":"ok","db":"connected"}
   ```

---

## 3. Install `cloudflared`

Install the official Cloudflare Tunnel client on Ubuntu/Debian:

```bash
sudo mkdir -p --mode=0755 /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared $(lsb_release -cs) main" | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt update && sudo apt install -y cloudflared
cloudflared --version
```

---

## 4. Create & Run the Cloudflare Tunnel

Choose **either** Option A (Dashboard-managed, fastest) **or** Option B (CLI-managed).

### Option A: Cloudflare Zero Trust Dashboard (Recommended)

1. Open **Cloudflare Zero Trust → Networks → Tunnels → Create a tunnel**.
2. Choose **Cloudflared**, name it (e.g., `local-node-1`), and copy the install command containing your `<TUNNEL_TOKEN>`.
3. Run it on your local server:
   ```bash
   sudo cloudflared service install <TUNNEL_TOKEN>
   sudo systemctl enable --now cloudflared
   ```
4. In the tunnel's **Public Hostname** tab, click **Add a public hostname**:
   - **Subdomain:** `node1`
   - **Domain:** `yourdomain.com`
   - **Type:** `HTTP`
   - **URL:** `127.0.0.1:4500`
5. Save—Cloudflare automatically creates the proxied `CNAME` DNS record for `node1.yourdomain.com`.

### Option B: CLI-Managed Tunnel

1. Authenticate `cloudflared`:
   ```bash
   cloudflared tunnel login
   ```
2. Create the tunnel and route your subdomain:
   ```bash
   cloudflared tunnel create local-node-1
   cloudflared tunnel route dns local-node-1 node1.yourdomain.com
   ```
3. Create `/etc/cloudflared/config.yml` (replace `<TUNNEL_UUID>` and `<USER>` with your tunnel ID and username):
   ```yaml
   tunnel: <TUNNEL_UUID>
   credentials-file: /root/.cloudflared/<TUNNEL_UUID>.json

   ingress:
     - hostname: node1.yourdomain.com
       service: http://127.0.0.1:4500
     - service: http_status:404
   ```
   *(If `cloudflared tunnel create` placed the JSON in `~/.cloudflared/`, copy it to `/etc/cloudflared/<TUNNEL_UUID>.json` and update `credentials-file` accordingly.)*
4. Install and start the systemd service:
   ```bash
   sudo cloudflared service install
   sudo systemctl enable --now cloudflared
   ```

---

## 5. Verify & Connect to Your Primary Hub

1. Test the public subdomain:
   ```bash
   curl -I https://node1.yourdomain.com/login
   # Expected: HTTP/2 200
   ```
2. **To manage this local server from your Primary ServerOps Hub**:
   - Open your Primary Hub → **Fleet Servers** (`/servers`) → **Add Remote Server**.
   - **Server Name:** `local-node-1`
   - **Base URL:** `https://node1.yourdomain.com`
   - **Node Agent Token:** the `NODE_AGENT_TOKEN` from the local server's `/opt/serverops/.env`.
   - Click **Save Server**, then use **Manage Server** or the sidebar **Target Server** dropdown to control it.

---

## 6. Security Notes

- **UFW Firewall:** You do not need to open ports `80`, `443`, or `4500` on the local server. Only allow SSH on your LAN/VPN if needed (e.g., `sudo ufw allow from 192.168.1.0/24 to any port 22 && sudo ufw --force enable`).
- **Cloudflare Access (Optional):** If you enable Cloudflare Access in front of `node1.yourdomain.com`, Hub-to-Node requests to `/api/*` will be blocked by the Access login page unless you add an Access **Bypass** rule for `/api/*` (protected by `NODE_AGENT_TOKEN`) or restrict `/api/*` via Cloudflare WAF to your Primary Hub's IP.

---

## 7. Troubleshooting

- **`502 Bad Gateway` on `https://node1.yourdomain.com`**: Check that ServerOps is running on `127.0.0.1:4500`:
  ```bash
  sudo systemctl status serverops --no-pager
  curl -s http://127.0.0.1:4500/api/health
  ```
- **Tunnel disconnected**: Inspect `cloudflared` logs:
  ```bash
  sudo journalctl -u cloudflared -n 100 -f
  ```
- **Multiple local servers**: Repeat Sections 2–5 on each local machine with its own subdomain (`node2.yourdomain.com`, `nas.yourdomain.com`, etc.) and register each one in your Primary Hub's **Fleet Servers** page.

---

## 8. Updating a Local Tunnel Node

After pushing updates to Git from your dev machine, pull, rebuild, and restart on each local server:

```bash
sudo bash /opt/serverops/deploy/update.sh
```

*(Or manually: `cd /opt/serverops && sudo -u serverops git pull --ff-only && sudo -u serverops npm ci && sudo -u serverops npm run build && sudo systemctl restart serverops`.)*
