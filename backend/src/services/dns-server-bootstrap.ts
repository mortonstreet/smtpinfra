import type { HetznerFirewallRule } from '@/integrations/hetzner.integration'

/**
 * Cloud-init for a DNS-only host: PowerDNS, and nothing else.
 *
 * The estate's nameservers currently live on the mail server — ns1 and ns2 both
 * resolve to the same box that sends the mail. That coupling is why
 * deprovisioning takes all 90 domains off the internet rather than just
 * stopping mail, and it is why a rotation today is a 90-domain nameserver
 * migration instead of an MX edit.
 *
 * A host built from this serves DNS and has no mail stack at all: no Postfix,
 * no Dovecot, no OpenDKIM, no port 25. It cannot be burned by sending, because
 * it does not send.
 */

/**
 * Inbound rules for a nameserver.
 *
 * Deliberately narrower than the mail rules: 53 and SSH only. No 25, 587, 993
 * or 80 — a nameserver that answers on a mail port is a nameserver someone will
 * eventually try to relay through.
 *
 * The PowerDNS API stays on 127.0.0.1:8081 and is reached over SSH, so it is
 * never exposed here.
 */
export const DNS_SERVER_FIREWALL_RULES: HetznerFirewallRule[] = [
  {
    direction: 'in',
    protocol: 'tcp',
    port: '22',
    source_ips: ['0.0.0.0/0', '::/0'],
  },
  {
    direction: 'in',
    protocol: 'tcp',
    port: '53',
    source_ips: ['0.0.0.0/0', '::/0'],
  },
  {
    direction: 'in',
    protocol: 'udp',
    port: '53',
    source_ips: ['0.0.0.0/0', '::/0'],
  },
]

/**
 * Configure PowerDNS as an authoritative server.
 *
 * Idempotent throughout so it is safe to re-run on an existing host: the API
 * key is only generated when absent, the schema is created with IF NOT EXISTS,
 * and the config file is rewritten from scratch each time.
 */
export const buildPowerDnsSetupScript = (): string => `#!/usr/bin/env bash
set -euo pipefail

pdns_api_key_file=/etc/powerdns/smtpinfra-api-key
if [ ! -s "$pdns_api_key_file" ]; then
  install -d -m 0755 /etc/powerdns
  install -m 0600 -o root -g root /dev/null "$pdns_api_key_file"
  openssl rand -hex 24 > "$pdns_api_key_file"
fi
pdns_api_key="$(tr -d '\\n' < "$pdns_api_key_file")"

install -d -m 0755 /etc/powerdns/pdns.d
install -d -m 0755 /etc/systemd/resolved.conf.d
install -d -m 0755 /var/lib/powerdns

if [ ! -s /var/lib/powerdns/pdns.sqlite3 ]; then
  sqlite3 /var/lib/powerdns/pdns.sqlite3 <<'SMTPINFRA_PDNS_SCHEMA'
CREATE TABLE IF NOT EXISTS domains (id INTEGER PRIMARY KEY, name VARCHAR(255) NOT NULL COLLATE NOCASE, master VARCHAR(128) DEFAULT NULL, last_check INTEGER DEFAULT NULL, type VARCHAR(6) NOT NULL, notified_serial INTEGER DEFAULT NULL, options VARCHAR(65535) DEFAULT NULL, catalog VARCHAR(255) DEFAULT NULL, account VARCHAR(40) DEFAULT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS name_index ON domains(name);
CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, domain_id INTEGER DEFAULT NULL, name VARCHAR(255) DEFAULT NULL, type VARCHAR(10) DEFAULT NULL, content VARCHAR(65535) DEFAULT NULL, ttl INTEGER DEFAULT NULL, prio INTEGER DEFAULT NULL, disabled BOOLEAN DEFAULT 0, ordername VARCHAR(255), auth BOOL DEFAULT 1);
CREATE INDEX IF NOT EXISTS rec_name_index ON records(name);
CREATE INDEX IF NOT EXISTS nametype_index ON records(name,type);
CREATE INDEX IF NOT EXISTS domain_id ON records(domain_id);
CREATE TABLE IF NOT EXISTS supermasters (ip VARCHAR(64) NOT NULL, nameserver VARCHAR(255) NOT NULL COLLATE NOCASE, account VARCHAR(40) NOT NULL);
CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY, domain_id INTEGER NOT NULL, name VARCHAR(255) NOT NULL, type VARCHAR(10) NOT NULL, modified_at INTEGER NOT NULL, account VARCHAR(40) DEFAULT NULL, comment VARCHAR(65535) NOT NULL);
CREATE INDEX IF NOT EXISTS comments_name_type_idx ON comments(name, type);
CREATE INDEX IF NOT EXISTS comments_order_idx ON comments(domain_id, modified_at);
CREATE TABLE IF NOT EXISTS domainmetadata (id INTEGER PRIMARY KEY, domain_id INT NOT NULL, kind VARCHAR(32), content TEXT);
CREATE INDEX IF NOT EXISTS domainmetadata_idx ON domainmetadata(domain_id, kind);
CREATE TABLE IF NOT EXISTS cryptokeys (id INTEGER PRIMARY KEY, domain_id INT NOT NULL, flags INT NOT NULL, active BOOL, published BOOL DEFAULT 1, content TEXT);
CREATE INDEX IF NOT EXISTS domainidindex ON cryptokeys(domain_id);
CREATE TABLE IF NOT EXISTS tsigkeys (id INTEGER PRIMARY KEY, name VARCHAR(255), algorithm VARCHAR(50), secret VARCHAR(255));
CREATE UNIQUE INDEX IF NOT EXISTS namealgoindex ON tsigkeys(name, algorithm);
SMTPINFRA_PDNS_SCHEMA
fi

chown -R pdns:pdns /var/lib/powerdns

# systemd-resolved binds :53 by default and would fight PowerDNS for the port.
cat > /etc/systemd/resolved.conf.d/smtpinfra.conf <<'SMTPINFRA_RESOLVED_CONF'
[Resolve]
DNSStubListener=no
SMTPINFRA_RESOLVED_CONF
systemctl restart systemd-resolved || true

# Distro defaults in pdns.d would otherwise override ours.
install -d -m 0755 /etc/powerdns/pdns.d.disabled
for pdns_conf in /etc/powerdns/pdns.d/*.conf; do
  [ "$pdns_conf" = "/etc/powerdns/pdns.d/smtpinfra.conf" ] && continue
  [ -f "$pdns_conf" ] || continue
  mv "$pdns_conf" "/etc/powerdns/pdns.d.disabled/$(basename "$pdns_conf").disabled"
done

cat > /etc/powerdns/pdns.d/smtpinfra.conf <<SMTPINFRA_PDNS_CONF
launch=gsqlite3
gsqlite3-database=/var/lib/powerdns/pdns.sqlite3
local-address=0.0.0.0
local-port=53
webserver=yes
webserver-address=127.0.0.1
webserver-port=8081
webserver-allow-from=127.0.0.1,::1
api=yes
api-key=$pdns_api_key
# Authoritative only. Answering recursive queries for strangers would make
# this host an amplification reflector and get the IP blocklisted quickly.
disable-axfr=yes
version-string=anonymous
SMTPINFRA_PDNS_CONF

systemctl enable pdns
systemctl restart pdns
`

const indent = (text: string, spaces: number) =>
  text
    .split('\n')
    .map((line) => (line.length > 0 ? ' '.repeat(spaces) + line : line))
    .join('\n')

/**
 * Full cloud-init for a nameserver host.
 *
 * `fqdn` becomes the hostname and must match the PTR that gets set on the IP,
 * so the nameserver's own name forward- and reverse-confirms.
 */
export const buildDnsServerCloudInit = (fqdn: string): string => `#cloud-config
hostname: ${fqdn}
fqdn: ${fqdn}
preserve_hostname: false

package_update: true
package_upgrade: false
packages:
  - pdns-server
  - pdns-backend-sqlite3
  - sqlite3
  - ufw
  - fail2ban
  - openssl

write_files:
  - path: /usr/local/sbin/smtpinfra-configure-powerdns
    owner: root:root
    permissions: '0755'
    content: |
${indent(buildPowerDnsSetupScript(), 6)}

runcmd:
  # Order matters: load the kernel module and allow SSH before enabling ufw,
  # or the box locks itself out and needs rescue mode to recover.
  - modprobe ip_tables || true
  - ufw --force reset
  - ufw default deny incoming
  - ufw default allow outgoing
  - ufw allow 22/tcp
  - ufw allow 53/tcp
  - ufw allow 53/udp
  - ufw --force enable
  - /usr/local/sbin/smtpinfra-configure-powerdns
  - systemctl enable fail2ban
  - systemctl restart fail2ban
  - date -u +%%Y-%%m-%%dT%%H:%%M:%%SZ > /var/log/dns-bootstrap-complete
`
