-- Record the SSH user for each DNS target.
--
-- Mail servers are provisioned with a `provision` user. DNS hosts are not: they
-- are built with the Hetzner account keys installed for root and no `provision`
-- user exists on them. `resolveDbPowerDnsTargets` emitted `{host, port}` with no
-- username, `execSsh` fell through to its `provision` default, and every
-- PowerDNS zone write to a nameserver failed authentication.
--
-- The symptom was misleading: the rotation reported "Published DKIM record
-- failed verification - mail from this domain will fail DKIM at every receiver",
-- which reads as a DNS or key problem rather than as being unable to log in.
-- Repeated failed auths then tripped the sshd fail2ban jail, so the error
-- alternated with ECONNREFUSED.
--
-- Defaults to `provision` so existing mail-server targets keep working.
ALTER TABLE "dns_target"
  ADD COLUMN IF NOT EXISTS "username" TEXT NOT NULL DEFAULT 'provision';
