import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const script = readFileSync(new URL('./build-macos-widget.sh', import.meta.url), 'utf8')
const assignment = script.match(/^MACOS_CARGO_LINKER=.*$/m)?.[0]
assert.ok(assignment, 'Widget build must configure its Cargo linker')

const selectedDeveloperDir = process.platform === 'darwin'
  ? execFileSync('/usr/bin/xcode-select', ['-p'], { encoding: 'utf8' }).trim()
  : '/unused/developer'

for (const developerDir of [undefined, '', selectedDeveloperDir]) {
  test(`resolves linker with DEVELOPER_DIR=${JSON.stringify(developerDir)}`, {
    skip: process.platform !== 'darwin',
  }, () => {
    const env = { ...process.env }
    delete env.STOCKWATCH_CARGO_LINKER
    if (developerDir === undefined) delete env.DEVELOPER_DIR
    else env.DEVELOPER_DIR = developerDir
    const expected = execFileSync('/usr/bin/xcrun', ['--find', 'clang'], { env, encoding: 'utf8' }).trim()
    const actual = execFileSync('/bin/sh', ['-eu', '-c', `${assignment}\nprintf '%s' "$MACOS_CARGO_LINKER"`], { env, encoding: 'utf8' })
    assert.equal(actual, expected)
  })
}

test('preserves a custom linker without DEVELOPER_DIR', () => {
  const env = { ...process.env, STOCKWATCH_CARGO_LINKER: '/custom toolchain/clang' }
  delete env.DEVELOPER_DIR
  const actual = execFileSync('/bin/sh', ['-eu', '-c', `${assignment}\nprintf '%s' "$MACOS_CARGO_LINKER"`], { env, encoding: 'utf8' })
  assert.equal(actual, env.STOCKWATCH_CARGO_LINKER)
})

const signingBlock = script.match(/^if \[ -z "\$SIGN_IDENTITY" \]; then\n[\s\S]*?^fi/m)?.[0]
assert.ok(signingBlock, 'Widget build must resolve its default signing identity')

for (const identity of ['', 'custom-identity']) {
  test(`resolves signing identity ${JSON.stringify(identity)}`, () => {
    const mockCommands = `
codesign() {
  [ "$#" -eq 3 ] && [ "$1" = --display ] &&
  [ "$2" = "--extract-certificates=$DERIVED_DATA/widget-signing-" ] &&
  [ "$3" = "$BUILD_PRODUCTS/StockWatchWidgetExtension.appex" ]
}
shasum() {
  [ "$1" = -a ] && [ "$2" = 1 ] &&
  [ "$3" = "$DERIVED_DATA/widget-signing-0" ] || return 1
  printf '%s  %s\\n' aabbcc "$3"
}
`
    const block = signingBlock.replaceAll('/usr/bin/codesign', 'codesign').replaceAll('/usr/bin/shasum', 'shasum')
    const actual = execFileSync('/bin/sh', ['-eu', '-c', `${mockCommands}\n${block}\nprintf '%s' "$SIGN_IDENTITY"`], {
      env: { ...process.env, SIGN_IDENTITY: identity, DERIVED_DATA: '/tmp/build data', BUILD_PRODUCTS: '/tmp/build products' },
      encoding: 'utf8',
    })
    assert.equal(actual, identity || 'aabbcc')
  })
}
