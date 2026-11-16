#!/bin/sh
set -eu

node --input-type=module <<'JS'
import fs from 'node:fs';
const main=JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json','utf8'));
const smoke=JSON.parse(fs.readFileSync('src-tauri/tauri.selection-smoke.conf.json','utf8'));
if(smoke.identifier===main.identifier || !smoke.identifier.endsWith('.selection-smoke') || !smoke.productName.endsWith('Selection Smoke')) throw new Error('Selection smoke must have an isolated app identity');
const productionSchemes=new Set(main.plugins?.['deep-link']?.desktop?.schemes??[]);
if(smoke.plugins['deep-link'].desktop.schemes.some(s=>productionSchemes.has(s))) throw new Error('Selection smoke must not register a production deep link');
JS
pnpm tauri build --debug --bundles app --config src-tauri/tauri.selection-smoke.conf.json
smoke_app_path='src-tauri/target/debug/bundle/macos/Stock Watch Copilot Pro Selection Smoke.app'
SELECTION_SMOKE_APP_PATH="$smoke_app_path" node --input-type=module <<'JS_GUARD'
import {execFileSync} from 'node:child_process';
const info=process.env.SELECTION_SMOKE_APP_PATH+'/Contents/Info.plist';
const read=(key,format)=>execFileSync('/usr/bin/plutil',['-extract',key,format,'-o','-',info],{encoding:'utf8'}).trim();
if(read('CFBundleIdentifier','raw')!=='com.stockwatch.copilot.pro.selection-smoke')throw new Error('Unexpected smoke identity; refusing to launch');
const schemes=JSON.parse(read('CFBundleURLTypes','json')).flatMap(item=>item.CFBundleURLSchemes??[]);
if(schemes.length!==1||schemes[0]!=='stockwatch-selection-smoke')throw new Error('Unexpected smoke URL schemes; refusing to launch');
JS_GUARD
printf '%s\n' "Isolated native app built: $smoke_app_path" 'Data directory: ~/Library/Application Support/com.stockwatch.copilot.pro.selection-smoke' 'Open this app for native selection checks. Do not configure a model key for no-cost UI smoke checks.'
