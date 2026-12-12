#!/usr/bin/env bash
set -euo pipefail

# Update & rebuild ServerOps on a baremetal Linux VPS or local tunnel node
# Run as root: sudo bash /opt/serverops/deploy/update.sh

APP_DIR="/opt/serverops"
cd "${APP_DIR}"

echo "==> Pulling latest changes from Git..."
sudo -u serverops git pull --ff-only

echo "==> Installing dependencies..."
sudo -u serverops npm ci

echo "==> Building Next.js production bundle..."
sudo -u serverops npm run build

echo "==> Restarting serverops service..."
systemctl restart serverops

sleep 2
echo "==> Checking service status & health..."
systemctl is-active --quiet serverops && echo "systemd: active"
curl -fsS http://127.0.0.1:4500/api/health && echo ""
echo "==> Update complete!"
