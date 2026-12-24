#!/bin/sh
# Installs, checks or removes the connector that lets chosen agents run commands on this server
# itself, as the account that runs this script. See docs/self-host-server-access.md.
# Usage: ./server-access.sh install <app image> | status | uninstall
set -eu

NAME=rakazo-server-access
DIR="${XDG_DATA_HOME:-$HOME/.local/share}/$NAME"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
UNIT="$UNIT_DIR/$NAME.service"

fail() { echo "$*" >&2; exit 1; }

install_connector() {
  image="${1:-}"
  [ -n "$image" ] || fail "Name the app image. See docs/self-host-server-access.md."
  [ "$(id -u)" != 0 ] || fail "Run this as the account agents should use, not as root."
  command -v systemctl >/dev/null || fail "This needs systemd."
  umask 077
  mkdir -p "$DIR/workspaces" "$DIR/run" "$UNIT_DIR"
  chmod 700 "$DIR"
  # The app's own account must be able to enter this one; nobody else gets past $DIR.
  chmod 755 "$DIR/run"
  [ -s "$DIR/token" ] || od -An -N32 -tx1 /dev/urandom | tr -d ' \n' > "$DIR/token"
  # Node and the connector come from the image, so this server needs neither installed.
  box="$(docker create "$image")"
  trap 'docker rm "$box" >/dev/null' EXIT
  docker cp -L "$box:/usr/local/bin/node" "$DIR/node.new" >/dev/null
  docker cp "$box:/app/apps/api/dist/server-connector.mjs" "$DIR/server-connector.new" >/dev/null
  chmod 700 "$DIR/node.new"
  "$DIR/node.new" --version >/dev/null || fail "The image's Node does not run on this system."
  mv "$DIR/node.new" "$DIR/node"
  mv "$DIR/server-connector.new" "$DIR/server-connector.mjs"
  cat > "$UNIT" <<UNIT
[Unit]
Description=Lets chosen privacychad agents run commands on this server

[Service]
ExecStart="$DIR/node" "$DIR/server-connector.mjs" "$DIR"
# Commands cannot gain rights this account does not already have, as sudo would.
NoNewPrivileges=yes
UMask=0077
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable "$NAME" >/dev/null 2>&1
  systemctl --user stop "$NAME" 2>/dev/null || true
  rm -f "$DIR/run/connector.sock"
  systemctl --user start "$NAME"
  tries=0
  until [ -S "$DIR/run/connector.sock" ] && systemctl --user is-active --quiet "$NAME"; do
    tries=$((tries + 1))
    [ "$tries" -lt 20 ] || fail "The connector did not start: journalctl --user -u $NAME"
    sleep 0.5
  done
  # Compose reads these from here, so the token is never shown or copied by hand.
  printf 'SERVER_ACCESS_DIR=%s\nSERVER_ACCESS_TOKEN=%s\n' "$DIR" "$(cat "$DIR/token")" > "$DIR/compose.env"
  loginctl enable-linger >/dev/null 2>&1 ||
    echo "Agents lose access when you log out. To keep it: sudo loginctl enable-linger $(id -un)"
  echo "Installed and running. Agents you allow will run commands as $(id -un)."
  echo "Now start the app with these added to your usual docker compose command:"
  echo "  --env-file \"$DIR/compose.env\" -f infra/compose/docker-compose.server-access.yml"
}

status() {
  [ -f "$UNIT" ] || fail "Not installed."
  systemctl --user --no-pager --lines=5 status "$NAME"
}

uninstall() {
  systemctl --user disable --now "$NAME" 2>/dev/null || true
  rm -f "$UNIT"
  systemctl --user daemon-reload
  rm -f "$DIR/node" "$DIR/server-connector.mjs" "$DIR/token" "$DIR/compose.env" "$DIR/run/connector.sock"
  echo "Removed. Files agents left are still in $DIR/workspaces."
}

case "${1:-}" in
  install) install_connector "${2:-}" ;;
  status) status ;;
  uninstall) uninstall ;;
  *) fail "Usage: $0 install <app image> | status | uninstall" ;;
esac
