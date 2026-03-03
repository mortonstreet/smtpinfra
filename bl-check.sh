#!/bin/bash
for bl in zen.spamhaus.org bl.spamcop.net b.barracudacentral.org dnsbl.sorbs.net psbl.surriel.com ix.dnsbl.manitu.net; do
  r=$(dig +short 176.12.245.172.$bl 2>/dev/null)
  if [ -n "$r" ]; then
    echo "LISTED: $bl -> $r"
  else
    echo "clean: $bl"
  fi
done
