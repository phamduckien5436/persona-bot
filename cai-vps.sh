#!/usr/bin/env bash
# Cài hoặc cập nhật trên VPS Linux: sudo ./cai-vps.sh kho.example.com
set -euo pipefail
cd "$(dirname "$0")"
die() { echo "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "Hãy chạy bằng sudo."
command -v docker >/dev/null && docker compose version >/dev/null 2>&1 || die "Chưa có Docker. Cài theo https://docs.docker.com/engine/install/ rồi chạy lại."

get() { [ -f .env ] && sed -n "s/^$1=//p" .env | tail -n1 || true; }
domain="${1:-$(get DOMAIN)}"
[[ "$domain" =~ ^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]] || die "Cách dùng: sudo ./cai-vps.sh <tên miền>, ví dụ kho.example.com (không có https://)."

umask 077
touch .env
put() { [ -n "$(get "$1")" ] || echo "$1=$2" >> .env; }
[ "$(get DOMAIN)" = "$domain" ] || { sed -i '/^DOMAIN=/d' .env; echo "DOMAIN=$domain" >> .env; }
put APP_PASSWORD "$(od -An -N18 -tx1 /dev/urandom | tr -d ' \n')"
put APP_PORT 3000

# VPS đã có Nginx, Apache... giữ cổng 80 hoặc 443 thì không được giành cổng của nó.
own_https=1
if [ -z "$(docker compose --profile https ps -q https 2>/dev/null)" ]; then
  for p in 80 443; do (exec 3<>"/dev/tcp/127.0.0.1/$p") 2>/dev/null && own_https=0; done
fi
if [ "$own_https" = 1 ]; then docker compose --profile https up -d --build; else docker compose up -d --build app; fi

port="$(get APP_PORT)"
for _ in $(seq 30); do
  if (exec 3<>"/dev/tcp/127.0.0.1/$port" && printf 'GET /healthz HTTP/1.0\r\n\r\n' >&3 && grep -q '"ok":true' <&3) 2>/dev/null; then ok=1; break; fi
  sleep 1
done
[ "${ok:-}" = 1 ] || die "Ứng dụng chưa chạy được. Xem lỗi bằng: docker compose logs app"

echo
echo "Ứng dụng đang chạy."
echo "  Trang quản trị: https://$domain (tên đăng nhập gõ gì cũng được)"
echo "  Mật khẩu:       $(get APP_PASSWORD)"
echo "  Connector:      https://$domain/mcp"
if [ "$own_https" = 0 ]; then
  echo
  echo "Cổng 80 hoặc 443 đã có phần mềm khác dùng nên chưa bật HTTPS. Trong Nginx, trỏ $domain vào ứng dụng rồi cấp chứng chỉ:"
  echo "  location / { proxy_pass http://127.0.0.1:$port; proxy_set_header Host \$host; proxy_buffering off; proxy_read_timeout 600s; client_max_body_size 30m; }"
fi
