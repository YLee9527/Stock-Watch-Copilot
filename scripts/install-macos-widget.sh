#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
SOURCE_APP="$PROJECT_ROOT/src-tauri/target/widget-cargo/release/bundle/macos/Guanyan Desk.app"
DESTINATION_APP="/Applications/Guanyan Desk.app"
DESTINATION_WIDGET="$DESTINATION_APP/Contents/PlugIns/StockWatchWidgetExtension.appex"
STAGING_DIR=$(mktemp -d /tmp/stockwatch-widget-install.XXXXXX)
STAGING_APP="$STAGING_DIR/Guanyan Desk.app"
PREVIOUS_APP="$STAGING_DIR/previous.app"

cleanup() {
  /bin/rm -rf "$STAGING_DIR"
}
trap cleanup EXIT HUP INT TERM

if [ ! -d "$SOURCE_APP" ]; then
  echo "Widget app bundle is missing. Run pnpm tauri:build:widget first." >&2
  exit 1
fi

# Copy through a clean staging bundle so Finder metadata from an older install
# cannot invalidate the new signature.
COPYFILE_DISABLE=1 /usr/bin/ditto --noextattr --norsrc "$SOURCE_APP" "$STAGING_APP"
/usr/bin/xattr -cr "$STAGING_APP"
/usr/bin/codesign --verify --deep --strict --verbose=2 "$STAGING_APP"

/usr/bin/osascript -e 'tell application id "com.stockwatch.copilot.pro" to quit' \
  >/dev/null 2>&1 || true
QUIT_ATTEMPTS=0
while /usr/bin/pgrep -x stock-watch-copilot-pro >/dev/null 2>&1; do
  if [ "$QUIT_ATTEMPTS" -ge 10 ]; then
    echo "Quit Guanyan Desk before installing the new build." >&2
    exit 1
  fi
  /bin/sleep 1
  QUIT_ATTEMPTS=$((QUIT_ATTEMPTS + 1))
done

prior_install="$DESTINATION_APP"
if [ ! -e "$DESTINATION_APP" ]; then
  for legacy_app in "/Applications/TickerLens.app" "/Applications/Stock Watch Copilot Pro.app"; do
    legacy_id=$(/usr/bin/plutil -extract CFBundleIdentifier raw -o - "$legacy_app/Contents/Info.plist" 2>/dev/null || true)
    if [ "$legacy_id" = "com.stockwatch.copilot.pro" ]; then
      prior_install="$legacy_app"
      break
    fi
  done
fi

prior_widget="$prior_install/Contents/PlugIns/StockWatchWidgetExtension.appex"
if [ -d "$prior_widget" ]; then
  /usr/bin/pluginkit -r "$prior_widget" >/dev/null 2>&1 || true
fi

if [ -e "$prior_install" ]; then
  /bin/mv "$prior_install" "$PREVIOUS_APP"
fi

if ! /bin/mv "$STAGING_APP" "$DESTINATION_APP"; then
  if [ -e "$PREVIOUS_APP" ]; then
    /bin/mv "$PREVIOUS_APP" "$prior_install"
    if [ -d "$prior_widget" ]; then
      /usr/bin/pluginkit -a "$prior_widget" >/dev/null 2>&1 || true
    fi
  fi
  exit 1
fi

if ! /usr/bin/codesign --verify --deep --strict --verbose=2 "$DESTINATION_APP"; then
  /bin/rm -rf "$DESTINATION_APP"
  if [ -e "$PREVIOUS_APP" ]; then
    /bin/mv "$PREVIOUS_APP" "$prior_install"
    if [ -d "$prior_widget" ]; then
      /usr/bin/pluginkit -a "$prior_widget" >/dev/null 2>&1 || true
    fi
  fi
  exit 1
fi

LAUNCH_SERVICES_REGISTER="/System/Library/Frameworks/CoreServices.framework/Versions/Current/Frameworks/LaunchServices.framework/Versions/Current/Support/lsregister"
if [ -x "$LAUNCH_SERVICES_REGISTER" ]; then
  "$LAUNCH_SERVICES_REGISTER" -f "$DESTINATION_APP"
fi
/usr/bin/pluginkit -a "$DESTINATION_WIDGET"
/usr/bin/open "$DESTINATION_APP"

echo "Installed and registered: $DESTINATION_APP"
