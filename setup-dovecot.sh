#!/bin/bash
# ===========================================================================
# setup-dovecot.sh — Install and configure Dovecot with virtual mailboxes
# and a master user for IMAP access from smtp-infra backend.
#
# Usage:
#   MASTER_USER=imapmaster MASTER_PASS=yourpassword bash setup-dovecot.sh
#   (if vars not set, a password is generated and printed at the end)
#
# After running:
#   - Configure IMAP on each server in the dashboard:
#       Host: <server hostname or IP>
#       Port: 993
#       Master User: $MASTER_USER
#       Master Password: $MASTER_PASS
#       TLS: enabled
#   - To add a mailbox (after provisioning an inbox in the dashboard):
#       echo "inbox@yourdomain.com:{PLAIN}somepassword" >> /etc/dovecot/users
#       doveadm reload
# ===========================================================================

set -euo pipefail

# --- Config ----------------------------------------------------------------

MASTER_USER="${MASTER_USER:-imapmaster}"
MAIL_LOCATION="${MAIL_LOCATION:-maildir:/var/mail/vhosts/%d/%n}"
VMAIL_USER="vmail"
VMAIL_UID=5000
VMAIL_GID=5000

# Generate master password if not set
if [ -z "${MASTER_PASS:-}" ]; then
  MASTER_PASS=$(openssl rand -base64 18 | tr -d '=+/' | head -c 24)
  echo "==> Generated master password: ${MASTER_PASS}"
fi

# ---------------------------------------------------------------------------

echo "==> Installing Dovecot..."
apt-get update -qq
apt-get install -y dovecot-core dovecot-imapd

echo "==> Creating vmail system user..."
if ! id "${VMAIL_USER}" &>/dev/null; then
  groupadd -g ${VMAIL_GID} ${VMAIL_USER}
  useradd -u ${VMAIL_UID} -g ${VMAIL_GID} -d /var/mail/vhosts -s /sbin/nologin ${VMAIL_USER}
fi

echo "==> Creating mail storage directory..."
mkdir -p /var/mail/vhosts
chown -R ${VMAIL_USER}:${VMAIL_USER} /var/mail/vhosts

echo "==> Writing Dovecot main config..."
cat > /etc/dovecot/dovecot.conf <<'EOF'
protocols = imap
listen = *, ::
!include conf.d/*.conf
!include_try local.conf
EOF

echo "==> Configuring mail location..."
cat > /etc/dovecot/conf.d/10-mail.conf <<EOF
mail_location = ${MAIL_LOCATION}
mail_uid = ${VMAIL_UID}
mail_gid = ${VMAIL_GID}
mail_privileged_group = vmail

namespace inbox {
  inbox = yes
}
EOF

echo "==> Configuring authentication..."
cat > /etc/dovecot/conf.d/10-auth.conf <<'EOF'
disable_plaintext_auth = no
auth_mechanisms = plain login

!include auth-passwdfile.conf.ext
!include auth-master.conf.ext
EOF

echo "==> Writing virtual user password file config..."
cat > /etc/dovecot/conf.d/auth-passwdfile.conf.ext <<'EOF'
passdb {
  driver = passwd-file
  args = scheme=SHA512-CRYPT username_format=%u /etc/dovecot/users
}

userdb {
  driver = static
  args = uid=vmail gid=vmail home=/var/mail/vhosts/%d/%n
}
EOF

echo "==> Writing master user config..."
cat > /etc/dovecot/conf.d/auth-master.conf.ext <<EOF
passdb {
  driver = passwd-file
  args = /etc/dovecot/master-users
  master = yes
  pass = yes
}
EOF

echo "==> Writing master users file..."
MASTER_HASH=$(doveadm pw -s SHA512-CRYPT -p "${MASTER_PASS}")
cat > /etc/dovecot/master-users <<EOF
${MASTER_USER}:${MASTER_HASH}
EOF
chmod 600 /etc/dovecot/master-users

echo "==> Creating empty users file (populate when adding inboxes)..."
[ -f /etc/dovecot/users ] || touch /etc/dovecot/users
chmod 600 /etc/dovecot/users

echo "==> Configuring SSL (using snakeoil cert — replace with real cert)..."
cat > /etc/dovecot/conf.d/10-ssl.conf <<'EOF'
ssl = yes
ssl_cert = </etc/ssl/certs/ssl-cert-snakeoil.pem
ssl_key = </etc/ssl/private/ssl-cert-snakeoil.key
# For production, use your actual cert:
# ssl_cert = </etc/letsencrypt/live/mail.yourdomain.com/fullchain.pem
# ssl_key = </etc/letsencrypt/live/mail.yourdomain.com/privkey.pem
EOF

# Ensure snakeoil cert exists
apt-get install -y ssl-cert

echo "==> Configuring IMAP listener (port 993)..."
cat > /etc/dovecot/conf.d/10-master.conf <<'EOF'
service imap-login {
  inet_listener imap {
    port = 143
  }
  inet_listener imaps {
    port = 993
    ssl = yes
  }
}

service imap {
  # max connections per user
}

service auth {
  unix_listener /var/spool/postfix/private/auth {
    mode = 0666
    user = postfix
    group = postfix
  }
  unix_listener auth-userdb {
    mode = 0600
    user = vmail
  }
}

service lmtp {
  unix_listener /var/spool/postfix/private/dovecot-lmtp {
    mode = 0600
    user = postfix
    group = postfix
  }
}
EOF

echo "==> Installing dovecot-lmtpd for Postfix delivery..."
apt-get install -y dovecot-lmtpd

echo "==> Configuring Postfix virtual transport → Dovecot LMTP..."
postconf -e 'virtual_transport = lmtp:unix:private/dovecot-lmtp'
postconf -e 'virtual_mailbox_domains = $mydomain'

# Enable virtual_mailbox_maps if Postfix manages per-address routing:
# postconf -e 'virtual_mailbox_maps = hash:/etc/postfix/virtual_mailbox'
# postmap /etc/postfix/virtual_mailbox

echo "==> Opening port 993 in UFW (if active)..."
if command -v ufw &>/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 993/tcp
fi

echo "==> Starting / restarting services..."
systemctl enable dovecot
systemctl restart dovecot
postfix reload

echo ""
echo "=========================================="
echo "  Dovecot setup complete!"
echo "=========================================="
echo ""
echo "  IMAP Master User:     ${MASTER_USER}"
echo "  IMAP Master Password: ${MASTER_PASS}"
echo ""
echo "  Configure in smtp-infra dashboard:"
echo "    Host:        $(hostname -f 2>/dev/null || hostname)"
echo "    Port:        993"
echo "    Master User: ${MASTER_USER}"
echo "    Password:    ${MASTER_PASS}"
echo "    TLS:         enabled"
echo ""
echo "  To provision a new mailbox:"
echo "    HASH=\$(doveadm pw -s SHA512-CRYPT -p 'mailboxpassword')"
echo "    echo \"inbox@yourdomain.com:\${HASH}\" >> /etc/dovecot/users"
echo "    mkdir -p /var/mail/vhosts/yourdomain.com/inbox"
echo "    chown -R vmail:vmail /var/mail/vhosts/yourdomain.com"
echo "    doveadm reload"
echo ""
echo "  Test master access:"
echo "    doveadm -Dv fetch -u 'inbox@yourdomain.com' 'text' mailbox INBOX 1"
echo "    (will auth as: inbox@yourdomain.com*${MASTER_USER})"
echo ""
