#!/bin/sh
# Sourced by Widget scripts; keep Xcode selection local to the build process.
stockwatch_selected_developer_dir() {
  /usr/bin/xcode-select -p 2>/dev/null || true
}

stockwatch_select_xcode() {
  # An explicit selection is authoritative, including failures reported by xcodebuild.
  if [ -n "${DEVELOPER_DIR:-}" ]; then
    return 0
  fi

  STOCKWATCH_SELECTED_DEVELOPER_DIR=$(stockwatch_selected_developer_dir)
  if [ -n "$STOCKWATCH_SELECTED_DEVELOPER_DIR" ] && [ -x "$STOCKWATCH_SELECTED_DEVELOPER_DIR/usr/bin/xcodebuild" ]; then
    DEVELOPER_DIR=$STOCKWATCH_SELECTED_DEVELOPER_DIR
    export DEVELOPER_DIR
    return 0
  fi

  # Positional candidates permit isolated discovery tests without changing macOS.
  if [ "$#" -eq 0 ]; then
    set -- /Applications/Xcode.app/Contents/Developer /Applications/Xcode-beta.app/Contents/Developer
  fi
  for STOCKWATCH_XCODE_CANDIDATE in "$@"; do
    if [ -x "$STOCKWATCH_XCODE_CANDIDATE/usr/bin/xcodebuild" ]; then
      DEVELOPER_DIR=$STOCKWATCH_XCODE_CANDIDATE
      export DEVELOPER_DIR
      return 0
    fi
  done
}
