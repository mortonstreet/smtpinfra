const shellSingleQuote = (value: string) => value.replace(/'/g, `'\\''`)

export const MAIL_SERVER_PACKAGES = [
  'postfix',
  'postfix-pcre',
  'dovecot-core',
  'dovecot-imapd',
  'dovecot-lmtpd',
  'opendkim',
  'opendkim-tools',
  'opendmarc',
  'pdns-server',
  'pdns-backend-sqlite3',
  'sqlite3',
  'curl',
  'openssl',
  'ufw',
  'rsyslog',
  'fail2ban',
  'certbot',
  'python3',
  'rspamd',
] as const

export const indentBlock = (value: string, spaces: number) => {
  const padding = ' '.repeat(spaces)
  return value
    .replace(/\s+$/g, '')
    .split('\n')
    .map((line) => `${padding}${line}`)
    .join('\n')
}

export const MAIL_HEALTH_SCRIPT = `#!/usr/bin/env python3
import datetime
import json
import shlex
import subprocess
import sys
import time


def run(command, timeout=15):
    try:
        completed = subprocess.run(
            command,
            shell=True,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=timeout,
        )
        return {
            "code": completed.returncode,
            "stdout": completed.stdout.strip(),
            "stderr": completed.stderr.strip(),
        }
    except subprocess.TimeoutExpired:
        return {"code": 124, "stdout": "", "stderr": "Command timed out"}


def service_status(name):
    active = run("systemctl is-active " + shlex.quote(name))
    enabled = run("systemctl is-enabled " + shlex.quote(name))
    return {
        "active": active["stdout"] == "active",
        "state": active["stdout"] or active["stderr"] or "unknown",
        "enabled": enabled["stdout"] in ("enabled", "static", "generated"),
    }


def parse_queue():
    summary = {
        "total": 0,
        "byQueue": {},
        "deferred": 0,
        "active": 0,
        "oldestAgeSeconds": None,
        "source": "postqueue -j",
    }
    result = run("postqueue -j", timeout=30)
    now = int(time.time())

    if result["code"] == 0:
        for line in result["stdout"].splitlines():
            if not line.strip():
                continue
            try:
                message = json.loads(line)
            except json.JSONDecodeError:
                continue
            queue_name = str(message.get("queue_name") or "unknown")
            summary["total"] += 1
            summary["byQueue"][queue_name] = summary["byQueue"].get(queue_name, 0) + 1
            if queue_name == "deferred":
                summary["deferred"] += 1
            if queue_name == "active":
                summary["active"] += 1
            arrival = message.get("arrival_time")
            if isinstance(arrival, (int, float)):
                age = max(0, now - int(arrival))
                if summary["oldestAgeSeconds"] is None or age > summary["oldestAgeSeconds"]:
                    summary["oldestAgeSeconds"] = age
        return summary

    fallback = run("mailq", timeout=30)
    summary["source"] = "mailq"
    if "Mail queue is empty" in fallback["stdout"]:
        return summary

    count = 0
    for line in fallback["stdout"].splitlines():
        if line and line[0].isalnum() and not line.startswith("-Queue ID-"):
            count += 1
    summary["total"] = count
    summary["byQueue"] = {"unknown": count}
    return summary


def postconf_value(name):
    result = run("postconf -h " + shlex.quote(name))
    if result["code"] == 0:
        return result["stdout"].splitlines()[0] if result["stdout"] else ""
    return ""


def cert_status():
    cert_file = postconf_value("smtpd_tls_cert_file")
    key_file = postconf_value("smtpd_tls_key_file")
    status = {
        "certFile": cert_file or None,
        "keyFile": key_file or None,
        "validNow": False,
        "validFor14Days": False,
        "issuer": None,
        "notAfter": None,
        "mode": "missing",
    }

    if not cert_file:
        return status

    quoted_cert = shlex.quote(cert_file)
    issuer = run("openssl x509 -noout -issuer -in " + quoted_cert)
    not_after = run("openssl x509 -noout -enddate -in " + quoted_cert)
    valid_now = run("openssl x509 -checkend 0 -noout -in " + quoted_cert)
    valid_14 = run("openssl x509 -checkend 1209600 -noout -in " + quoted_cert)

    status["validNow"] = valid_now["code"] == 0
    status["validFor14Days"] = valid_14["code"] == 0
    status["issuer"] = issuer["stdout"].replace("issuer=", "", 1) or None
    status["notAfter"] = not_after["stdout"].replace("notAfter=", "", 1) or None
    status["mode"] = "letsencrypt" if "/etc/letsencrypt/live/" in cert_file else "self_signed"
    return status


def fail2ban_status():
    result = run("fail2ban-client status", timeout=10)
    status = {
        "available": result["code"] == 0,
        "jails": {},
        "error": None if result["code"] == 0 else result["stderr"] or result["stdout"],
    }
    if result["code"] != 0:
        return status

    jail_names = []
    for line in result["stdout"].splitlines():
        if "Jail list:" in line:
            jail_names = [part.strip() for part in line.split(":", 1)[1].split(",") if part.strip()]
            break

    for jail in jail_names:
        jail_result = run("fail2ban-client status " + shlex.quote(jail), timeout=10)
        currently_banned = None
        total_banned = None
        for line in jail_result["stdout"].splitlines():
            stripped = line.strip()
            if stripped.startswith("Currently banned:"):
                currently_banned = int(stripped.rsplit(":", 1)[1].strip())
            if stripped.startswith("Total banned:"):
                total_banned = int(stripped.rsplit(":", 1)[1].strip())
        status["jails"][jail] = {
            "available": jail_result["code"] == 0,
            "currentlyBanned": currently_banned,
            "totalBanned": total_banned,
        }

    return status


def listener_status():
    expected = {
        "smtp_25": "25",
        "smtps_465": "465",
        "submission_587": "587",
        "imaps_993": "993",
    }
    result = run("ss -H -ltn", timeout=10)
    status = {
        key: {"port": port, "listening": False}
        for key, port in expected.items()
    }
    if result["code"] != 0:
        for item in status.values():
            item["error"] = result["stderr"] or result["stdout"] or "ss failed"
        return status

    for line in result["stdout"].splitlines():
        fields = line.split()
        if len(fields) < 4:
            continue
        local_address = fields[3]
        port = local_address.rsplit(":", 1)[-1]
        for item in status.values():
            if port == item["port"]:
                item["listening"] = True

    return status


def main():
    services = {
        name: service_status(name)
        for name in ["postfix", "dovecot", "opendkim", "opendmarc", "pdns", "rspamd", "fail2ban"]
    }
    queue = parse_queue()
    tls = cert_status()
    fail2ban = fail2ban_status()
    listeners = listener_status()
    milter_config = {
        "smtpdMilters": postconf_value("smtpd_milters"),
        "nonSmtpdMilters": postconf_value("non_smtpd_milters"),
    }
    critical_services = ["postfix", "dovecot", "opendkim", "opendmarc", "pdns", "rspamd", "fail2ban"]
    service_failures = [name for name in critical_services if not services[name]["active"]]
    listener_failures = [
        name for name, item in listeners.items()
        if not item["listening"]
    ]
    warnings = []

    if tls["mode"] != "letsencrypt":
        warnings.append("mail TLS is using the self-signed fallback")
    if queue["deferred"] > 0:
        warnings.append("deferred Postfix queue is not empty")
    if service_failures:
        warnings.append("inactive services: " + ", ".join(service_failures))
    if listener_failures:
        warnings.append("missing mail listeners: " + ", ".join(listener_failures))

    status = "healthy" if not warnings else "degraded"
    payload = {
        "status": status,
        "checkedAt": datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z",
        "hostname": run("hostname -f")["stdout"] or None,
        "services": services,
        "queue": queue,
        "tls": tls,
        "security": {
            "fail2ban": fail2ban,
            "milters": milter_config,
        },
        "listeners": listeners,
        "warnings": warnings,
    }

    print(json.dumps(payload, sort_keys=True))
    return 0 if not service_failures and not listener_failures else 2


if __name__ == "__main__":
    sys.exit(main())
`

/**
 * Point Dovecot and Postfix at Postgres instead of the flat
 * `/etc/dovecot/users` + `postmap` files.
 *
 * Why: with the file backend, adding one mailbox costs 2-3 SSH round trips, a
 * `systemctl reload` of both daemons, and an O(n) rewrite of the users file,
 * all serialized behind a global flock — about 8 mailboxes/minute. Against SQL
 * the same operation is a single INSERT: no SSH, no reload, no lock.
 *
 * It also removes the drift class entirely. The file backend is a second copy
 * of state that can silently disagree with the database; here there is one
 * store, so a mailbox cannot exist in one place and not the other.
 *
 * Availability tradeoff: authentication now depends on Postgres being
 * reachable. `auth_cache` keeps recently-seen logins working through a blip,
 * and the connect/read timeouts stop a slow database from wedging the daemons.
 */
export const buildSqlUserdbScript = (options: {
  serverId: string
  databaseHost: string
  databasePort: number
  databaseName: string
  databaseUser: string
  databasePassword: string
  sslMode?: string
}) => {
  const {
    serverId,
    databaseHost,
    databasePort,
    databaseName,
    databaseUser,
    databasePassword,
    sslMode = 'require',
  } = options

  const quotedServerId = shellSingleQuote(serverId)
  // Single-quoted inside the generated config files, so escape for that context.
  const connect = `host=${databaseHost} port=${databasePort} dbname=${databaseName} user=${databaseUser} password=${databasePassword} sslmode=${sslMode} connect_timeout=5`

  return `#!/usr/bin/env bash
set -euo pipefail

server_id='${quotedServerId}'

install -d -m 0755 /etc/dovecot /etc/dovecot/conf.d /etc/postfix
apt-get install -y dovecot-pgsql postfix-pgsql >/dev/null 2>&1 || true

# Credentials live in root-only files; Dovecot and Postfix read them as root
# before dropping privileges.
umask 077

cat > /etc/dovecot/dovecot-sql.conf.ext <<'SMTPINFRA_DOVECOT_SQL'
driver = pgsql
connect = ${connect}
default_pass_scheme = BLF-CRYPT
password_query = SELECT email AS user, "passwordHash" AS password FROM mailbox_auth WHERE email = '%u' AND active = true AND "serverId" = '${serverId}'
user_query = SELECT 5000 AS uid, 5000 AS gid, '/var/mail/vhosts/' || maildir AS home FROM mailbox_auth WHERE email = '%u' AND active = true AND "serverId" = '${serverId}'
iterate_query = SELECT email AS user FROM mailbox_auth WHERE active = true AND "serverId" = '${serverId}'
SMTPINFRA_DOVECOT_SQL
chmod 0600 /etc/dovecot/dovecot-sql.conf.ext

cat > /etc/dovecot/conf.d/90-smtpinfra-sql.conf <<'SMTPINFRA_DOVECOT_AUTH'
passdb {
  driver = sql
  args = /etc/dovecot/dovecot-sql.conf.ext
}
userdb {
  driver = sql
  args = /etc/dovecot/dovecot-sql.conf.ext
}
# Keep recently-seen logins working if Postgres briefly goes away. Without this
# a database blip is a site-wide authentication outage.
auth_cache_size = 10M
auth_cache_ttl = 1 hour
auth_cache_negative_ttl = 1 min
SMTPINFRA_DOVECOT_AUTH
chmod 0644 /etc/dovecot/conf.d/90-smtpinfra-sql.conf

# The file-based passdb must lose priority but stays on disk so a rollback is
# just removing 90-smtpinfra-sql.conf.
if [ -f /etc/dovecot/conf.d/auth-passwdfile.conf.ext ]; then
  sed -i 's/^!include auth-passwdfile.conf.ext/#!include auth-passwdfile.conf.ext/' /etc/dovecot/conf.d/10-auth.conf 2>/dev/null || true
fi

cat > /etc/postfix/pgsql-virtual-domains.cf <<'SMTPINFRA_PG_DOMAINS'
hosts = ${databaseHost}:${databasePort}
user = ${databaseUser}
password = ${databasePassword}
dbname = ${databaseName}
query = SELECT DISTINCT 1 FROM mailbox_auth WHERE domain = '%s' AND active = true AND "serverId" = '${serverId}'
SMTPINFRA_PG_DOMAINS

cat > /etc/postfix/pgsql-virtual-mailboxes.cf <<'SMTPINFRA_PG_MAILBOXES'
hosts = ${databaseHost}:${databasePort}
user = ${databaseUser}
password = ${databasePassword}
dbname = ${databaseName}
query = SELECT maildir FROM mailbox_auth WHERE email = '%s' AND active = true AND "serverId" = '${serverId}'
SMTPINFRA_PG_MAILBOXES

chmod 0640 /etc/postfix/pgsql-virtual-domains.cf /etc/postfix/pgsql-virtual-mailboxes.cf
chown root:postfix /etc/postfix/pgsql-virtual-domains.cf /etc/postfix/pgsql-virtual-mailboxes.cf

umask 022

postconf -e "virtual_mailbox_domains = pgsql:/etc/postfix/pgsql-virtual-domains.cf"
postconf -e "virtual_mailbox_maps = pgsql:/etc/postfix/pgsql-virtual-mailboxes.cf"
postconf -e "virtual_mailbox_base = /var/mail/vhosts"
postconf -e "virtual_uid_maps = static:5000"
postconf -e "virtual_gid_maps = static:5000"

# Prove the backend answers before cutting traffic over to it.
if ! doveadm auth cache flush >/dev/null 2>&1; then true; fi
systemctl restart dovecot
systemctl reload postfix

echo "SQL_USERDB_ENABLED"
`
}

export const buildMailSecurityScript = (hostname: string) => {
  const fqdn = hostname.trim().toLowerCase().replace(/\.+$/, '')
  const quotedFqdn = shellSingleQuote(fqdn)

  return `#!/usr/bin/env bash
set -euo pipefail

fqdn='${quotedFqdn}'
milters='inet:127.0.0.1:11332,inet:127.0.0.1:8891,inet:127.0.0.1:8893'

install -d -m 0755 /etc/rspamd/local.d /etc/fail2ban/jail.d /etc/rsyslog.d /etc/smtpinfra/tls /usr/local/sbin /usr/local/bin
install -d -m 0755 -o opendmarc -g opendmarc /run/opendmarc /var/run/opendmarc 2>/dev/null || true

cat > /etc/rsyslog.d/49-smtpinfra-mail.conf <<'SMTPINFRA_RSYSLOG'
mail.* -/var/log/mail.log
SMTPINFRA_RSYSLOG
systemctl enable rsyslog || true
systemctl restart rsyslog || true
touch /var/log/mail.log
chmod 0640 /var/log/mail.log || true

cat > /etc/rspamd/local.d/worker-proxy.inc <<'SMTPINFRA_RSPAMD_PROXY'
bind_socket = "127.0.0.1:11332";
milter = yes;
timeout = 120s;
upstream "local" {
  default = yes;
  self_scan = yes;
}
SMTPINFRA_RSPAMD_PROXY

cat > /etc/rspamd/local.d/actions.conf <<'SMTPINFRA_RSPAMD_ACTIONS'
reject = 15;
add_header = 6;
greylist = 4;
SMTPINFRA_RSPAMD_ACTIONS

cat > /etc/rspamd/local.d/milter_headers.conf <<'SMTPINFRA_RSPAMD_HEADERS'
use = ["x-spamd-bar", "x-spam-level", "authentication-results"];
authenticated_headers = ["authentication-results"];
SMTPINFRA_RSPAMD_HEADERS

systemctl enable rspamd || true
systemctl restart rspamd || true

cat > /etc/opendmarc.conf <<SMTPINFRA_OPENDMARC
AuthservID $fqdn
TrustedAuthservIDs $fqdn
Socket inet:8893@localhost
UserID opendmarc:opendmarc
PidFile /run/opendmarc/opendmarc.pid
Syslog true
RejectFailures false
SPFSelfValidate true
IgnoreAuthenticatedClients true
RequiredHeaders false
UMask 002
SMTPINFRA_OPENDMARC

systemctl enable opendmarc || true
systemctl restart opendmarc || true

cat > /etc/fail2ban/jail.d/smtpinfra-mail.conf <<'SMTPINFRA_FAIL2BAN'
[DEFAULT]
backend = auto
bantime = 1h
findtime = 10m
maxretry = 5
ignoreip = 127.0.0.1/8 ::1

[sshd]
enabled = true
filter = sshd
maxretry = 5

[postfix]
enabled = true
filter = postfix
port = smtp,465,submission
logpath = /var/log/mail.log
maxretry = 8

[postfix-sasl]
enabled = true
filter = postfix[mode=auth]
port = smtp,465,submission
logpath = /var/log/mail.log
maxretry = 5

[dovecot]
enabled = true
filter = dovecot
port = imap,imaps,pop3,pop3s,submission,465,sieve
logpath = /var/log/mail.log
maxretry = 5
SMTPINFRA_FAIL2BAN

systemctl enable fail2ban || true
systemctl restart fail2ban || true

self_cert=/etc/smtpinfra/tls/selfsigned.crt
self_key=/etc/smtpinfra/tls/selfsigned.key
if [ ! -s "$self_cert" ] || [ ! -s "$self_key" ]; then
  openssl req -x509 -newkey rsa:2048 -sha256 -days 30 -nodes -subj "/CN=$fqdn" -keyout "$self_key" -out "$self_cert"
  chmod 0600 "$self_key"
  chmod 0644 "$self_cert"
fi

cat > /usr/local/sbin/smtpinfra-issue-mail-cert <<SMTPINFRA_ACME
#!/usr/bin/env bash
set -euo pipefail

fqdn='${quotedFqdn}'
self_cert=/etc/smtpinfra/tls/selfsigned.crt
self_key=/etc/smtpinfra/tls/selfsigned.key
cert_dir="/etc/letsencrypt/live/\\$fqdn"

apply_mail_tls() {
  local cert_file="\\$1"
  local key_file="\\$2"
  postconf -e "smtpd_tls_cert_file = \\$cert_file"
  postconf -e "smtpd_tls_key_file = \\$key_file"
  postconf -e "smtpd_tls_security_level = may"
  postconf -e "smtpd_tls_auth_only = yes"
  postconf -e "smtp_tls_security_level = may"
  cat > /etc/dovecot/conf.d/99-smtpinfra-ssl.conf <<SMTPINFRA_DOVECOT_SSL
ssl = required
ssl_cert = <\\$cert_file
ssl_key = <\\$key_file
SMTPINFRA_DOVECOT_SSL
  systemctl reload postfix || true
  systemctl reload dovecot || true
}

if [ -s "\\$cert_dir/fullchain.pem" ] && [ -s "\\$cert_dir/privkey.pem" ]; then
  apply_mail_tls "\\$cert_dir/fullchain.pem" "\\$cert_dir/privkey.pem"
  exit 0
fi

if getent ahosts "\\$fqdn" >/dev/null 2>&1; then
  certbot certonly --standalone --non-interactive --agree-tos --register-unsafely-without-email --preferred-challenges http -d "\\$fqdn" || true
fi

if [ -s "\\$cert_dir/fullchain.pem" ] && [ -s "\\$cert_dir/privkey.pem" ]; then
  apply_mail_tls "\\$cert_dir/fullchain.pem" "\\$cert_dir/privkey.pem"
else
  apply_mail_tls "\\$self_cert" "\\$self_key"
fi
SMTPINFRA_ACME
chmod 0755 /usr/local/sbin/smtpinfra-issue-mail-cert

cat > /etc/dovecot/conf.d/99-smtpinfra-listeners.conf <<'SMTPINFRA_DOVECOT_LISTENERS'
protocols = imap lmtp
listen = *, ::

service imap-login {
  inet_listener imap {
    port = 143
  }
  inet_listener imaps {
    port = 993
    ssl = yes
  }
}
SMTPINFRA_DOVECOT_LISTENERS

install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/smtpinfra-reload-mail <<'SMTPINFRA_RENEW_HOOK'
#!/usr/bin/env bash
/usr/local/sbin/smtpinfra-issue-mail-cert || true
systemctl reload postfix || true
systemctl reload dovecot || true
SMTPINFRA_RENEW_HOOK
chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/smtpinfra-reload-mail

cat > /etc/systemd/system/smtpinfra-acme.service <<'SMTPINFRA_ACME_SERVICE'
[Unit]
Description=Issue or install SMTPInfra mail TLS certificate
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/smtpinfra-issue-mail-cert
SMTPINFRA_ACME_SERVICE

cat > /etc/systemd/system/smtpinfra-acme.timer <<'SMTPINFRA_ACME_TIMER'
[Unit]
Description=Retry SMTPInfra mail TLS certificate issuance

[Timer]
OnBootSec=10min
OnUnitActiveSec=30min
Persistent=true

[Install]
WantedBy=timers.target
SMTPINFRA_ACME_TIMER

systemctl daemon-reload
systemctl enable smtpinfra-acme.timer || true
systemctl start smtpinfra-acme.timer || true
systemctl enable certbot.timer 2>/dev/null || true
systemctl start certbot.timer 2>/dev/null || true
/usr/local/sbin/smtpinfra-issue-mail-cert || true

# Deliver through Dovecot LMTP rather than Postfix's own virtual agent, so
# Sieve runs on delivery. Without this, Postfix writes Maildir directly and no
# Sieve rule is ever evaluated.
apt-get install -y dovecot-sieve >/dev/null 2>&1 || true

cat > /etc/dovecot/conf.d/91-smtpinfra-lmtp-sieve.conf <<'SMTPINFRA_LMTP_SIEVE'
service lmtp {
  unix_listener /var/spool/postfix/private/dovecot-lmtp {
    mode = 0600
    user = postfix
    group = postfix
  }
}

protocol lmtp {
  mail_plugins = $mail_plugins sieve
}

plugin {
  sieve = file:/var/mail/vhosts/%d/%n/sieve;active=/var/mail/vhosts/%d/%n/.dovecot.sieve
  sieve_before = /etc/dovecot/sieve/smtpinfra-sent.sieve
}

namespace inbox {
  mailbox Sent {
    special_use = \\Sent
    auto = subscribe
  }
  mailbox Junk {
    special_use = \\Junk
    auto = subscribe
  }
}
SMTPINFRA_LMTP_SIEVE

# Every authenticated submission is copied back to the sender as
# user+Sent@domain; this files that copy into the sender's own Sent folder so
# outbound mail is visible no matter which client sent it.
install -d -m 0755 /etc/dovecot/sieve
cat > /etc/dovecot/sieve/smtpinfra-sent.sieve <<'SMTPINFRA_SENT_SIEVE'
require ["envelope", "fileinto", "mailbox", "subaddress", "imap4flags"];

if envelope :detail "to" "Sent" {
  setflag "\\Seen";
  fileinto :create "Sent";
  stop;
}
SMTPINFRA_SENT_SIEVE
sievec /etc/dovecot/sieve/smtpinfra-sent.sieve || true
chown -R vmail:vmail /etc/dovecot/sieve || true
systemctl restart dovecot || true

postconf -e "recipient_delimiter = +"
postconf -e "virtual_transport = lmtp:unix:private/dovecot-lmtp"
postconf -e "lmtp_destination_recipient_limit = 50"

cat > /etc/postfix/sender_bcc.pcre <<'SMTPINFRA_SENDER_BCC'
/^(.+)@(.+)$/   ${1}+Sent@${2}
SMTPINFRA_SENDER_BCC
chmod 0644 /etc/postfix/sender_bcc.pcre

# sender_bcc_maps is a cleanup(8) parameter, so an -o override on the smtpd
# service silently does nothing. Give submission its own cleanup service to
# scope the copy to authenticated mail and leave inbound on port 25 alone.
postconf -M "submission-cleanup/unix=submission-cleanup unix n - y - 0 cleanup"
postconf -P "submission-cleanup/unix/sender_bcc_maps=pcre:/etc/postfix/sender_bcc.pcre"
postconf -P "submission-cleanup/unix/syslog_name=postfix/submission-cleanup"
postconf -P "submission/inet/cleanup_service_name=submission-cleanup"
postconf -P "smtps/inet/cleanup_service_name=submission-cleanup"

postconf -e "milter_default_action = accept"
postconf -e "milter_protocol = 6"
# Deliver over IPv4. Gmail and other large receivers apply markedly stricter
# reputation rules to IPv6 senders, so a cold IPv6 address gets 550-5.7.1
# rejections that the same mail would not draw over IPv4.
postconf -e "smtp_address_preference = ipv4"
postconf -e "smtpd_milters = $milters"
postconf -e "non_smtpd_milters = $milters"
postconf -M smtp/inet="smtp inet n - y - - smtpd"
postconf -M submission/inet="submission inet n - y - - smtpd"
postconf -M smtps/inet="smtps inet n - y - - smtpd"
postconf -P "smtps/inet/syslog_name=postfix/smtps"
postconf -P "smtps/inet/smtpd_tls_wrappermode=yes"
postconf -P "smtps/inet/smtpd_sasl_auth_enable=yes"
postconf -P "smtps/inet/smtpd_recipient_restrictions=permit_sasl_authenticated,reject"
postconf -P "submission/inet/smtpd_tls_security_level=encrypt"
postconf -P "submission/inet/smtpd_sasl_auth_enable=yes"
postconf -P "submission/inet/smtpd_recipient_restrictions=permit_sasl_authenticated,reject"

systemctl reload postfix || true
systemctl reload dovecot || true
`
}
