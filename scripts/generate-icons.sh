#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
./node_modules/.bin/tauri icon assets/branding/app-icon.png -o src-tauri/icons
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
./node_modules/.bin/tauri icon assets/branding/mark.svg -o "$work" -p 36
cp "$work/36x36.png" src-tauri/icons/menu-template.png
mkdir -p public
cp src-tauri/icons/32x32.png public/favicon.png
