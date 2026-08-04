# Dev-only stand-in for a provisioned mail server's PowerDNS.
#
# The backend never talks to PowerDNS over the network — the real servers bind
# the API to 127.0.0.1, so the app SSHes in as `provision` and curls the API
# locally. This image reproduces that shape so the DNS publishing path can be
# exercised for real, without a live VPS.
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      pdns-server \
      pdns-backend-sqlite3 \
      sqlite3 \
      openssh-server \
      sudo \
      curl \
      ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# sshd needs this to exist at runtime.
RUN mkdir -p /run/sshd

COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

EXPOSE 22

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
