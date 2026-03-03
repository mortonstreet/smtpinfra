#!/bin/bash
# ===========================================================================
# setup-provision-user.sh — Creates a dedicated 'provision' Unix user with
# tightly scoped sudo access for automated mailbox provisioning from the
# smtp-infra backend.
#
# Usage:
#   bash setup-provision-user.sh
#
# After running:
#   1. Copy the printed private key to SSH_PROVISION_PRIVATE_KEY in your
#      backend .env (base64-encoded, single line)
#   2. Enable SSH on the server in the dashboard with port 22
# ===========================================================================

set -euo pipefail

PROVISION_USER="provision"
KEY_DIR="/home/${PROVISION_USER}/.ssh"

echo "==> Creating '${PROVISION_USER}' user..."
if id "${PROVISION_USER}" &>/dev/null; then
  echo "    User already exists, skipping creation"
else
  useradd -m -s /bin/bash "${PROVISION_USER}"
fi

echo "==> Generating SSH key pair for ${PROVISION_USER}..."
mkdir -p "${KEY_DIR}"
ssh-keygen -t ed25519 -N "" -f "${KEY_DIR}/id_ed25519" -C "smtp-infra-provision" <<<y 2>/dev/null || true
cat "${KEY_DIR}/id_ed25519.pub" >> "${KEY_DIR}/authorized_keys"
chmod 700 "${KEY_DIR}"
chmod 600 "${KEY_DIR}/authorized_keys" "${KEY_DIR}/id_ed25519"
chown -R "${PROVISION_USER}:${PROVISION_USER}" "${KEY_DIR}"

echo "==> Writing provisioning wrapper scripts..."

# Add mailbox to Dovecot
cat > /usr/local/bin/dovecot-add-mailbox <<'EOF'
#!/bin/bash
# Usage: dovecot-add-mailbox email
set -euo pipefail
EMAIL="$1"
# Extract user/domain
USER="${EMAIL%%@*}"
DOMAIN="${EMAIL##*@}"
# Generate random password (never used directly — master user auth is used)
PASS=$(openssl rand -base64 18 | tr -d '=+/' | head -c 24)
HASH=$(doveadm pw -s SHA512-CRYPT -p "$PASS")
# Add to users file if not already present
if ! grep -q "^${EMAIL}:" /etc/dovecot/users; then
  echo "${EMAIL}:${HASH}" >> /etc/dovecot/users
fi
# Create mail directory
mkdir -p "/var/mail/vhosts/${DOMAIN}/${USER}"
chown -R vmail:vmail "/var/mail/vhosts/${DOMAIN}"
# Reload Dovecot
doveadm reload
echo "Provisioned: ${EMAIL}"
EOF

# Remove mailbox from Dovecot
cat > /usr/local/bin/dovecot-remove-mailbox <<'EOF'
#!/bin/bash
# Usage: dovecot-remove-mailbox email
set -euo pipefail
EMAIL="$1"
USER="${EMAIL%%@*}"
DOMAIN="${EMAIL##*@}"
# Remove from users file
sed -i "/^${EMAIL}:/d" /etc/dovecot/users
# Archive mail dir (don't hard-delete)
MAIL_DIR="/var/mail/vhosts/${DOMAIN}/${USER}"
if [ -d "$MAIL_DIR" ]; then
  ARCHIVE="/var/mail/archive/${DOMAIN}/${USER}-$(date +%Y%m%d-%H%M%S)"
  mkdir -p "/var/mail/archive/${DOMAIN}"
  mv "$MAIL_DIR" "$ARCHIVE"
fi
doveadm reload
echo "Deprovisioned: ${EMAIL}"
EOF

chmod 755 /usr/local/bin/dovecot-add-mailbox
chmod 755 /usr/local/bin/dovecot-remove-mailbox

echo "==> Writing sudoers rules for ${PROVISION_USER}..."
cat > "/etc/sudoers.d/provision" <<EOF
# smtp-infra provision user — tightly scoped sudo access
Defaults:provision !requiretty
${PROVISION_USER} ALL=(ALL) NOPASSWD: /usr/local/bin/dovecot-add-mailbox *
${PROVISION_USER} ALL=(ALL) NOPASSWD: /usr/local/bin/dovecot-remove-mailbox *
${PROVISION_USER} ALL=(ALL) NOPASSWD: /usr/bin/doveadm reload
EOF
chmod 440 /etc/sudoers.d/provision
visudo -c -f /etc/sudoers.d/provision

echo ""
echo "=========================================="
echo "  Provision user setup complete!"
echo "=========================================="
echo ""
echo "  User:       ${PROVISION_USER}"
echo "  Auth:       SSH key (ed25519)"
echo ""
echo "  SSH_PROVISION_PRIVATE_KEY (add to backend .env):"
echo "  --------------------------------------------------"
echo "  SSH_PROVISION_PRIVATE_KEY=$(base64 -w 0 ${KEY_DIR}/id_ed25519)"
echo ""
echo "  Enable SSH on this server in the dashboard."
echo "  The backend connects as: ${PROVISION_USER}@<server-hostname>:22"
echo ""
echo "  Test manually:"
echo "    ssh -i ${KEY_DIR}/id_ed25519 ${PROVISION_USER}@$(hostname -f 2>/dev/null || hostname)"
echo "    sudo /usr/local/bin/dovecot-add-mailbox test@example.com"
echo ""
