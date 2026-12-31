#!/usr/bin/env bash
# One-time server setup (Amazon Linux 2023 with nginx). Safe to run again.
# Usage: sudo ./setup.sh <hostname> <https repo url>
set -euo pipefail
HOST=${1:?hostname}; REPO=${2:?repo url}
[[ $HOST =~ ^[a-z0-9.-]+$ && $REPO =~ ^https://github\.com/[A-Za-z0-9._/-]+$ ]] || { echo "bad hostname or repo"; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd)
CONF=/etc/nginx/conf.d/zz-hawa-guitar.conf # "zz" keeps it last, so other sites keep their defaults

id hawa &>/dev/null || useradd --system --home-dir /srv/hawa-guitar --shell /sbin/nologin hawa
install -d -o hawa -g hawa -m 755 /srv/hawa-guitar
install -d -m 755 /srv/hawa-acme
install -m 755 "$HERE/pull.sh" /usr/local/bin/hawa-pull
echo "REPO=$REPO" > /etc/hawa-guitar.env

cat > /etc/systemd/system/hawa-pull.service <<EOF
[Unit]
Description=Update Hawa Guitar from its release branch
Wants=network-online.target
After=network-online.target
[Service]
Type=oneshot
User=hawa
EnvironmentFile=/etc/hawa-guitar.env
ExecStart=/usr/local/bin/hawa-pull
TimeoutStartSec=300
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/srv/hawa-guitar
EOF
cat > /etc/systemd/system/hawa-pull.timer <<EOF
[Unit]
Description=Check for a new Hawa Guitar release every minute
[Timer]
OnBootSec=1min
OnUnitInactiveSec=1min
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl start hawa-pull.service
systemctl enable --now hawa-pull.timer

reload() { nginx -t && systemctl reload nginx; }
http_block() { cat <<EOF
server {
    listen 80;
    server_name $HOST;
    location /.well-known/acme-challenge/ { root /srv/hawa-acme; }
    location / { return 301 https://\$host\$request_uri; }
}
EOF
}
if [ ! -f "/etc/letsencrypt/live/$HOST/fullchain.pem" ]; then
  http_block > $CONF; reload
  [ -x /opt/certbot/bin/certbot ] || { python3 -m venv /opt/certbot; /opt/certbot/bin/pip install --quiet --no-cache-dir certbot; }
  /opt/certbot/bin/certbot certonly --webroot -w /srv/hawa-acme -d "$HOST" --non-interactive --agree-tos --register-unsafely-without-email --deploy-hook "systemctl reload nginx"
fi
{ http_block; sed "s/__HOST__/$HOST/g" "$HERE/nginx.conf"; } > $CONF
reload

cat > /etc/systemd/system/hawa-certbot.service <<EOF
[Unit]
Description=Renew the Hawa Guitar certificate
[Service]
Type=oneshot
ExecStart=/opt/certbot/bin/certbot renew --quiet --cert-name $HOST
EOF
cat > /etc/systemd/system/hawa-certbot.timer <<EOF
[Unit]
Description=Renew the Hawa Guitar certificate twice a day
[Timer]
OnCalendar=*-*-* 03,15:20
RandomizedDelaySec=1h
Persistent=true
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now hawa-certbot.timer
echo "Ready: https://$HOST"
