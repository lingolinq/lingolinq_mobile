#!/bin/sh
# Fail a Release build of the App target when the packaged web assets still name a local
# Rails host. iOS counterpart of checkReleaseHosts in android/app/build.gradle, with the
# same rule: the host of api_host (init.js), of "host" (domain_settings.js) and of every
# server.allowNavigation entry (capacitor.config.json), with scheme, path and port
# removed, must not be localhost, 127.0.0.1 or 10.0.2.2, and each file must exist.
# Only a Debug build that is not an Archive skips this, so a :local sync can still install; any
# other configuration (Release, or a copy of it made later for TestFlight) is checked, and so is
# every Archive (Xcode sets DEPLOYMENT_POSTPROCESSING=YES for one), whatever its configuration.
# Run from the App target's "Check release hosts" build phase (App.xcodeproj) as
# /bin/sh <this file>; uses only sed, grep and plutil.

[ "${CONFIGURATION:-}" = "Debug" ] && [ "${DEPLOYMENT_POSTPROCESSING:-}" != "YES" ] && exit 0

APP_DIR="${SRCROOT:?SRCROOT is not set}/App"
INIT_FILE="$APP_DIR/public/init.js"
SETTINGS_FILE="$APP_DIR/public/domain_settings.js"
CONFIG_FILE="$APP_DIR/capacitor.config.json"

fail() {
  echo "error: $1" >&2
  exit 1
}

host_of() {
  printf '%s' "$1" | sed -E 's#^[A-Za-z][A-Za-z0-9+.-]*://##; s#/.*$##; s#:.*$##'
}

reject_local() {
  case "$(host_of "$1")" in
    localhost|127.0.0.1|10.0.2.2) fail "$2 names a local host: $1" ;;
  esac
}

# The first "key": "value" pair in a file, as the Gradle task's first regex match.
first_value() {
  grep -oE "$1[[:space:]]*:[[:space:]]*\"[^\"]*\"" "$2" | head -n 1 | sed -E 's/.*"([^"]*)"$/\1/'
}

for asset in "$INIT_FILE" "$SETTINGS_FILE" "$CONFIG_FILE"; do
  [ -f "$asset" ] || fail "$(basename "$asset") is missing. Run cap sync before a release build."
done

grep -qE 'api_host[[:space:]]*:[[:space:]]*"[^"]*"' "$INIT_FILE" || fail "App/public/init.js is missing api_host"
reject_local "$(first_value 'api_host' "$INIT_FILE")" "api_host"

grep -qE '"host"[[:space:]]*:[[:space:]]*"[^"]*"' "$SETTINGS_FILE" || fail "App/public/domain_settings.js is missing host"
reject_local "$(first_value '"host"' "$SETTINGS_FILE")" "domain_settings host"

[ "$(plutil -type server.allowNavigation "$CONFIG_FILE" 2>/dev/null)" = "array" ] || fail "App/capacitor.config.json is missing allowNavigation"
count=$(plutil -extract server.allowNavigation raw -o - "$CONFIG_FILE")
case "$count" in
  ''|*[!0-9]*) fail "App/capacitor.config.json allowNavigation could not be read" ;;
esac
i=0
while [ "$i" -lt "$count" ]; do
  reject_local "$(plutil -extract "server.allowNavigation.$i" raw -o - "$CONFIG_FILE")" "allowNavigation"
  i=$((i + 1))
done
exit 0
