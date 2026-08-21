#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
NATIVE_DIR="$PROJECT_ROOT/src-tauri/macos"
DERIVED_DATA=$(mktemp -d /tmp/stockwatch-widget-tests.XXXXXX)

if [ -z "${DEVELOPER_DIR:-}" ] && [ -d "/Applications/Xcode-beta.app/Contents/Developer" ]; then
  DEVELOPER_DIR=/Applications/Xcode-beta.app/Contents/Developer
  export DEVELOPER_DIR
fi

if ! /usr/bin/xcodebuild -version >/dev/null 2>&1; then
  echo "Full Xcode or Xcode Beta is required to test the widget." >&2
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
