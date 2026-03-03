#!/bin/bash
# patch-sasl.sh — Apply SASL auth to an already-configured Postfix server
# Run on VPS as root: bash patch-sasl.sh [password]
# Or set SMTP_PASSWORD env var before running

set -e

SMTP_PASSWORD="${1:-${SMTP_PASSWORD:-}}"
if [ -z "$SMTP_PASSWORD" ]; then
  SMTP_PASSWORD=$(openssl rand -base64 14 | tr -d '=+/' | head -c 18)
  echo "==> Generated password: ${SMTP_PASSWORD}"
  echo "==> (Save this — it won't be shown again)"
fi

echo "==> Installing SASL packages"
apt-get install -y sasl2-bin libsasl2-modules libsasl2-2

echo "==> Configuring SASL for Postfix"
mkdir -p /etc/postfix/sasl
cat > /etc/postfix/sasl/smtpd.conf << 'EOF'
pwcheck_method: saslauthd
mech_list: PLAIN LOGIN
EOF

echo "==> Enabling SASL in Postfix main.cf"
postconf -e "smtpd_sasl_auth_enable = yes"
postconf -e "smtpd_sasl_security_options = noanonymous"
postconf -e "smtpd_sasl_local_domain = \$myhostname"
postconf -e "smtpd_sasl_type = cyrus"
postconf -e "smtpd_sasl_path = /var/run/saslauthd/mux"
postconf -e "broken_sasl_auth_clients = yes"
postconf -e "smtpd_recipient_restrictions = permit_sasl_authenticated, permit_mynetworks, reject_unauth_destination"
postconf -e "mynetworks = 127.0.0.0/8"

echo "==> Configuring saslauthd (default socket, sasldb mechanism)"
cat > /etc/default/saslauthd << 'EOF'
DESC="SASL Authentication Daemon"
NAME="saslauthd"
MECHANISMS="sasldb"
MECH_OPTIONS=""
THREADS=5
OPTIONS="-c -m /var/run/saslauthd"
EOF

echo "==> Enabling submission port 587 in master.cf (no chroot for saslauthd socket access)"
if grep -q "^submission" /etc/postfix/master.cf; then
  # Fix existing submission block to use no-chroot (n)
  sed -i '/^submission inet /s/\(submission inet n\s*-\s*\)y/\1n/' /etc/postfix/master.cf
  echo "    Submission block already present — ensured no-chroot"
else
  cat >> /etc/postfix/master.cf << 'MASTEREOF'
submission inet n       -       n       -       -       smtpd
  -o syslog_name=postfix/submission
  -o smtpd_tls_security_level=encrypt
  -o smtpd_sasl_auth_enable=yes
  -o smtpd_relay_restrictions=permit_sasl_authenticated,reject
  -o smtpd_recipient_restrictions=permit_sasl_authenticated,reject
  -o milter_macro_daemon_name=ORIGINATING
MASTEREOF
  echo "    Submission block added"
fi

echo "==> Creating SASL user: smtpuser"
MYHOSTNAME=$(postconf -h myhostname)
echo "${SMTP_PASSWORD}" | saslpasswd2 -c -u "${MYHOSTNAME}" smtpuser
chmod 644 /etc/sasldb2
adduser postfix sasl 2>/dev/null || true

echo "==> Enabling and restarting saslauthd"
systemctl enable saslauthd
systemctl restart saslauthd

echo "==> Restarting Postfix"
systemctl restart postfix

sleep 2

echo ""
echo "==> Service status"
systemctl is-active saslauthd postfix

echo "==> Testing port 587"
nc -z localhost 587 && echo "Port 587: OK" || echo "Port 587: FAIL (check master.cf)"

echo ""
echo "================================================"
echo "  SMTP AUTH CREDENTIALS"
echo "================================================"
echo "  Host:     $(hostname -f)"
echo "  Port:     587"
echo "  Username: smtpuser"
echo "  Password: ${SMTP_PASSWORD}"
echo "  Security: STARTTLS"
echo "================================================"
