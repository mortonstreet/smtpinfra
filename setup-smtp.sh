#!/bin/bash
set -e

echo "==> Installing packages"
DEBIAN_FRONTEND=noninteractive apt-get update -q
DEBIAN_FRONTEND=noninteractive apt-get install -y postfix opendkim opendkim-tools sasl2-bin libsasl2-modules

echo "==> Generating DKIM key"
mkdir -p /etc/opendkim/keys/goopbob.pro
if [ ! -f /etc/opendkim/keys/goopbob.pro/default.private ]; then
  opendkim-genkey -b 2048 -d goopbob.pro -D /etc/opendkim/keys/goopbob.pro -s default -v
fi
chown -R opendkim:opendkim /etc/opendkim/keys

echo "==> Setting hostname"
hostnamectl set-hostname mail.goopbob.pro

echo "==> Configuring OpenDKIM"
cat > /etc/opendkim.conf << 'EOF'
Syslog                  yes
SyslogSuccess           yes
LogWhy                  yes
Canonicalization        relaxed/simple
Domain                  goopbob.pro
Selector                default
Socket                  inet:12301@localhost
PidFile                 /run/opendkim/opendkim.pid
OversignHeaders         From
TrustAnchorFile         /usr/share/dns/root.key
UserID                  opendkim
KeyTable                /etc/opendkim/key.table
SigningTable            refile:/etc/opendkim/signing.table
ExternalIgnoreList      /etc/opendkim/trusted.hosts
InternalHosts           /etc/opendkim/trusted.hosts
EOF

cat > /etc/opendkim/key.table << 'EOF'
default._domainkey.goopbob.pro goopbob.pro:default:/etc/opendkim/keys/goopbob.pro/default.private
EOF
 
cat > /etc/opendkim/signing.table << 'EOF'
*@goopbob.pro default._domainkey.goopbob.pro
EOF

cat > /etc/opendkim/trusted.hosts << 'EOF'
127.0.0.1qq
localhost
mail.goopbob.pro
goopbob.pro
EOF

echo "==> Configuring Postfix"
postconf -e "myhostname = mail.goopbob.pro"
postconf -e "mydomain = goopbob.pro"
postconf -e "myorigin = \$mydomain"
postconf -e "inet_interfaces = all"
postconf -e "inet_protocols = ipv4"
postconf -e "mydestination = \$myhostname, localhost.\$mydomain, localhost"
postconf -e "mynetworks = 127.0.0.0/8"
postconf -e "relayhost ="
postconf -e "smtpd_banner = \$myhostname ESMTP"
postconf -e "smtp_tls_security_level = may"
postconf -e "smtpd_tls_security_level = may"
postconf -e "smtpd_tls_cert_file = /etc/ssl/certs/ssl-cert-snakeoil.pem"
postconf -e "smtpd_tls_key_file = /etc/ssl/private/ssl-cert-snakeoil.key"

# SASL authentication — allows relay from any IP with valid credentials
postconf -e "smtpd_sasl_auth_enable = yes"
postconf -e "smtpd_sasl_security_options = noanonymous"
postconf -e "smtpd_sasl_local_domain = \$myhostname"
postconf -e "broken_sasl_auth_clients = yes"
postconf -e "smtpd_recipient_restrictions = permit_sasl_authenticated, permit_mynetworks, reject_unauth_destination"

# Configure saslauthd to use sasldb (default socket, no chroot complications)
cat > /etc/default/saslauthd << 'EOF'
DESC="SASL Authentication Daemon"
NAME="saslauthd"
MECHANISMS="sasldb"
MECH_OPTIONS=""
THREADS=5
OPTIONS="-c -m /var/run/saslauthd"
EOF

# Configure SASL for Postfix — saslauthd via socket
# NOTE: submission port runs WITHOUT chroot (n flag) so it can reach /var/run/saslauthd/mux
mkdir -p /etc/postfix/sasl
cat > /etc/postfix/sasl/smtpd.conf << 'EOF'
pwcheck_method: saslauthd
mech_list: PLAIN LOGIN
EOF

postconf -e "smtpd_sasl_path = /var/run/saslauthd/mux"
postconf -e "smtpd_sasl_type = cyrus"

# Enable submission port 587 — no chroot (n) so smtpd can access saslauthd socket
grep -q "^submission" /etc/postfix/master.cf || cat >> /etc/postfix/master.cf << 'MASTEREOF'
submission inet n       -       n       -       -       smtpd
  -o syslog_name=postfix/submission
  -o smtpd_tls_security_level=encrypt
  -o smtpd_sasl_auth_enable=yes
  -o smtpd_relay_restrictions=permit_sasl_authenticated,reject
  -o smtpd_recipient_restrictions=permit_sasl_authenticated,reject
  -o milter_macro_daemon_name=ORIGINATING
MASTEREOF

# Create SMTP auth user — set password via SMTP_PASSWORD env var or generate one
if [ -z "${SMTP_PASSWORD}" ]; then
  SMTP_PASSWORD=$(openssl rand -base64 14 | tr -d '=+/' | head -c 18)
fi
echo "${SMTP_PASSWORD}" | saslpasswd2 -c -u "$(postconf -h myhostname)" smtpuser
chmod 644 /etc/sasldb2
adduser postfix sasl 2>/dev/null || true

# Wire OpenDKIM as a milter
postconf -e "milter_protocol = 6"
postconf -e "milter_default_action = accept"
postconf -e "smtpd_milters = inet:localhost:12301"
postconf -e "non_smtpd_milters = inet:localhost:12301"

echo "==> Restarting services"
systemctl enable saslauthd
systemctl restart saslauthd
systemctl restart opendkim
sleep 1
systemctl restart postfix

echo "==> Service status"
systemctl is-active saslauthd opendkim postfix

echo "==> Testing milter connection"
nc -z localhost 12301 && echo "OpenDKIM milter: OK" || echo "OpenDKIM milter: FAIL"

echo "==> Testing submission port 587"
nc -z localhost 587 && echo "Port 587: OK" || echo "Port 587: FAIL"

echo "==> DONE"

echo ""
echo "=== DKIM PUBLIC KEY (add to DNS) ==="
cat /etc/opendkim/keys/goopbob.pro/default.txt

echo ""
echo "=== SMTP AUTH CREDENTIALS ==="
echo "Host:     $(hostname -f)"
echo "Port:     587"
echo "Username: smtpuser"
echo "Password: ${SMTP_PASSWORD}"
echo "Security: STARTTLS"
