#!/usr/bin/env bash
set -euo pipefail

# Mirrors the PowerDNS layout that smtpinfra-configure-powerdns creates on a real
# provisioned mail server: sqlite backend, API bound to localhost, api-key living
# in /etc/powerdns/pdns.d/smtpinfra.conf, reachable only via SSH as `provision`.

PDNS_API_KEY="${PDNS_API_KEY:-dev-powerdns-api-key}"
PROVISION_USER="${PROVISION_USER:-provision}"
PROVISION_AUTHORIZED_KEY="${PROVISION_AUTHORIZED_KEY:-}"

if [ -z "$PROVISION_AUTHORIZED_KEY" ]; then
  echo "[pdns-dev] PROVISION_AUTHORIZED_KEY is required (public half of SSH_PROVISION_PRIVATE_KEY)" >&2
  exit 1
fi

# ── SSH ────────────────────────────────────────────────────────────────────
ssh-keygen -A

if ! id -u "$PROVISION_USER" >/dev/null 2>&1; then
  useradd -m -s /bin/bash "$PROVISION_USER"
fi

# The app runs `sudo pdnsutil ...` for zone metadata, so this must be passwordless.
echo "$PROVISION_USER ALL=(ALL) NOPASSWD:ALL" > "/etc/sudoers.d/$PROVISION_USER"
chmod 0440 "/etc/sudoers.d/$PROVISION_USER"

install -d -m 0700 -o "$PROVISION_USER" -g "$PROVISION_USER" "/home/$PROVISION_USER/.ssh"
echo "$PROVISION_AUTHORIZED_KEY" > "/home/$PROVISION_USER/.ssh/authorized_keys"
chmod 0600 "/home/$PROVISION_USER/.ssh/authorized_keys"
chown "$PROVISION_USER:$PROVISION_USER" "/home/$PROVISION_USER/.ssh/authorized_keys"

cat > /etc/ssh/sshd_config.d/99-dev.conf <<'SSHCONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
UsePAM yes
SSHCONF

# ── PowerDNS ───────────────────────────────────────────────────────────────
install -d -m 0755 /var/lib/powerdns /etc/powerdns/pdns.d

if [ ! -s /var/lib/powerdns/pdns.sqlite3 ]; then
  echo "[pdns-dev] initialising sqlite schema"
  sqlite3 /var/lib/powerdns/pdns.sqlite3 \
    < /usr/share/pdns-backend-sqlite3/schema/schema.sqlite3.sql
fi
chown -R pdns:pdns /var/lib/powerdns

# Drop any distro-shipped backend config so ours is the only one that launches.
for conf in /etc/powerdns/pdns.d/*.conf; do
  [ "$conf" = "/etc/powerdns/pdns.d/smtpinfra.conf" ] && continue
  [ -f "$conf" ] || continue
  mv "$conf" "$conf.disabled"
done

cat > /etc/powerdns/pdns.d/smtpinfra.conf <<PDNSCONF
launch=gsqlite3
gsqlite3-database=/var/lib/powerdns/pdns.sqlite3
local-address=0.0.0.0
local-port=53
webserver=yes
webserver-address=127.0.0.1
webserver-port=8081
webserver-allow-from=127.0.0.1,::1
api=yes
api-key=$PDNS_API_KEY
PDNSCONF

echo "[pdns-dev] starting sshd on 22 and PowerDNS API on 127.0.0.1:8081"
/usr/sbin/sshd

exec /usr/sbin/pdns_server --daemon=no --guardian=no --write-pid=no
