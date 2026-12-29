#!/usr/bin/env node
/**
 * Offline tests for user-customizable dock row items.
 * Loads the real client factory in a VM with a tiny module-loader/React stub;
 * DOM components are covered by contract assertions and live DSH verification.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const source = readFileSync(join(root, 'client.js'), 'utf8')

function makeStorage(initial) {
  const data = new Map(Object.entries(initial || {}))
  return {
    data,
    getItem(key) { return data.has(key) ? data.get(key) : null },
    setItem(key, value) { data.set(key, String(value)) },
    removeItem(key) { data.delete(key) },
  }
}

const fakeReact = {
  createElement() { return null },
  useLayoutEffect() {},
  useEffect() {},
  useRef() { return { current: null } },
  useState(value) { return [typeof value === 'function' ? value() : value, () => {}] },
  useCallback(fn) { return fn },
  useMemo(fn) { return fn() },
  useId() { return 'test-id' },
  useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
}

function loadClient(options) {
  options = options || {}
  const storage = options.storage || makeStorage()
  const listeners = {}
  let captured = null
  const window = {
    __ModuleLoader__: { load(def) { captured = def } },
    addEventListener(type, fn) { (listeners[type] || (listeners[type] = [])).push(fn) },
    removeEventListener(type, fn) {
      const list = listeners[type]
      if (!list) return
      const index = list.indexOf(fn)
      if (index >= 0) list.splice(index, 1)
    },
    setTimeout,
    clearTimeout,
  }
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() {
      if (options.throwStorage) throw new Error('storage blocked')
      return storage
    },
  })
  if (options.innerWidth) window.innerWidth = options.innerWidth
  if (options.innerHeight) window.innerHeight = options.innerHeight
  const context = {
    window, console, URL, TextEncoder, Blob, crypto: globalThis.crypto,
    setTimeout, clearTimeout,
    __DSH_COMPOSER_DOCK_ROW_TEST__: {},
  }
  context.globalThis = context
  vm.createContext(context)
  vm.runInContext(source, context, { filename: 'dsh-composer-dock-row/client.js' })
  const plugin = captured.factory((id) => {
    if (id === 'react') return fakeReact
    throw new Error('unexpected require: ' + id)
  })
  return { context, window, storage, listeners, plugin, api: context.__DSH_COMPOSER_DOCK_ROW_TEST__ }
}

function validConfig() {
  return {
    version: 1,
    rev: 0,
    customPlacement: 'after',
    items: [
      {
        id: 'review',
        type: 'button',
        label: '代码审查',
        icon: 'note',
        tooltip: '插入审查提示词',
        enabled: true,
        action: { type: 'insert-text', text: '请审查当前改动' },
      },
      {
        id: 'tools',
        type: 'menu',
        label: '快捷工具',
        icon: 'folder',
        items: [
          {
            id: 'compact',
            label: '压缩对话',
            description: '运行 /compact',
            action: { type: 'run-command', command: '/compact' },
          },
          {
            id: 'docs',
            label: '打开文档',
            description: '在浏览器打开',
            action: { type: 'open-url', url: 'https://example.com/docs' },
          },
        ],
      },
    ],
  }
}

function applyPlugin(plugin) {
  const registrations = []
  const effects = []
  const ctx = {
    effect(fn, label) {
      const cleanup = fn()
      effects.push({ label, cleanup })
      return () => { if (typeof cleanup === 'function') cleanup() }
    },
    slots: {
      inject(name, register) { register() },
      register(options, component) {
        const record = { slot: options.name, options, component }
        registrations.push(record)
        return () => {}
      },
    },
  }
  plugin.apply(ctx)
  return {
    registrations,
    effects,
    dispose() {
      for (const effect of effects) if (typeof effect.cleanup === 'function') effect.cleanup()
    },
  }
}

// 1. Manifest/source contract for the optional settings page and action runtime.
assert.match(source, /const CONFIG_KEY = 'dsh-composer-dock-row\.custom\.v1'/)
assert.match(source, /name: 'settings\.section'/)
assert.match(source, /id: 'composer-dock-row'/)
assert.match(source, /order: 60/)
assert.match(source, /label: '输入框工具栏'/)
assert.match(source, /function SettingsPage\(props\)/)
assert.match(source, /function ActionEditor\(props\)/)
assert.match(source, /captureInsertion\(\)/)
assert.match(source, /insertText\(action\.text, span\)/)
assert.match(source, /actions\.setDraft\(action\.text\)/)
assert.match(source, /actions\.setDraft\(command\)/)
assert.match(source, /actions\.submit\(\)/)
assert.match(source, /window\.open\(href, '_blank', 'noopener,noreferrer'\)/)
assert.match(source, /ctx\.settingsNavigation|navigation\.open\(\{ section: 'composer-dock-row' \}\)/)
assert.match(source, /className: 'dshcc-add-button'/)
assert.match(source, /function DockPlusControl\(props\)/)
assert.match(source, /function QuickAddDialog\(props\)/)
assert.match(source, /function DockManagerModal\(props\)/)
assert.match(source, /label: '新增按钮'/)
assert.match(source, /label: '新增菜单'/)
assert.match(source, /label: '管理全部项目…'/)
assert.match(source, /快速添加按钮/)
assert.match(source, /快速添加菜单/)
assert.match(source, /openDockSettings: \(\) => openDockSettings\(ctx\)/)
assert.match(source, /className: 'dshcc-modal-mask'/)
assert.match(source, /className: 'dshcc-toast'/)
assert.doesNotMatch(source, /__dshWorkspaceMoveControl/)
assert.doesNotMatch(source, /__diag|127\.0\.0\.1:38471/)

// 2. Validation: defaults, normalization and limits.
const client = loadClient()
const { validateConfig, parseImportText, visibleTopItems, actionDisabledReason, safeHttpUrl, openDockSettings } = client.api
assert.equal(validateConfig(validConfig()).errors.length, 0)
assert.equal(validateConfig(validConfig()).config.items[0].action.type, 'insert-text')
assert.equal(validateConfig(validConfig()).config.items[1].items[0].action.command, '/compact')

let result = validateConfig({ version: 1, customPlacement: 'before', items: [] })
assert.equal(result.errors.length, 0)
assert.equal(result.config.customPlacement, 'before')
assert.equal(validateConfig({ version: 1, items: [{ id: 'a', type: 'button', label: 'A', icon: 'not-an-icon', action: { type: 'copy-text', text: 'x' } }] }).config.items[0].icon, '')

assert.ok(validateConfig({ version: 2, items: [] }).errors.some((e) => e.includes('版本')))
assert.ok(validateConfig({ version: 1 }).errors.some((e) => e.includes('items')))
assert.ok(validateConfig({ ...validConfig(), customPlacement: 'middle' }).errors.some((e) => e.includes('位置')))
assert.ok(validateConfig({ ...validConfig(), items: [validConfig().items[0], { ...validConfig().items[0] }] }).errors.some((e) => e.includes('id 重复')))
assert.ok(validateConfig({ ...validConfig(), items: [{ ...validConfig().items[0], label: ' '.repeat(3) }] }).errors.some((e) => e.includes('名称')))
assert.ok(validateConfig({ ...validConfig(), items: [{ ...validConfig().items[0], type: 'unknown' }] }).errors.some((e) => e.includes('类型')))
assert.ok(validateConfig({ ...validConfig(), items: [{ ...validConfig().items[0], action: { type: 'shell', command: 'rm' } }] }).errors.some((e) => e.includes('动作类型')))
assert.ok(validateConfig({ ...validConfig(), items: [{ ...validConfig().items[0], action: { type: 'insert-text', text: '  ' } }] }).errors.some((e) => e.includes('文本不能为空')))
assert.ok(validateConfig({ ...validConfig(), items: [{ ...validConfig().items[0], action: { type: 'run-command', command: 'mode next' } }] }).errors.some((e) => e.includes('/ 开头')))
assert.ok(validateConfig({ ...validConfig(), items: [{ ...validConfig().items[0], action: { type: 'run-command', command: '/mode\nnext' } }] }).errors.some((e) => e.includes('一行')))
assert.ok(validateConfig({ ...validConfig(), items: [{ ...validConfig().items[0], action: { type: 'open-url', url: 'javascript:alert(1)' } }] }).errors.some((e) => e.includes('http')))
assert.ok(validateConfig({ ...validConfig(), items: [{ ...validConfig().items[0], action: { type: 'open-url', url: 'not a url' } }] }).errors.some((e) => e.includes('格式')))
assert.ok(validateConfig({ ...validConfig(), items: [{ ...validConfig().items[1], items: [] }] }).errors.some((e) => e.includes('至少需要一个菜单项')))
assert.ok(validateConfig({ ...validConfig(), items: [{ ...validConfig().items[1], items: [{ id: 'a', label: 'A', action: { type: 'copy-text', text: 'x' } }, { id: 'a', label: 'B', action: { type: 'copy-text', text: 'y' } }] }] }).errors.some((e) => e.includes('id 重复')))
assert.ok(validateConfig({ ...validConfig(), items: Array.from({ length: 33 }, (_, i) => ({ id: 'b' + i, type: 'button', label: 'B', action: { type: 'copy-text', text: 'x' } })) }).errors.some((e) => e.includes('32')))
assert.ok(validateConfig({ ...validConfig(), items: [{ ...validConfig().items[1], items: Array.from({ length: 17 }, (_, i) => ({ id: 'c' + i, label: 'C', action: { type: 'copy-text', text: 'x' } })) }] }).errors.some((e) => e.includes('16')))
assert.ok(validateConfig({ ...validConfig(), items: [{ ...validConfig().items[0], action: { type: 'insert-text', text: 'x'.repeat(8001) } }] }).errors.some((e) => e.includes('8000')))

// 3. Import parsing.
result = parseImportText('{ not json')
assert.equal(result.config, null)
assert.ok(result.errors.some((e) => e.includes('JSON')))
result = parseImportText(JSON.stringify(validConfig()))
assert.equal(result.errors.length, 0)
assert.equal(result.config.items.length, 2)
assert.ok(parseImportText('x'.repeat(140 * 1024)).errors.some((e) => e.includes('文件过大')))

// 4. Visibility and action guards.
const c = validateConfig(validConfig()).config
assert.equal(visibleTopItems(c).length, 2)
const disabledConfig = { ...c, items: [{ ...c.items[0], enabled: false }, { ...c.items[1], items: c.items[1].items.map((child) => ({ ...child, enabled: false })) }] }
assert.equal(visibleTopItems(disabledConfig).length, 0)
assert.match(actionDisabledReason({ type: 'insert-text', text: 'x' }, { phase: 'sending', draft: '' }), /暂时不可用/)
assert.equal(actionDisabledReason({ type: 'insert-text', text: 'x' }, { phase: 'plain', draft: 'abc' }), null)
assert.match(actionDisabledReason({ type: 'run-command', command: '/compact' }, { phase: 'plain', draft: 'abc' }), /清空输入框/)
assert.equal(actionDisabledReason({ type: 'run-command', command: '/compact' }, { phase: 'plain', draft: '  ' }), null)
assert.equal(actionDisabledReason({ type: 'copy-text', text: 'x' }, { phase: 'sending', draft: '' }), null)
assert.equal(safeHttpUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1')
assert.equal(safeHttpUrl('http://example.com'), 'http://example.com/')
assert.equal(safeHttpUrl('javascript:alert(1)'), null)
assert.equal(safeHttpUrl('file:///etc/passwd'), null)
assert.equal(safeHttpUrl('not a url'), null)

// 4b. The plus shortcut opens the exact settings section through Cordis's unchecked service lookup.
const navigationCalls = []
assert.equal(openDockSettings({ get(name) { return name === 'settingsNavigation' ? { open(target) { navigationCalls.push(target) } } : undefined } }), true)
assert.equal(navigationCalls.length, 1)
assert.equal(navigationCalls[0].section, 'composer-dock-row')
assert.equal(openDockSettings({}), false)

// 5. Local storage round-trip, optimistic concurrency and corrupt fallback.
const storeClient = loadClient()
const api = storeClient.api
assert.equal(api.getConfigState().config.items.length, 0)
let write = api.writeConfig(validConfig(), 0)
assert.equal(write.ok, true)
assert.equal(write.config.rev, 1)
assert.equal(api.getConfigState().config.items.length, 2)
assert.equal(JSON.parse(storeClient.storage.getItem(api.CONFIG_KEY)).rev, 1)
write = api.writeConfig(validConfig(), 0)
assert.equal(write.ok, false)
assert.equal(write.conflict, true)
assert.match(write.error, /其他窗口/)
write = api.writeConfig(validConfig(), 1)
assert.equal(write.ok, true)
assert.equal(write.config.rev, 2)

const corruptStorage = makeStorage({ [api.CONFIG_KEY]: '{ broken json' })
const corruptClient = loadClient({ storage: corruptStorage })
assert.equal(corruptClient.api.getConfigState().config.items.length, 0)
assert.match(corruptClient.api.getConfigState().issue, /JSON|无效/)
assert.equal(corruptClient.api.getConfigState().invalidRaw, '{ broken json')
assert.equal(corruptClient.api.writeConfig(corruptClient.api.emptyConfig(), 0).ok, true)
assert.equal(corruptClient.api.getConfigState().issue, null)

const blockedClient = loadClient({ throwStorage: true })
assert.equal(blockedClient.api.getConfigState().storageAvailable, false)
assert.match(blockedClient.api.getConfigState().issue, /无法访问/)
assert.equal(blockedClient.api.writeConfig(blockedClient.api.emptyConfig(), 0).ok, false)

// 6. Storage event refresh after plugin apply.
const liveClient = loadClient()
const applied = applyPlugin(liveClient.plugin)
assert.equal(applied.registrations.length, 2)
const dock = applied.registrations.find((entry) => entry.slot === 'conversation.input.dock')
const settings = applied.registrations.find((entry) => entry.slot === 'settings.section')
assert.equal(dock.options.id, 'c-joe1.composer-dock-row')
assert.equal(dock.options.order, 5)
assert.equal(dock.options.children['c-joe1.composer-dock-row.items'].kind, 'list')
assert.equal(settings.options.id, 'composer-dock-row')
assert.equal(settings.options.order, 60)
assert.equal(settings.options.label, '输入框工具栏')
liveClient.api.getConfigState()
const external = { ...validConfig(), rev: 5 }
liveClient.storage.setItem(liveClient.api.CONFIG_KEY, JSON.stringify(external))
for (const listener of (liveClient.listeners.storage || [])) listener({ key: liveClient.api.CONFIG_KEY })
assert.equal(liveClient.api.getConfigState().config.rev, 5)
assert.equal(liveClient.api.getConfigState().config.items.length, 2)
applied.dispose()
assert.equal((liveClient.listeners.storage || []).length, 0)

console.log('dsh-composer-dock-row custom items: PASS')
