#!/usr/bin/env bash
set -euo pipefail

# Baremetal Ubuntu/Debian VPS bootstrap script for ServerOps
# Run as root: sudo bash deploy/setup-vps.sh

APP_DIR="/opt/serverops"
DB_NAME="serverops"
DB_USER="serverops"
DB_PASS="${DB_PASS:-$(openssl rand -hex 16)}"

echo "==> Creating serverops system user..."
id -u serverops &>/dev/null || useradd --system --create-home --shell /bin/bash serverops

echo "==> Copying application to ${APP_DIR}..."
mkdir -p "${APP_DIR}"
rsync -a --exclude node_modules --exclude .next . "${APP_DIR}/"
chown -R serverops:serverops "${APP_DIR}"

echo "==> Configuring PostgreSQL database & role..."
sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname='${DB_USER}'" | grep -q 1 || \
  sudo -u postgres psql -c "CREATE USER ${DB_USER} WITH PASSWORD '${DB_PASS}';"
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" | grep -q 1 || \
  sudo -u postgres psql -c "CREATE DATABASE ${DB_NAME} OWNER ${DB_USER};"

if [ ! -f "${APP_DIR}/.env" ]; then
  echo "==> Creating ${APP_DIR}/.env from .env.example..."
  cp "${APP_DIR}/.env.example" "${APP_DIR}/.env"
  AUTH_SECRET=$(openssl rand -hex 32)
  sed -i "s|DATABASE_URL=.*|DATABASE_URL=postgresql://${DB_USER}:${DB_PASS}@127.0.0.1:5432/${DB_NAME}|" "${APP_DIR}/.env"
  sed -i "s|AUTH_SECRET=.*|AUTH_SECRET=${AUTH_SECRET}|" "${APP_DIR}/.env"
  chown serverops:serverops "${APP_DIR}/.env"
  chmod 600 "${APP_DIR}/.env"
fi

echo "==> Installing dependencies and building Next.js..."
cd "${APP_DIR}"
sudo -u serverops npm ci
sudo -u serverops npm run build

echo "==> Installing scoped sudoers rules..."
cp "${APP_DIR}/deploy/sudoers-serverops" /etc/sudoers.d/serverops
chmod 440 /etc/sudoers.d/serverops
visudo -cf /etc/sudoers.d/serverops

echo "==> Installing systemd service..."
cp "${APP_DIR}/deploy/serverops.service" /etc/systemd/system/serverops.service
systemctl daemon-reload
systemctl enable --now serverops

echo "==> Done! Edit ${APP_DIR}/.env with your Mailgun & Admin credentials, then:"
echo "    sudo systemctl restart serverops"
