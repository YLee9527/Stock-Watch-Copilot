import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const helper = fileURLToPath(new URL('./select-xcode.sh', import.meta.url));
test('selects a full Xcode while preserving explicit and active selections', () => {
  const root = mkdtempSync(join(tmpdir(), 'stockwatch xcode selection '));
  try {
    const stable = join(root, 'Xcode.app/Contents/Developer');
    const beta = join(root, 'Xcode-beta.app/Contents/Developer');
    const active = join(root, 'Custom Xcode.app/Contents/Developer');
    for (const dir of [stable, beta, active]) {
      mkdirSync(join(dir, 'usr/bin'), { recursive: true });
      writeFileSync(join(dir, 'usr/bin/xcodebuild'), '#!/bin/sh\nexit 0\n');
      chmodSync(join(dir, 'usr/bin/xcodebuild'), 0o755);
    }
    const missing = join(root, 'CommandLineTools');
    const cases = [
      { explicit: '/user/chosen Xcode', selected: missing, candidates: [stable, beta], expected: '/user/chosen Xcode' },
      { explicit: undefined, selected: active, candidates: [stable, beta], expected: active },
      { explicit: '', selected: missing, candidates: [stable, beta], expected: stable },
      { explicit: undefined, selected: missing, candidates: [missing, beta], expected: beta },
      { explicit: undefined, selected: missing, candidates: [missing], expected: '' },
    ];
    for (const c of cases) {
      const env = { ...process.env, MOCK_SELECTED: c.selected };
      delete env.DEVELOPER_DIR;
      if (c.explicit !== undefined) env.DEVELOPER_DIR = c.explicit;
      const actual = execFileSync('/bin/sh', ['-eu', '-c', `
. "$1"
shift
stockwatch_selected_developer_dir() { printf '%s' "$MOCK_SELECTED"; }
stockwatch_select_xcode "$@"
/bin/sh -c 'printf "%s" "\${DEVELOPER_DIR:-}"'
`, 'xcode-selection-test', helper, ...c.candidates], { env, encoding: 'utf8' });
      assert.equal(actual, c.expected, JSON.stringify(c));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
