#!/bin/sh
# Lets the EGEN Core embed this image in an iframe. Runs at container start (nginx image: /docker-entrypoint.d).
#
#   EGEN_FRAME_ANCESTORS  Shell origins allowed to frame the app (space or comma separated; https, or http on
#                         localhost). Unset: nothing changes and the app refuses to be framed, as before.
#   EGEN_PUBLIC_URL       Public URL of this app (https, or http on localhost): published in /egen-config.json,
#                         the declaration the Core reads.
#   EGEN_APP_VERSION      Version written in that declaration (default 1.0.0).
#
# Paths are overridable so the script can be tested outside a container.
set -eu

HTML_DIR="${EGEN_HTML_DIR:-/usr/share/nginx/html}"
SNIPPET="${EGEN_SECURITY_SNIPPET:-/etc/nginx/snippets/security-headers.conf}"
TEMPLATE="${EGEN_CONFIG_TEMPLATE:-/usr/share/egen/egen-config.json.template}"

log() { echo "egen-embed: $*"; }

# https, or http on localhost; no credentials, no path: an origin and nothing else.
is_origin() {
  case "$1" in
    https://*) ;;
    http://localhost|http://localhost:*|http://127.0.0.1|http://127.0.0.1:*|'http://[::1]'|'http://[::1]:'*) ;;
    *) return 1 ;;
  esac
  printf '%s' "$1" | grep -Eq '^https?://(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)(:[0-9]+)?$'
}

[ -n "${EGEN_FRAME_ANCESTORS:-}" ] || exit 0

origins=""
json_origins=""
for item in $(printf '%s' "$EGEN_FRAME_ANCESTORS" | tr ',' ' '); do
  if is_origin "$item"; then
    origins="${origins:+$origins }$item"
    json_origins="${json_origins:+$json_origins,}\"$item\""
  else
    log "ignoring invalid origin in EGEN_FRAME_ANCESTORS: $item"
  fi
done

if [ -z "$origins" ]; then
  log "EGEN_FRAME_ANCESTORS has no valid origin: the app stays unframable"
  exit 0
fi

# CSP frame-ancestors replaces X-Frame-Options, which cannot name several origins.
sed -i "s|frame-ancestors 'none'|frame-ancestors 'self' $origins|; /X-Frame-Options/d" "$SNIPPET"
printf '{"hostOrigins":[%s]}\n' "$json_origins" > "$HTML_DIR/egen-host-origins.json"
log "framing allowed for: $origins"

if [ -n "${EGEN_PUBLIC_URL:-}" ]; then
  public_url="${EGEN_PUBLIC_URL%/}"
  if is_origin "$public_url"; then
    sed "s|@EGEN_PUBLIC_URL@|$public_url|; s|@EGEN_APP_VERSION@|${EGEN_APP_VERSION:-1.0.0}|" "$TEMPLATE" > "$HTML_DIR/egen-config.json"
    log "declaration published at $public_url/egen-config.json"
  else
    log "EGEN_PUBLIC_URL is not a valid origin: /egen-config.json not published"
  fi
else
  log "EGEN_PUBLIC_URL unset: /egen-config.json not published"
fi
