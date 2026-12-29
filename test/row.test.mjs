#!/usr/bin/env node
/**
 * Offline contract tests for dsh-composer-dock-row.
 * No DOM/browser dependencies: verifies syntax, manifest, slot wiring, layout
 * invariants and the non-invasive mount / overflow implementation contract.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const client = readFileSync(join(root, 'client.js'), 'utf8')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')

// 1. Client parses and is a module-loader plugin with no build step.
new vm.Script(client, { filename: 'dsh-composer-dock-row/client.js' })
assert.match(client, /window\.__ModuleLoader__\.load\(\{/)
assert.match(client, /id: 'dsh-composer-dock-row'/)
assert.match(client, /factory\(require\)/)

// 2. Manifest installs a web client and injects the slot/conversation layers.
assert.equal(pkg.name, 'dsh-composer-dock-row')
assert.equal(pkg.version, '0.2.0')
assert.equal(pkg.dsh.client.platform, 'web')
assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-slots'))
assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-conversation'))
assert.match(patch, /composer-dock-row/)
assert.match(patch, /dsh-composer-dock-row/)

// 3. Public contract: child list slot, session scope, native order 5.
assert.match(client, /const ITEMS_SLOT = 'c-joe1\.composer-dock-row\.items'/)
assert.match(client, /name: 'conversation\.input\.dock'/)
assert.match(client, /id: 'c-joe1\.composer-dock-row'/)
assert.match(client, /order: 5/)
assert.match(client, /\[ITEMS_SLOT\]: \{ kind: 'list', scope: 'session' \}/)
assert.match(client, /ctx\.slots\.register\(/)
assert.match(client, /renderSlot\(ITEMS_SLOT, \{\}\)/)

// 4. No coupling to old globals/events or leftover test diagnostics.
assert.doesNotMatch(client, /__dshWorkspaceMoveControl/)
assert.doesNotMatch(client, /workspace-move-control-changed/)
assert.doesNotMatch(client, /__diag|__DIAG|127\.0\.0\.1:38471|dshcc-test-chip|dshcc-diag-tests/)

// 5. Non-invasive mount: anchor is hidden; host goes before the composer stack
//    inside the stable seat / chain fallback wrapper; portal targets the host.
assert.match(client, /\.dshcc-anchor \{ display: none !important; \}/)
assert.match(client, /anchor\.closest\('\[data-composer-seat\]'\)/)
assert.match(client, /anchor\.closest\('\[data-chain-overlay-fallback="conversation\.composer"\]'\)/)
assert.match(client, /target\.container\.insertBefore\(el, target\.stack\)/)
assert.match(client, /portalInto\(body, host\)/)
assert.match(client, /new MutationObserver/)
assert.match(client, /next\.container\.insertBefore\(el, next\.stack\)/)

// 6. Layout invariants: fixed 38px row = 32px button viewport + 6px lane;
//    empty row is zero-height; inline fallback keeps the old 11px gap.
const css = client.match(/const CSS = `([\s\S]*?)`\n/)[1]
assert.match(css, /\.dshcc-row \{[\s\S]*?height: 38px;/)
assert.match(css, /\.dshcc-viewport \{[\s\S]*?height: 32px;/)
assert.match(css, /flex-wrap: nowrap;/)
assert.match(css, /overflow-x: auto; overflow-y: hidden;/)
assert.match(css, /scrollbar-width: none;/)
assert.match(css, /\.dshcc-track \{[\s\S]*?height: 4px;/)
assert.match(css, /\.dshcc-row--empty \{ height: 0; margin: 0; overflow: hidden; pointer-events: none; \}/)
assert.match(css, /\.dshcc-row--inline \{ margin-bottom: -1px; \}/)
assert.match(css, /\.dshcc-viewport \[data-slot-item\] > \* \{ flex: 0 0 auto; \}/)
assert.match(css, /max-width: var\(--dsh-composer-card-max-width, 100%\)/)
const rowCss = css.slice(0, css.indexOf('.dshcc-chip'))
assert.doesNotMatch(rowCss, /flex-wrap: wrap/)

// 7. Overflow controller contract.
assert.match(client, /scrollWidth/)
assert.match(client, /clientWidth/)
assert.match(client, /Math\.max\(24,/)
assert.match(client, /new ResizeObserver/)
assert.match(client, /new MutationObserver/)
assert.match(client, /requestAnimationFrame/)
assert.match(client, /document\.fonts\.ready/)
assert.match(client, /role: 'scrollbar'/)
assert.match(client, /'aria-orientation': 'horizontal'/)
assert.match(client, /'aria-controls': viewportId/)
assert.match(client, /'aria-valuemax'/)
assert.match(client, /'aria-valuenow'/)
assert.match(client, /ArrowLeft/)
assert.match(client, /ArrowRight/)
assert.match(client, /Home/)
assert.match(client, /End/)
assert.match(client, /onPointerDown: onTrackPointerDown/)
assert.match(client, /setPointerCapture\?\.\(event\.pointerId\)/)
assert.match(client, /onFocusIn/)
assert.match(client, /scrollLeft \+=/)
assert.doesNotMatch(client, /addEventListener\('wheel'/) // never hijack vertical wheel

// 8. Hidden host has no focusable controls and is removed with the plugin.
assert.match(client, /host\.inert = true/)
assert.match(client, /el\.remove\(\)/)
assert.match(client, /dragCleanupRef\.current\?\.\(\)/)

// 9. Host entry and fallback are exported as module apply.
assert.match(client, /inject: \['slots'\]/)
assert.match(client, /apply\(ctx\) \{/)

let indexSource = readFileSync(join(root, 'index.js'), 'utf8')
assert.match(indexSource, /export const name = 'dsh-composer-dock-row'/)
assert.match(indexSource, /export function apply/)

console.log('dsh-composer-dock-row offline contracts: PASS')
