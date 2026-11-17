#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
NATIVE_DIR="$PROJECT_ROOT/src-tauri/macos"
DERIVED_DATA=$(mktemp -d /tmp/stockwatch-widget-tests.XXXXXX)

. "$SCRIPT_DIR/select-xcode.sh"
stockwatch_select_xcode

if ! /usr/bin/xcodebuild -version >/dev/null 2>&1; then
  echo "Unable to run full Xcode for Widget tests. Install Xcode, or set DEVELOPER_DIR to its Contents/Developer directory." >&2
  /usr/bin/xcodebuild -version >&2 || true
  exit 1
fi

if command -v xcodegen >/dev/null 2>&1; then
  xcodegen generate --quiet --spec "$NATIVE_DIR/project.yml" --project "$NATIVE_DIR"
fi

COPYFILE_DISABLE=1 /usr/bin/xcodebuild \
  -project "$NATIVE_DIR/StockWatchNative.xcodeproj" \
  -scheme StockWatchNative \
  -configuration Debug \
  -destination "platform=macOS,arch=arm64" \
  -derivedDataPath "$DERIVED_DATA" \
  CODE_SIGN_STYLE=Manual \
  CODE_SIGN_IDENTITY=- \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_ENTITLEMENTS= \
  DEVELOPMENT_TEAM= \
  test
