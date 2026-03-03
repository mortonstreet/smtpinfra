#!/bin/bash
sendmail -f test@goopbob.pro -t << 'EOF'
To: camden.robertson001@gmail.com
From: test@goopbob.pro
Subject: SMTP Test from goopbob.pro
MIME-Version: 1.0
Content-Type: text/plain

Hey Camden,

This is a test email sent from a self-hosted Postfix server on goopbob.pro.

If you're reading this in your inbox (not spam), it's working!

- VPS Test
EOF
echo "Sent"
