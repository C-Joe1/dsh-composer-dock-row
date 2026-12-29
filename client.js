/**
 * dsh-composer-dock-row — shared row for controls above the composer.
 *
 * Registers one invisible entry in `conversation.input.dock` and declares the
 * child list slot `c-joe1.composer-dock-row.items`. Other plugins register their
 * buttons into that child slot. The row itself is mounted as a sibling *before*
 * `.composerStack` (inside the same conversation.composer wrapper), so it never
 * changes the stack's own height or top edge. In particular, DSH-Claude-Style's
 * mascot, which is absolutely anchored to the top of `.composerStack`, does not
 * move when this row grows or scrolls.
 *
 * The row is single-line and horizontally scrollable. A custom thin scrollbar
 * lives in a fixed 6px lane below the 32px buttons: it appears only on overflow
 * and never changes the row's height, so showing/hiding it cannot shift buttons
 * or the composer.
 */
window.__ModuleLoader__.load({
  id: 'dsh-composer-dock-row',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    let ReactDOM = null
    try {
      ReactDOM = require('react-dom')
    } catch {
      ReactDOM = null
    }
    const portalInto = ReactDOM !== null && typeof ReactDOM.createPortal === 'function'
      ? (node, container) => ReactDOM.createPortal(node, container)
      : null

    const ITEMS_SLOT = 'c-joe1.composer-dock-row.items'
    const STYLE_ID = 'dsh-composer-dock-row/styles'
    const EMPTY_METRICS = { overflow: false, maxScroll: 0, thumbWidth: 0, thumbOffset: 0, trackWidth: 0, valueNow: 0 }
    const useIsoLayoutEffect = typeof window !== 'undefined' && typeof React.useLayoutEffect === 'function'
      ? React.useLayoutEffect
      : React.useEffect

    let warnedMount = false
    function warnMountOnce(error) {
      if (warnedMount) return
      warnedMount = true
      try {
        console.warn('[dsh-composer-dock-row] Could not mount outside .composerStack; using inline fallback.', error)
      } catch {}
    }

    function sameMetrics(a, b) {
      return a.overflow === b.overflow &&
        Math.abs(a.maxScroll - b.maxScroll) < 0.5 &&
        Math.abs(a.thumbWidth - b.thumbWidth) < 0.5 &&
        Math.abs(a.thumbOffset - b.thumbOffset) < 0.5 &&
        Math.abs(a.trackWidth - b.trackWidth) < 0.5 &&
        Math.abs(a.valueNow - b.valueNow) < 0.5
    }

    /** Resolve the session currently showing a started conversation. */
    function useAllowConversation(props) {
      const useSessions = props.useSessions
      const sessionId = props.sessionId
      if (typeof useSessions !== 'function') return true
      return useSessions((state) => {
        const values = state === undefined ? undefined : state.byId?.[sessionId]?.projectionValues
        return values?.sessionListMetadata?.blank === false
      })
    }

    /**
     * Find the direct child of the composer wrapper that contains the anchor.
     * The host is inserted immediately before that node. When the fallback
     * wrapper gets display:none (composer takeover), the host is hidden with it.
     */
    function findMount(anchor) {
      if (!anchor || typeof anchor.closest !== 'function') return null
      const seat = anchor.closest('[data-composer-seat]')
      if (!seat) return null
      const wrapper = anchor.closest('[data-chain-overlay-fallback="conversation.composer"]')
      const container = wrapper !== null && seat.contains(wrapper) ? wrapper : seat
      let node = anchor
      while (node !== null && node.parentElement !== container) {
        node = node.parentElement
      }
      if (node === null || node === container) return null
      return { container, stack: node }
    }

    /** Whether the slot currently renders at least one real control box. */
    function hasVisibleControl(viewport) {
      if (!viewport) return false
      const nodes = viewport.querySelectorAll('*')
      for (const el of nodes) {
        let style
        try {
          style = window.getComputedStyle(el)
        } catch {
          continue
        }
        if (!style || style.display === 'none' || style.display === 'contents' || style.visibility === 'hidden') continue
        const rect = el.getBoundingClientRect()
        if (rect.width > 0.5 && rect.height > 0.5) return true
      }
      return false
    }

    // ---------------------------------------------------------------------
    // User-customizable buttons and menus: schema, validation and local store
    // ---------------------------------------------------------------------

    const CONFIG_KEY = 'dsh-composer-dock-row.custom.v1'
    const CONFIG_VERSION = 1
    const CONFIG_LIMITS = { items: 32, menuItems: 16, label: 32, note: 120, text: 8000, command: 300, url: 2048, bytes: 128 * 1024 }

    const ICON_PATHS = {
      note: 'M6 3h9l3 3v15H6z M15 3v3h3 M9 11h6 M9 15h6',
      prompt: 'M4 5h16v14H4z M8 9l2 2-2 2 M12 13h4',
      command: 'M5 7l4 5-4 5 M12 7l4 5-4 5 M19 19h1',
      link: 'M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1 M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1',
      clipboard: 'M9 4h6v3H9z M7 5H5v16h14V5h-2 M9 12h6 M9 16h4',
      sparkles: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
      search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M16 16l4 4',
      folder: 'M3 7h7l2 2h9v10H3z',
      wrench: 'M14.7 6.3a4 4 0 0 0-5 5L4 17l3 3 5.7-5.7a4 4 0 0 0 5-5l-2.3 2.3-2.7-.3-.3-2.7z',
      star: 'M12 3l2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8L6.6 19.6l1-6L3.3 9.4l6-.9z',
      checklist: 'M4 7l2 2 3-3 M12 7h8 M4 15l2 2 3-3 M12 15h8',
      info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 11v6 M12 7.5v.5',
    }
    const ICON_OPTIONS = [
      ['', '无图标'], ['note', '文档'], ['prompt', '提示词'], ['command', '命令'], ['link', '链接'],
      ['clipboard', '复制'], ['sparkles', '灵感'], ['search', '搜索'], ['folder', '文件夹'],
      ['wrench', '工具'], ['star', '星标'], ['checklist', '清单'], ['info', '信息'],
    ]
    const ACTION_TYPE_OPTIONS = [
      ['insert-text', '插入文本（光标处）'], ['replace-draft', '替换输入框内容'], ['run-command', '运行斜杠命令'],
      ['open-url', '打开链接'], ['copy-text', '复制文本'],
    ]
    const ACTION_LABELS = {
      'insert-text': '插入文本', 'replace-draft': '替换输入框内容', 'run-command': '运行斜杠命令',
      'open-url': '打开链接', 'copy-text': '复制文本',
    }
    let localIdCounter = 0
    function makeId(prefix) {
      prefix = prefix || 'item'
      try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return prefix + '-' + crypto.randomUUID()
      } catch {}
      localIdCounter += 1
      return prefix + '-' + Date.now().toString(36) + '-' + localIdCounter.toString(36) + '-' + Math.random().toString(36).slice(2, 8)
    }
    function isPlainObject(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value)
    }
    function trimText(value) {
      return typeof value === 'string' ? value.trim() : ''
    }
    function cloneJson(value) {
      return JSON.parse(JSON.stringify(value))
    }
    function byteLength(text) {
      try { return new TextEncoder().encode(text).length } catch {}
      try { return new Blob([text]).size } catch {}
      return text.length * 3
    }
    function emptyConfig() {
      return { version: CONFIG_VERSION, rev: 0, customPlacement: 'after', items: [] }
    }
    function defaultAction(type) {
      if (type === 'run-command') return { type: 'run-command', command: '' }
      if (type === 'open-url') return { type: 'open-url', url: '' }
      if (type === 'copy-text') return { type: 'copy-text', text: '' }
      if (type === 'replace-draft') return { type: 'replace-draft', text: '' }
      return { type: 'insert-text', text: '' }
    }
    function newActionItem(prefix) {
      return { id: makeId(prefix || 'child'), label: '新菜单项', description: '', icon: '', enabled: true, action: defaultAction('insert-text') }
    }
    function newCustomItem(type) {
      if (type === 'menu') {
        return { id: makeId('menu'), type: 'menu', label: '新菜单', icon: '', tooltip: '', enabled: true, items: [newActionItem('child')] }
      }
      return { id: makeId('button'), type: 'button', label: '新按钮', icon: '', tooltip: '', enabled: true, action: defaultAction('insert-text') }
    }

    function validateAction(value, path, errors) {
      if (!isPlainObject(value)) {
        errors.push(path + '：动作格式无效')
        return null
      }
      const type = value.type
      if (!ACTION_LABELS[type]) {
        errors.push(path + '：不支持的动作类型')
        return null
      }
      if (type === 'insert-text' || type === 'replace-draft' || type === 'copy-text') {
        const text = typeof value.text === 'string' ? value.text : ''
        if (text.trim() === '') errors.push(path + '：文本不能为空')
        else if (text.length > CONFIG_LIMITS.text) errors.push(path + '：文本不能超过 ' + CONFIG_LIMITS.text + ' 个字符')
        return { type, text }
      }
      if (type === 'run-command') {
        const command = trimText(value.command)
        if (!command.startsWith('/') || command === '/') errors.push(path + '：命令必须以 / 开头')
        else if (/[\r\n]/.test(command)) errors.push(path + '：命令只能是一行')
        else if (command.length > CONFIG_LIMITS.command) errors.push(path + '：命令不能超过 ' + CONFIG_LIMITS.command + ' 个字符')
        return { type, command }
      }
      const url = trimText(value.url)
      if (url === '') errors.push(path + '：链接不能为空')
      else if (url.length > CONFIG_LIMITS.url) errors.push(path + '：链接不能超过 ' + CONFIG_LIMITS.url + ' 个字符')
      try {
        const parsed = new URL(url)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') errors.push(path + '：只支持 http 或 https 链接')
      } catch {
        if (url !== '') errors.push(path + '：链接格式无效')
      }
      return { type, url }
    }

    function validateMenuItem(value, path, errors, seenIds) {
      if (!isPlainObject(value)) {
        errors.push(path + '：菜单项格式无效')
        return null
      }
      const id = trimText(value.id)
      if (id === '') errors.push(path + '：缺少 id')
      else if (id.length > 80) errors.push(path + '：id 过长')
      else if (seenIds.has(id)) errors.push(path + '：id 重复')
      else seenIds.add(id)
      const label = trimText(value.label)
      if (label === '') errors.push(path + '：名称不能为空')
      else if (label.length > CONFIG_LIMITS.label) errors.push(path + '：名称不能超过 ' + CONFIG_LIMITS.label + ' 个字符')
      const description = trimText(value.description)
      if (description.length > CONFIG_LIMITS.note) errors.push(path + '：说明不能超过 ' + CONFIG_LIMITS.note + ' 个字符')
      const rawIcon = trimText(value.icon)
      const icon = ICON_PATHS[rawIcon] ? rawIcon : ''
      const action = validateAction(value.action, path + '.动作', errors)
      return { id, label, description, icon, enabled: value.enabled !== false, action }
    }

    function validateConfig(value) {
      const errors = []
      if (!isPlainObject(value)) {
        return { config: emptyConfig(), errors: ['配置必须是一个 JSON 对象'] }
      }
      if (value.version !== CONFIG_VERSION) errors.push('配置版本不受支持（需要 version: ' + CONFIG_VERSION + '）')
      let rev = 0
      if (value.rev !== undefined) {
        if (!Number.isInteger(value.rev) || value.rev < 0) errors.push('rev 必须是非负整数')
        else rev = value.rev
      }
      let customPlacement = 'after'
      if (value.customPlacement !== undefined) {
        if (value.customPlacement === 'before' || value.customPlacement === 'after') customPlacement = value.customPlacement
        else errors.push('自定义按钮位置只能是 before 或 after')
      }
      const rawItems = Array.isArray(value.items) ? value.items : null
      if (rawItems === null) {
        errors.push('items 必须是数组')
      } else if (rawItems.length > CONFIG_LIMITS.items) {
        errors.push('自定义条目不能超过 ' + CONFIG_LIMITS.items + ' 个')
      }
      const items = []
      const seenItemIds = new Set()
      for (let i = 0; i < (rawItems || []).length; i += 1) {
        const raw = rawItems[i]
        const path = '条目 ' + (i + 1)
        if (!isPlainObject(raw)) {
          errors.push(path + '：格式无效')
          continue
        }
        const id = trimText(raw.id)
        if (id === '') errors.push(path + '：缺少 id')
        else if (id.length > 80) errors.push(path + '：id 过长')
        else if (seenItemIds.has(id)) errors.push(path + '：id 重复')
        else seenItemIds.add(id)
        const type = raw.type === 'menu' ? 'menu' : raw.type === 'button' ? 'button' : null
        if (type === null) {
          errors.push(path + '：类型只能是 button 或 menu')
          continue
        }
        const label = trimText(raw.label)
        if (label === '') errors.push(path + '：名称不能为空')
        else if (label.length > CONFIG_LIMITS.label) errors.push(path + '：名称不能超过 ' + CONFIG_LIMITS.label + ' 个字符')
        const tooltip = trimText(raw.tooltip)
        if (tooltip.length > CONFIG_LIMITS.note) errors.push(path + '：提示文字不能超过 ' + CONFIG_LIMITS.note + ' 个字符')
        const rawIcon = trimText(raw.icon)
        const icon = ICON_PATHS[rawIcon] ? rawIcon : ''
        const base = { id, type, label, icon, tooltip, enabled: raw.enabled !== false }
        if (type === 'button') {
          const action = validateAction(raw.action, path + '.动作', errors)
          items.push({ ...base, action })
        } else {
          const rawChildren = Array.isArray(raw.items) ? raw.items : null
          if (rawChildren === null || rawChildren.length === 0) errors.push(path + '：菜单至少需要一个菜单项')
          else if (rawChildren.length > CONFIG_LIMITS.menuItems) errors.push(path + '：菜单不能超过 ' + CONFIG_LIMITS.menuItems + ' 项')
          const childIds = new Set()
          const children = []
          for (let j = 0; j < (rawChildren || []).length; j += 1) {
            const child = validateMenuItem(rawChildren[j], path + '.第 ' + (j + 1) + ' 项', errors, childIds)
            if (child !== null) children.push(child)
          }
          items.push({ ...base, items: children })
        }
      }
      const config = { version: CONFIG_VERSION, rev, customPlacement, items }
      try {
        if (byteLength(JSON.stringify(config)) > CONFIG_LIMITS.bytes) errors.push('配置过大，不能超过 ' + Math.round(CONFIG_LIMITS.bytes / 1024) + ' KB')
      } catch {}
      return { config, errors }
    }

    function parseImportText(text) {
      if (typeof text !== 'string' || text.trim() === '') return { config: null, errors: ['文件内容为空'] }
      if (byteLength(text) > CONFIG_LIMITS.bytes) return { config: null, errors: ['文件过大，不能超过 ' + Math.round(CONFIG_LIMITS.bytes / 1024) + ' KB'] }
      let value
      try { value = JSON.parse(text) } catch {
        return { config: null, errors: ['不是合法的 JSON 文件'] }
      }
      return validateConfig(value)
    }

    function readLocalStorage() {
      try {
        if (typeof window === 'undefined' || !window.localStorage) return { ok: false, raw: null }
        return { ok: true, raw: window.localStorage.getItem(CONFIG_KEY) }
      } catch {
        return { ok: false, raw: null }
      }
    }

    function loadStateFromRaw(readResult) {
      if (!readResult.ok) {
        return { config: emptyConfig(), invalidRaw: null, issue: '无法访问浏览器本地存储，自定义按钮可能无法保存', storageAvailable: false }
      }
      const raw = readResult.raw
      if (raw === null || raw === undefined || raw === '') {
        return { config: emptyConfig(), invalidRaw: null, issue: null, storageAvailable: true }
      }
      try {
        const value = JSON.parse(raw)
        const result = validateConfig(value)
        if (result.errors.length > 0) {
          return { config: emptyConfig(), invalidRaw: raw, issue: '本地自定义配置无效：' + result.errors[0], storageAvailable: true }
        }
        return { config: result.config, invalidRaw: null, issue: null, storageAvailable: true }
      } catch {
        return { config: emptyConfig(), invalidRaw: raw, issue: '本地自定义配置不是合法的 JSON，已暂时忽略', storageAvailable: true }
      }
    }

    let configState = null
    const configListeners = new Set()
    let storageListenerCleanup = null

    function getConfigState() {
      if (configState === null) configState = loadStateFromRaw(readLocalStorage())
      return configState
    }
    function publishConfigState(next) {
      configState = next
      for (const listener of Array.from(configListeners)) {
        try { listener() } catch {}
      }
    }
    function refreshConfigFromStorage() {
      publishConfigState(loadStateFromRaw(readLocalStorage()))
    }
    function subscribeConfigState(listener) {
      getConfigState()
      configListeners.add(listener)
      return () => { configListeners.delete(listener) }
    }
    function useConfigState() {
      if (typeof React.useSyncExternalStore === 'function') {
        return React.useSyncExternalStore(subscribeConfigState, getConfigState, getConfigState)
      }
      const [state, setState] = React.useState(getConfigState)
      React.useEffect(() => subscribeConfigState(() => setState(getConfigState())), [])
      return state
    }
    function installStorageListener() {
      if (storageListenerCleanup !== null) return storageListenerCleanup
      if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => {}
      const onStorage = (event) => {
        if (event && event.key !== null && event.key !== CONFIG_KEY) return
        refreshConfigFromStorage()
      }
      window.addEventListener('storage', onStorage)
      storageListenerCleanup = () => {
        try { window.removeEventListener('storage', onStorage) } catch {}
        storageListenerCleanup = null
      }
      return storageListenerCleanup
    }
    function writeConfig(config, expectedRev) {
      if (!isPlainObject(config)) return { ok: false, error: '配置格式无效' }
      const candidate = { ...config, version: CONFIG_VERSION, rev: Number.isInteger(expectedRev) ? expectedRev : 0 }
      const validation = validateConfig(candidate)
      if (validation.errors.length > 0) return { ok: false, error: validation.errors.join('；') }
      let storage = null
      try {
        if (typeof window !== 'undefined' && window.localStorage) storage = window.localStorage
      } catch {}
      if (storage === null) return { ok: false, error: '无法访问浏览器本地存储，修改未保存' }
      let currentRaw = null
      try { currentRaw = storage.getItem(CONFIG_KEY) } catch {
        return { ok: false, error: '无法读取浏览器本地存储，修改未保存' }
      }
      let current = emptyConfig()
      let currentValid = true
      if (currentRaw !== null && currentRaw !== '' && currentRaw !== undefined) {
        try {
          const parsed = validateConfig(JSON.parse(currentRaw))
          if (parsed.errors.length > 0) currentValid = false
          else current = parsed.config
        } catch { currentValid = false }
      }
      if (currentValid && currentRaw !== null && currentRaw !== '' && current.rev !== candidate.rev) {
        return { ok: false, conflict: true, error: '配置已在其他窗口更新，请先重新载入最新配置再保存' }
      }
      const next = { ...validation.config, version: CONFIG_VERSION, rev: Math.max(0, currentValid ? current.rev : 0, candidate.rev) + 1 }
      const raw = JSON.stringify(next)
      if (byteLength(raw) > CONFIG_LIMITS.bytes) return { ok: false, error: '配置过大，不能超过 ' + Math.round(CONFIG_LIMITS.bytes / 1024) + ' KB' }
      try { storage.setItem(CONFIG_KEY, raw) } catch {
        return { ok: false, error: '无法写入浏览器本地存储（可能空间不足）' }
      }
      publishConfigState({ config: next, invalidRaw: null, issue: null, storageAvailable: true })
      return { ok: true, config: next }
    }

    function glyph(name, size, className) {
      const d = ICON_PATHS[name]
      if (!d) return null
      return h('svg', {
        className: className || undefined, width: size || 16, height: size || 16, viewBox: '0 0 24 24',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true', focusable: 'false',
      }, h('path', { d }))
    }
    function chevronGlyph(className) {
      return h('svg', {
        className: className || undefined, width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', focusable: 'false',
      }, h('path', { d: 'M6 9l6 6 6-6' }))
    }
    function actionNeedsInput(action) {
      return action && (action.type === 'insert-text' || action.type === 'replace-draft' || action.type === 'run-command')
    }
    function actionDisabledReason(action, input) {
      if (!action || !input) return null
      if (input.phase !== undefined && input.phase !== 'plain' && actionNeedsInput(action)) return '输入框正在提交，暂时不可用'
      if (action.type === 'run-command' && typeof input.draft === 'string' && input.draft.trim() !== '') return '请先清空输入框再运行命令'
      return null
    }
    function visibleTopItems(config) {
      if (!config || !Array.isArray(config.items)) return []
      return config.items.filter((item) => item.enabled !== false && (item.type === 'button' || (Array.isArray(item.items) && item.items.some((child) => child.enabled !== false))))
    }

    function openDockSettings(ctx) {
      try {
        let navigation = null
        if (ctx && typeof ctx.get === 'function') navigation = ctx.get('settingsNavigation')
        else if (ctx && ctx.reflect && typeof ctx.reflect.get === 'function') navigation = ctx.reflect.get('settingsNavigation')
        if (navigation && typeof navigation.open === 'function') {
          navigation.open({ section: 'composer-dock-row' })
          return true
        }
      } catch {}
      return false
    }

    function blankQuickItem(kind) {
      if (kind === 'menu') {
        return {
          id: makeId('menu'), type: 'menu', label: '', icon: 'folder', tooltip: '', enabled: true,
          items: [{ ...newActionItem('child'), label: '', icon: '', description: '' }],
        }
      }
      return {
        id: makeId('button'), type: 'button', label: '', icon: 'note', tooltip: '', enabled: true,
        action: defaultAction('insert-text'),
      }
    }

    function QuickAddDialog(props) {
      const kind = props.kind
      const isMenu = kind === 'menu'
      const snapshot = useConfigState()
      const [item, setItem] = React.useState(() => blankQuickItem(kind))
      const [errors, setErrors] = React.useState([])
      const nameRef = React.useRef(null)
      React.useEffect(() => {
        const timer = window.setTimeout(() => { try { nameRef.current?.focus() } catch {} }, 0)
        const onKey = (event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          props.onClose()
        }
        document.addEventListener('keydown', onKey, true)
        return () => {
          window.clearTimeout(timer)
          document.removeEventListener('keydown', onKey, true)
        }
      }, [])
      const patchItem = (patch) => setItem((prev) => ({ ...prev, ...patch }))
      const patchChild = (childId, patch) => setItem((prev) => ({
        ...prev,
        items: prev.items.map((child) => child.id === childId ? { ...child, ...patch } : child),
      }))
      const addChild = () => {
        setItem((prev) => prev.items.length >= CONFIG_LIMITS.menuItems
          ? prev
          : { ...prev, items: [...prev.items, { ...newActionItem('child'), label: '', icon: '', description: '' }] })
      }
      const removeChild = (childId) => {
        setItem((prev) => prev.items.length <= 1 ? prev : { ...prev, items: prev.items.filter((child) => child.id !== childId) })
      }
      const save = () => {
        let candidate
        if (isMenu) {
          candidate = {
            ...item,
            label: item.label.trim(),
            items: item.items.map((child) => ({ ...child, label: child.label.trim(), description: '', icon: '' })),
          }
        } else {
          candidate = { ...item, label: item.label.trim(), tooltip: trimText(item.tooltip) }
        }
        const next = { ...snapshot.config, items: [...snapshot.config.items, candidate] }
        const validation = validateConfig({ ...next, version: CONFIG_VERSION, rev: snapshot.config.rev })
        if (validation.errors.length > 0) {
          setErrors(validation.errors.map((message) => message.replace(/^条目 [0-9]+[：.]?\s*/, '')))
          return
        }
        const result = writeConfig(next, snapshot.config.rev)
        if (!result.ok) {
          setErrors([result.error])
          return
        }
        props.onSaved(candidate.label)
      }

      const fields = []
      fields.push(h(
        'label',
        { key: 'label', className: 'dshcc-settings-field' },
        h('span', { className: 'dshcc-settings-field-label' }, '名称'),
        h('input', {
          ref: nameRef,
          className: 'dshcc-settings-input',
          type: 'text',
          value: item.label,
          maxLength: 64,
          placeholder: isMenu ? '例如：快捷工具' : '例如：代码审查',
          onChange: (event) => patchItem({ label: event.target.value }),
        }),
        h('span', { className: 'dshcc-settings-hint' }, '最多 ' + CONFIG_LIMITS.label + ' 个字符，显示在按钮行中。'),
      ))
      fields.push(h(
        'label',
        { key: 'icon', className: 'dshcc-settings-field' },
        h('span', { className: 'dshcc-settings-field-label' }, '图标'),
        h(
          'select',
          {
            className: 'dshcc-settings-input',
            value: item.icon || '',
            onChange: (event) => patchItem({ icon: event.target.value }),
          },
          ...ICON_OPTIONS.map((pair) => h('option', { key: pair[0], value: pair[0] }, pair[1])),
        ),
      ))
      if (!isMenu) {
        fields.push(h(
          'div',
          { key: 'action', className: 'dshcc-settings-card' },
          h('div', { className: 'dshcc-settings-card-title' }, '点击按钮时执行'),
          h(ActionEditor, {
            action: item.action,
            onChange: (nextAction) => patchItem({ action: nextAction }),
          }),
        ))
      } else {
        const childCards = item.items.map((child, index) => h(
          'div',
          { key: child.id, className: 'dshcc-settings-child' },
          h(
            'div',
            { className: 'dshcc-settings-child-head' },
            h('strong', null, '菜单项 ' + (index + 1)),
            h('button', {
              type: 'button',
              className: 'dshcc-btn dshcc-btn--small dshcc-btn--danger',
              disabled: item.items.length <= 1,
              onClick: () => removeChild(child.id),
            }, '移除'),
          ),
          h(
            'label',
            { className: 'dshcc-settings-field' },
            h('span', { className: 'dshcc-settings-field-label' }, '菜单项名称'),
            h('input', {
              className: 'dshcc-settings-input',
              type: 'text',
              value: child.label,
              maxLength: 64,
              placeholder: '例如：压缩对话',
              onChange: (event) => patchChild(child.id, { label: event.target.value }),
            }),
          ),
          h(ActionEditor, {
            action: child.action,
            onChange: (nextAction) => patchChild(child.id, { action: nextAction }),
          }),
        ))
        fields.push(h(
          'div',
          { key: 'items', className: 'dshcc-settings-card' },
          h(
            'div',
            { className: 'dshcc-settings-card-head' },
            h('div', { className: 'dshcc-settings-card-title' }, '菜单项'),
            h('button', {
              type: 'button',
              className: 'dshcc-btn dshcc-btn--small',
              disabled: item.items.length >= CONFIG_LIMITS.menuItems,
              onClick: addChild,
            }, '＋ 添加菜单项'),
          ),
          ...childCards,
        ))
      }
      const errorNode = errors.length > 0
        ? h('div', { className: 'dshcc-settings-errors', role: 'alert' },
          ...errors.slice(0, 8).map((message, index) => h('div', { key: index }, '• ' + message)))
        : null
      const dialog = h(
        'div',
        {
          className: 'dshcc-modal-mask',
          role: 'presentation',
          onMouseDown: (event) => { if (event.target === event.currentTarget) props.onClose() },
        },
        h(
          'div',
          {
            className: 'dshcc-modal dshcc-quick-modal',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': isMenu ? '快速添加菜单' : '快速添加按钮',
          },
          h('div', { className: 'dshcc-modal-title' }, isMenu ? '快速添加菜单' : '快速添加按钮'),
          h('div', { className: 'dshcc-modal-text' }, isMenu
            ? '创建一个菜单，把几个常用动作收在一起。保存后会立即出现在按钮行。'
            : '创建一个快捷按钮。保存后会立即出现在按钮行，不需要打开设置页。'),
          h('div', { className: 'dshcc-quick-body' }, ...fields, errorNode),
          h(
            'div',
            { className: 'dshcc-modal-actions' },
            h('button', { type: 'button', className: 'dshcc-btn', onClick: props.onClose }, '取消'),
            h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--primary', onClick: save }, isMenu ? '添加菜单' : '添加按钮'),
          ),
        ),
      )
      return portalInto !== null && typeof document !== 'undefined' ? portalInto(dialog, document.body) : dialog
    }

    function DockManagerModal(props) {
      React.useEffect(() => {
        const onKey = (event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          props.onClose()
        }
        document.addEventListener('keydown', onKey, true)
        return () => document.removeEventListener('keydown', onKey, true)
      }, [])
      const dialog = h(
        'div',
        {
          className: 'dshcc-modal-mask dshcc-manager-mask',
          role: 'presentation',
          onMouseDown: (event) => { if (event.target === event.currentTarget) props.onClose() },
        },
        h(
          'div',
          {
            className: 'dshcc-manager-panel',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': '管理自定义按钮和菜单',
          },
          h('button', {
            type: 'button',
            className: 'dshcc-manager-close',
            title: '关闭管理',
            'aria-label': '关闭管理',
            onClick: props.onClose,
          }, '×'),
          h(SettingsPage, { close: props.onClose }),
        ),
      )
      return portalInto !== null && typeof document !== 'undefined' ? portalInto(dialog, document.body) : dialog
    }

    function DockPlusControl(props) {
      const [open, setOpen] = React.useState(false)
      const [pos, setPos] = React.useState(null)
      const [quickKind, setQuickKind] = React.useState(null)
      const [managerOpen, setManagerOpen] = React.useState(false)
      const [feedback, setFeedback] = React.useState(null)
      const triggerRef = React.useRef(null)
      const menuRef = React.useRef(null)
      const menuId = typeof React.useId === 'function' ? React.useId() : 'dshcc-plus-menu'
      const feedbackSeq = React.useRef(0)

      const showFeedback = React.useCallback((tone, text) => {
        feedbackSeq.current += 1
        setFeedback({ tone, text, seq: feedbackSeq.current })
      }, [])
      React.useEffect(() => {
        if (!feedback || typeof window === 'undefined') return undefined
        const timer = window.setTimeout(() => setFeedback(null), feedback.tone === 'error' ? 4000 : 2600)
        return () => window.clearTimeout(timer)
      }, [feedback])
      React.useEffect(() => {
        setOpen(false)
        setPos(null)
      }, [props.sessionId])

      const close = (refocus) => {
        setOpen(false)
        setPos(null)
        if (refocus) {
          try { triggerRef.current?.focus() } catch {}
        }
      }

      useIsoLayoutEffect(() => {
        if (!open || typeof window === 'undefined' || typeof document === 'undefined') return undefined
        const place = () => {
          const trigger = triggerRef.current
          const menu = menuRef.current
          if (!trigger || !menu) return
          let rect
          try { rect = trigger.getBoundingClientRect() } catch { return }
          const vw = Math.max(0, window.innerWidth || document.documentElement.clientWidth || 1024)
          const vh = Math.max(0, window.innerHeight || document.documentElement.clientHeight || 768)
          const margin = 8
          const gap = 6
          const width = Math.min(270, Math.max(200, vw - margin * 2))
          const height = menu.offsetHeight || 160
          const left = Math.min(Math.max(margin, rect.right - width), Math.max(margin, vw - margin - width))
          const below = rect.bottom + gap
          const above = rect.top - gap - height
          const top = below + height <= vh - margin ? below : Math.max(margin, above)
          setPos((prev) => (prev && Math.abs(prev.top - top) < 0.5 && Math.abs(prev.left - left) < 0.5 && prev.width === width ? prev : { top, left, width }))
        }
        const onPointerDown = (event) => {
          const target = event.target
          if (triggerRef.current && triggerRef.current.contains(target)) return
          if (menuRef.current && menuRef.current.contains(target)) return
          close(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            close(true)
            return
          }
          if (!menuRef.current || !menuRef.current.contains(event.target)) return
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return
          const entries = Array.from(menuRef.current.querySelectorAll('[role="menuitem"]:not(:disabled)'))
          if (entries.length === 0) return
          event.preventDefault()
          const current = entries.indexOf(document.activeElement)
          let next = current < 0 ? 0 : current
          if (event.key === 'ArrowDown') next = (next + 1) % entries.length
          else if (event.key === 'ArrowUp') next = (next - 1 + entries.length) % entries.length
          else if (event.key === 'Home') next = 0
          else next = entries.length - 1
          entries[next]?.focus()
        }
        const onScroll = (event) => {
          if (menuRef.current && event.target instanceof Element && menuRef.current.contains(event.target)) return
          close(false)
        }
        const onResize = () => close(false)
        place()
        const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(place) : 0
        document.addEventListener('mousedown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('scroll', onScroll, true)
        window.addEventListener('resize', onResize)
        return () => {
          if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
          document.removeEventListener('mousedown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
          window.removeEventListener('scroll', onScroll, true)
          window.removeEventListener('resize', onResize)
        }
      }, [open])

      React.useEffect(() => {
        if (!open || typeof window === 'undefined') return undefined
        const timer = window.setTimeout(() => {
          const first = menuRef.current?.querySelector('[role="menuitem"]:not(:disabled)')
          try { first?.focus() } catch {}
        }, 0)
        return () => window.clearTimeout(timer)
      }, [open])

      const items = [
        {
          id: 'add-button', label: '新增按钮', description: '名称 + 动作，保存后立即出现在按钮行', icon: 'note',
          run: () => { close(false); setQuickKind('button') },
        },
        {
          id: 'add-menu', label: '新增菜单', description: '在一个菜单里放几个常用动作', icon: 'folder',
          run: () => { close(false); setQuickKind('menu') },
        },
        {
          id: 'manage', label: '管理全部项目…', description: '排序、编辑、启用、导入导出', icon: 'checklist',
          run: () => {
            close(false)
            if (portalInto === null && typeof props.onOpenSettingsPage === 'function' && props.onOpenSettingsPage()) return
            setManagerOpen(true)
          },
        },
      ]

      const trigger = h(
        'button',
        {
          ref: triggerRef,
          type: 'button',
          className: 'dshcc-add-button',
          'data-dshcc-add': '',
          title: '添加自定义按钮或菜单',
          'aria-label': '添加自定义按钮或菜单',
          'aria-haspopup': 'menu',
          'aria-expanded': open,
          'aria-controls': open ? menuId : undefined,
          onClick: () => setOpen((value) => !value),
          onKeyDown: (event) => {
            if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
              event.preventDefault()
              setOpen(true)
            }
          },
        },
        h('svg', {
          width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
          strokeWidth: 1.9, strokeLinecap: 'round', 'aria-hidden': 'true', focusable: 'false',
        }, h('path', { d: 'M12 5v14 M5 12h14' })),
      )

      let menu = null
      if (open && typeof document !== 'undefined') {
        const menuNodes = items.map((entry) => h(
          'button',
          {
            key: entry.id,
            type: 'button',
            role: 'menuitem',
            className: 'dshcc-menu-item',
            'data-dshcc-plus-action': entry.id,
            onClick: entry.run,
          },
          glyph(entry.icon, 15, 'dshcc-menu-icon'),
          h('span', { className: 'dshcc-menu-text' },
            h('span', { className: 'dshcc-menu-label' }, entry.label),
            h('span', { className: 'dshcc-menu-desc' }, entry.description)),
        ))
        const style = pos
          ? { top: pos.top + 'px', left: pos.left + 'px', width: pos.width + 'px' }
          : { top: '0px', left: '0px', width: '270px', visibility: 'hidden' }
        const menuNode = h(
          'div',
          {
            ref: menuRef,
            id: menuId,
            className: 'dshcc-menu dshcc-plus-menu',
            role: 'menu',
            'aria-label': '添加自定义按钮或菜单',
            style,
            onMouseDown: (event) => event.stopPropagation(),
          },
          ...menuNodes,
        )
        menu = portalInto !== null ? portalInto(menuNode, document.body) : menuNode
      }

      let quickNode = null
      if (quickKind !== null) {
        quickNode = h(QuickAddDialog, {
          key: quickKind,
          kind: quickKind,
          onClose: () => setQuickKind(null),
          onSaved: (label) => {
            const kind = quickKind
            setQuickKind(null)
            showFeedback('info', '已添加' + (kind === 'menu' ? '菜单' : '按钮') + '「' + label + '」')
          },
        })
      }
      let managerNode = null
      if (managerOpen) managerNode = h(DockManagerModal, { onClose: () => setManagerOpen(false) })
      let toastNode = null
      if (feedback) {
        const toast = h('div', {
          key: 'plus-feedback-' + feedback.seq,
          className: 'dshcc-toast',
          'data-tone': feedback.tone,
          role: feedback.tone === 'error' ? 'alert' : 'status',
        }, feedback.text)
        toastNode = portalInto !== null && typeof document !== 'undefined' ? portalInto(toast, document.body) : toast
      }
      return h(React.Fragment, null, trigger, menu, quickNode, managerNode, toastNode)
    }

    // ---------------------------------------------------------------------
    // Runtime: user buttons, menus and declarative actions
    // ---------------------------------------------------------------------

    function safeHttpUrl(value) {
      const url = trimText(value)
      if (url === '') return null
      try {
        const parsed = new URL(url)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
        return parsed.href
      } catch { return null }
    }

    async function copyTextToClipboard(text) {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch {}
      try {
        if (typeof document === 'undefined') return false
        const area = document.createElement('textarea')
        area.value = text
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.left = '-9999px'
        area.style.top = '0'
        document.body.appendChild(area)
        area.select()
        const ok = typeof document.execCommand === 'function' && document.execCommand('copy')
        area.remove()
        return !!ok
      } catch { return false }
    }

    function ReplaceConfirmDialog(props) {
      const confirmRef = React.useRef(null)
      React.useEffect(() => {
        const previous = typeof document !== 'undefined' ? document.activeElement : null
        try { confirmRef.current?.focus() } catch {}
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            props.onCancel()
          }
        }
        document.addEventListener('keydown', onKey, true)
        return () => {
          document.removeEventListener('keydown', onKey, true)
          try { if (previous && typeof previous.focus === 'function') previous.focus() } catch {}
        }
      }, [])
      const dialog = h(
        'div',
        {
          className: 'dshcc-modal-mask',
          role: 'presentation',
          onMouseDown: (event) => { if (event.target === event.currentTarget) props.onCancel() },
        },
        h(
          'div',
          {
            className: 'dshcc-modal',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': '替换输入框内容',
          },
          h('div', { className: 'dshcc-modal-title' }, '替换输入框内容？'),
          h('div', { className: 'dshcc-modal-text' }, '当前草稿、引用和未发送内容将被替换。此操作不会自动发送消息。'),
          h(
            'div',
            { className: 'dshcc-modal-actions' },
            h('button', { type: 'button', className: 'dshcc-btn', onClick: props.onCancel }, '取消'),
            h('button', { type: 'button', ref: confirmRef, className: 'dshcc-btn dshcc-btn--primary', onClick: props.onConfirm }, '确认替换'),
          ),
        ),
      )
      if (portalInto !== null && typeof document !== 'undefined') return portalInto(dialog, document.body)
      return dialog
    }

    function CustomButton(props) {
      const item = props.item
      const reason = actionDisabledReason(item.action, props.input)
      return h(
        'button',
        {
          type: 'button',
          className: 'dshcc-chip',
          'data-dshcc-custom': item.id,
          title: reason || item.tooltip || item.label,
          disabled: !!reason,
          'aria-disabled': reason ? 'true' : undefined,
          onClick: () => { props.onAction(item.action) },
        },
        item.icon ? glyph(item.icon, 16, 'dshcc-chip-icon') : null,
        h('span', { className: 'dshcc-chip-label' }, item.label),
      )
    }

    function CustomMenuButton(props) {
      const item = props.item
      const input = props.input
      const [open, setOpen] = React.useState(false)
      const [pos, setPos] = React.useState(null)
      const triggerRef = React.useRef(null)
      const menuRef = React.useRef(null)
      const menuId = typeof React.useId === 'function' ? React.useId() : 'dshcc-menu-' + item.id
      const children = Array.isArray(item.items) ? item.items.filter((child) => child.enabled !== false) : []
      const close = (refocus) => {
        setOpen(false)
        setPos(null)
        if (refocus) {
          try { triggerRef.current?.focus() } catch {}
        }
      }
      React.useEffect(() => {
        setOpen(false)
        setPos(null)
      }, [item, props.sessionId])

      useIsoLayoutEffect(() => {
        if (!open || typeof window === 'undefined' || typeof document === 'undefined') return undefined
        const place = () => {
          const trigger = triggerRef.current
          const menu = menuRef.current
          if (!trigger || !menu) return
          let rect
          try { rect = trigger.getBoundingClientRect() } catch { return }
          const vw = Math.max(0, window.innerWidth || document.documentElement.clientWidth || 1024)
          const vh = Math.max(0, window.innerHeight || document.documentElement.clientHeight || 768)
          const margin = 8
          const gap = 6
          const width = Math.min(280, Math.max(180, vw - margin * 2))
          const height = menu.offsetHeight || 120
          const left = Math.min(Math.max(margin, rect.left), Math.max(margin, vw - margin - width))
          const below = rect.bottom + gap
          const above = rect.top - gap - height
          const top = below + height <= vh - margin ? below : Math.max(margin, above)
          setPos((prev) => (prev && Math.abs(prev.top - top) < 0.5 && Math.abs(prev.left - left) < 0.5 && prev.width === width ? prev : { top, left, width }))
        }
        const onPointerDown = (event) => {
          const target = event.target
          if (triggerRef.current && triggerRef.current.contains(target)) return
          if (menuRef.current && menuRef.current.contains(target)) return
          close(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            close(true)
            return
          }
          if (!menuRef.current || !menuRef.current.contains(event.target)) return
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return
          const entries = Array.from(menuRef.current.querySelectorAll('[role="menuitem"]:not(:disabled)'))
          if (entries.length === 0) return
          event.preventDefault()
          const current = entries.indexOf(document.activeElement)
          let next = current < 0 ? 0 : current
          if (event.key === 'ArrowDown') next = (next + 1) % entries.length
          else if (event.key === 'ArrowUp') next = (next - 1 + entries.length) % entries.length
          else if (event.key === 'Home') next = 0
          else if (event.key === 'End') next = entries.length - 1
          entries[next]?.focus()
        }
        const onScroll = (event) => {
          if (menuRef.current && event.target instanceof Element && menuRef.current.contains(event.target)) return
          close(false)
        }
        const onResize = () => close(false)
        place()
        const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(place) : 0
        document.addEventListener('mousedown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('scroll', onScroll, true)
        window.addEventListener('resize', onResize)
        return () => {
          if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
          document.removeEventListener('mousedown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
          window.removeEventListener('scroll', onScroll, true)
          window.removeEventListener('resize', onResize)
        }
      }, [open])

      React.useEffect(() => {
        if (!open || typeof window === 'undefined') return undefined
        const timer = window.setTimeout(() => {
          const first = menuRef.current?.querySelector('[role="menuitem"]:not(:disabled)')
          try { first?.focus() } catch {}
        }, 0)
        return () => window.clearTimeout(timer)
      }, [open])

      const trigger = h(
        'button',
        {
          ref: triggerRef,
          type: 'button',
          className: 'dshcc-chip dshcc-chip--menu',
          'data-dshcc-custom': item.id,
          title: item.tooltip || item.label,
          'aria-haspopup': 'menu',
          'aria-expanded': open,
          'aria-controls': open ? menuId : undefined,
          onClick: () => setOpen((value) => !value),
          onKeyDown: (event) => {
            if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
              event.preventDefault()
              setOpen(true)
            }
          },
        },
        item.icon ? glyph(item.icon, 16, 'dshcc-chip-icon') : null,
        h('span', { className: 'dshcc-chip-label' }, item.label),
        chevronGlyph('dshcc-chip-chevron'),
      )

      let menu = null
      if (open && typeof document !== 'undefined') {
        const menuNodes = children.map((child) => {
          const reason = actionDisabledReason(child.action, input)
          return h(
            'button',
            {
              key: child.id,
              type: 'button',
              role: 'menuitem',
              className: 'dshcc-menu-item',
              disabled: !!reason,
              title: reason || child.description || child.label,
              'data-dshcc-custom-action': child.id,
              onClick: () => {
                if (reason) return
                setOpen(false)
                setPos(null)
                props.onAction(child.action)
              },
            },
            child.icon ? glyph(child.icon, 15, 'dshcc-menu-icon') : null,
            h(
              'span',
              { className: 'dshcc-menu-text' },
              h('span', { className: 'dshcc-menu-label' }, child.label),
              (child.description || reason) ? h('span', { className: 'dshcc-menu-desc' }, reason || child.description) : null,
            ),
          )
        })
        const menuStyle = pos
          ? { top: pos.top + 'px', left: pos.left + 'px', width: pos.width + 'px' }
          : { top: '0px', left: '0px', width: '280px', visibility: 'hidden' }
        const menuNode = h(
          'div',
          {
            ref: menuRef,
            id: menuId,
            className: 'dshcc-menu',
            role: 'menu',
            'aria-label': item.label,
            style: menuStyle,
            onMouseDown: (event) => event.stopPropagation(),
          },
          children.length > 0 ? menuNodes : h('div', { className: 'dshcc-menu-empty' }, '没有启用的菜单项'),
        )
        menu = portalInto !== null ? portalInto(menuNode, document.body) : menuNode
      }
      return h(React.Fragment, null, trigger, menu)
    }

    function CustomItemsLive(props) {
      const input = props.useInput((state) => state)
      return h(CustomItemsView, { ...props, input })
    }
    function CustomItems(props) {
      if (typeof props.useInput === 'function') return h(CustomItemsLive, props)
      return h(CustomItemsView, { ...props, input: undefined })
    }
    function CustomItemsView(props) {
      const config = props.config
      const input = props.input
      const actions = props.rowProps ? props.rowProps.inputActions : undefined
      const sessionId = props.rowProps ? props.rowProps.sessionId : undefined
      const [feedback, setFeedback] = React.useState(null)
      const [pendingConfirm, setPendingConfirm] = React.useState(null)
      const runningRef = React.useRef(false)
      const feedbackSeq = React.useRef(0)
      const showFeedback = React.useCallback((tone, text) => {
        feedbackSeq.current += 1
        setFeedback({ tone, text, seq: feedbackSeq.current })
      }, [])
      React.useEffect(() => {
        if (!feedback || typeof window === 'undefined') return undefined
        const timer = window.setTimeout(() => setFeedback(null), feedback.tone === 'error' ? 4000 : 2400)
        return () => window.clearTimeout(timer)
      }, [feedback])

      const doReplace = (action) => {
        if (!actions || typeof actions.setDraft !== 'function') {
          showFeedback('error', '当前输入框不支持替换草稿')
          return
        }
        try {
          actions.setDraft(action.text)
          showFeedback('info', '已替换输入框内容')
        } catch {
          showFeedback('error', '替换输入框内容失败')
        }
      }

      const runAction = (action) => {
        if (!action || runningRef.current) return
        const reason = actionDisabledReason(action, input)
        if (reason) {
          showFeedback('error', reason)
          return
        }
        const type = action.type
        if (type === 'insert-text') {
          if (!actions || typeof actions.captureInsertion !== 'function' || typeof actions.insertText !== 'function') {
            showFeedback('error', '当前输入框不支持插入文本')
            return
          }
          try {
            const span = actions.captureInsertion()
            const ok = actions.insertText(action.text, span)
            if (!ok) showFeedback('error', '无法插入：输入内容可能已变化，请重试')
            else showFeedback('info', '已插入到输入框')
          } catch {
            showFeedback('error', '插入文本失败')
          }
          return
        }
        if (type === 'replace-draft') {
          if (typeof input?.draft === 'string' && input.draft.trim() !== '') {
            setPendingConfirm(action)
            return
          }
          doReplace(action)
          return
        }
        if (type === 'run-command') {
          if (!actions || typeof actions.setDraft !== 'function' || typeof actions.submit !== 'function') {
            showFeedback('error', '当前输入框不支持运行命令')
            return
          }
          const command = trimText(action.command)
          if (!command.startsWith('/') || command === '/' || /[\r\n]/.test(command)) {
            showFeedback('error', '命令格式无效')
            return
          }
          if (input && typeof input.draft === 'string' && input.draft.trim() !== '') {
            showFeedback('error', '请先清空输入框再运行命令')
            return
          }
          try {
            actions.setDraft(command)
            actions.submit()
          } catch {
            showFeedback('error', '提交命令失败')
          }
          return
        }
        if (type === 'open-url') {
          const href = safeHttpUrl(action.url)
          if (href === null) {
            showFeedback('error', '链接格式无效，只支持 http 或 https')
            return
          }
          try {
            const opened = window.open(href, '_blank', 'noopener,noreferrer')
            if (opened === null) showFeedback('info', '已请求打开链接；如未打开请允许弹窗')
            else showFeedback('info', '已打开链接')
          } catch {
            showFeedback('error', '打开链接失败')
          }
          return
        }
        if (type === 'copy-text') {
          if (runningRef.current) return
          runningRef.current = true
          copyTextToClipboard(action.text).then((ok) => {
            showFeedback(ok ? 'info' : 'error', ok ? '已复制到剪贴板' : '复制失败，请检查剪贴板权限')
          }).catch(() => {
            showFeedback('error', '复制失败，请检查剪贴板权限')
          }).finally(() => {
            runningRef.current = false
          })
          return
        }
        showFeedback('error', '不支持的动作类型')
      }

      const items = visibleTopItems(config)
      if (items.length === 0) return null
      const nodes = items.map((item) => item.type === 'menu'
        ? h(CustomMenuButton, { key: item.id, item, input, sessionId, onAction: runAction })
        : h(CustomButton, { key: item.id, item, input, onAction: runAction }))
      let toastNode = null
      if (feedback) {
        const toast = h('div', {
          key: 'feedback-' + feedback.seq,
          className: 'dshcc-toast',
          'data-tone': feedback.tone,
          role: feedback.tone === 'error' ? 'alert' : 'status',
          'aria-live': feedback.tone === 'error' ? 'assertive' : 'polite',
        }, feedback.text)
        toastNode = portalInto !== null && typeof document !== 'undefined' ? portalInto(toast, document.body) : toast
      }
      let modalNode = null
      if (pendingConfirm) {
        modalNode = h(ReplaceConfirmDialog, {
          key: 'confirm-replace',
          onCancel: () => setPendingConfirm(null),
          onConfirm: () => {
            const action = pendingConfirm
            setPendingConfirm(null)
            doReplace(action)
          },
        })
      }
      return h(React.Fragment, null, ...nodes, toastNode, modalNode)
    }

    // ---------------------------------------------------------------------
    // Settings page registered into the optional DSH settings.section slot
    // ---------------------------------------------------------------------

    function ActionEditor(props) {
      const action = props.action || defaultAction('insert-text')
      const type = action.type || 'insert-text'
      const patch = (next) => props.onChange(next)
      const fields = []
      fields.push(h(
        'label',
        { key: 'type', className: 'dshcc-settings-field' },
        h('span', { className: 'dshcc-settings-field-label' }, '动作类型'),
        h(
          'select',
          {
            className: 'dshcc-settings-input',
            value: type,
            onChange: (event) => patch(defaultAction(event.target.value)),
          },
          ...ACTION_TYPE_OPTIONS.map((pair) => h('option', { key: pair[0], value: pair[0] }, pair[1])),
        ),
      ))
      if (type === 'insert-text' || type === 'replace-draft' || type === 'copy-text') {
        const value = typeof action.text === 'string' ? action.text : ''
        fields.push(h(
          'label',
          { key: 'text', className: 'dshcc-settings-field' },
          h('span', { className: 'dshcc-settings-field-label' }, type === 'copy-text' ? '要复制的文本' : '文本内容'),
          h('textarea', {
            className: 'dshcc-settings-textarea',
            rows: type === 'copy-text' ? 4 : 6,
            value,
            placeholder: type === 'insert-text' ? '点击按钮后插入到当前光标处' : type === 'replace-draft' ? '点击按钮后替换输入框内容' : '点击按钮后复制到剪贴板',
            onChange: (event) => patch({ ...action, text: event.target.value }),
          }),
          h('span', { className: 'dshcc-settings-hint' }, value.length + ' / ' + CONFIG_LIMITS.text),
        ))
      } else if (type === 'run-command') {
        const value = typeof action.command === 'string' ? action.command : ''
        fields.push(h(
          'label',
          { key: 'command', className: 'dshcc-settings-field' },
          h('span', { className: 'dshcc-settings-field-label' }, '斜杠命令'),
          h('input', {
            className: 'dshcc-settings-input',
            type: 'text',
            value,
            placeholder: '/compact',
            spellCheck: false,
            onChange: (event) => patch({ ...action, command: event.target.value }),
          }),
          h('span', { className: 'dshcc-settings-hint' }, '只允许一行命令；输入框已有草稿时会禁用此动作。'),
        ))
      } else {
        const value = typeof action.url === 'string' ? action.url : ''
        fields.push(h(
          'label',
          { key: 'url', className: 'dshcc-settings-field' },
          h('span', { className: 'dshcc-settings-field-label' }, '链接地址'),
          h('input', {
            className: 'dshcc-settings-input',
            type: 'url',
            value,
            placeholder: 'https://example.com',
            spellCheck: false,
            onChange: (event) => patch({ ...action, url: event.target.value }),
          }),
          h('span', { className: 'dshcc-settings-hint' }, '只允许 http 或 https 链接。'),
        ))
      }
      return h('div', { className: 'dshcc-settings-action' }, ...fields)
    }

    function SettingsPage(props) {
      const snapshot = useConfigState()
      const [draft, setDraft] = React.useState(() => cloneJson(snapshot.config))
      const [baseRev, setBaseRev] = React.useState(snapshot.config.rev)
      const [dirty, setDirty] = React.useState(false)
      const [selectedId, setSelectedId] = React.useState(null)
      const [notice, setNotice] = React.useState(null)
      const [importErrors, setImportErrors] = React.useState([])
      const [confirmDelete, setConfirmDelete] = React.useState(null)
      const fileRef = React.useRef(null)
      const uid = typeof React.useId === 'function' ? React.useId() : 'dshcc-settings'
      const snapshotConfig = snapshot.config
      const snapshotRev = snapshotConfig.rev

      React.useEffect(() => {
        if (dirty) return
        setDraft(cloneJson(snapshotConfig))
        setBaseRev(snapshotConfig.rev)
      }, [snapshotConfig, dirty])

      const validation = React.useMemo(() => validateConfig({ ...draft, version: CONFIG_VERSION, rev: baseRev }), [draft, baseRev])
      const errors = validation.errors
      const conflict = dirty && snapshotRev !== baseRev
      const selectedIndex = selectedId === null ? -1 : draft.items.findIndex((item) => item.id === selectedId)
      const selected = selectedIndex >= 0 ? draft.items[selectedIndex] : null

      const updateDraft = (mutator) => {
        setDraft((prev) => {
          const next = cloneJson(prev)
          mutator(next)
          return next
        })
        setDirty(true)
        setNotice(null)
        setImportErrors([])
      }
      const setAction = (item, childId, nextAction) => {
        if (childId === null) {
          item.action = nextAction
          return
        }
        const child = Array.isArray(item.items) ? item.items.find((entry) => entry.id === childId) : null
        if (child) child.action = nextAction
      }
      const addItem = (type) => {
        const item = newCustomItem(type)
        updateDraft((next) => { next.items.push(item) })
        setSelectedId(item.id)
        setConfirmDelete(null)
      }
      const duplicateItem = (index) => {
        let copy = null
        updateDraft((next) => {
          copy = cloneJson(next.items[index])
          copy.id = makeId(copy.type === 'menu' ? 'menu' : 'button')
          copy.label = (copy.label + ' 副本').slice(0, CONFIG_LIMITS.label)
          if (copy.type === 'menu') {
            copy.items = copy.items.map((child) => ({ ...child, id: makeId('child') }))
          }
          next.items.splice(index + 1, 0, copy)
        })
      }
      const moveItem = (index, delta) => {
        updateDraft((next) => {
          const target = index + delta
          if (target < 0 || target >= next.items.length) return
          const moved = next.items.splice(index, 1)[0]
          next.items.splice(target, 0, moved)
        })
      }
      const removeItem = (index) => {
        const targetId = draft.items[index]?.id
        updateDraft((next) => { next.items.splice(index, 1) })
        if (selectedId === targetId) setSelectedId(null)
        setConfirmDelete(null)
      }
      const addChild = () => {
        const item = draft.items[selectedIndex]
        if (!item || item.type !== 'menu') return
        const child = newActionItem('child')
        updateDraft((next) => {
          const target = next.items.find((entry) => entry.id === item.id)
          if (target) target.items.push(child)
        })
      }
      const duplicateChild = (childIndex) => {
        const item = draft.items[selectedIndex]
        if (!item || item.type !== 'menu') return
        updateDraft((next) => {
          const target = next.items.find((entry) => entry.id === item.id)
          if (!target) return
          const copy = cloneJson(target.items[childIndex])
          copy.id = makeId('child')
          target.items.splice(childIndex + 1, 0, copy)
        })
      }
      const moveChild = (childIndex, delta) => {
        const item = draft.items[selectedIndex]
        if (!item || item.type !== 'menu') return
        updateDraft((next) => {
          const target = next.items.find((entry) => entry.id === item.id)
          if (!target) return
          const nextIndex = childIndex + delta
          if (nextIndex < 0 || nextIndex >= target.items.length) return
          const moved = target.items.splice(childIndex, 1)[0]
          target.items.splice(nextIndex, 0, moved)
        })
      }
      const removeChild = (childIndex) => {
        const item = draft.items[selectedIndex]
        if (!item || item.type !== 'menu') return
        updateDraft((next) => {
          const target = next.items.find((entry) => entry.id === item.id)
          if (target) target.items.splice(childIndex, 1)
        })
      }

      const save = () => {
        if (errors.length > 0) {
          setNotice({ tone: 'error', text: '请先修正配置错误：' + errors[0] })
          return
        }
        const result = writeConfig({ ...draft, version: CONFIG_VERSION, rev: baseRev }, baseRev)
        if (!result.ok) {
          setNotice({ tone: 'error', text: result.error })
          return
        }
        setDraft(cloneJson(result.config))
        setBaseRev(result.config.rev)
        setDirty(false)
        setConfirmDelete(null)
        setNotice({ tone: 'info', text: '已保存并立即应用' })
      }
      const discard = () => {
        setDraft(cloneJson(snapshotConfig))
        setBaseRev(snapshotConfig.rev)
        setDirty(false)
        setSelectedId(null)
        setConfirmDelete(null)
        setImportErrors([])
        setNotice({ tone: 'info', text: '已放弃未保存的修改' })
      }
      const resetDefault = () => {
        const next = emptyConfig()
        setDraft(next)
        setDirty(true)
        setSelectedId(null)
        setConfirmDelete(null)
        setImportErrors([])
        setNotice({ tone: 'info', text: '已清空自定义条目，点击“保存更改”后生效' })
      }
      const exportConfig = () => {
        if (errors.length > 0) {
          setNotice({ tone: 'error', text: '当前配置有错误，修正后才能导出' })
          return
        }
        try {
          const blob = new Blob([JSON.stringify(validation.config, null, 2)], { type: 'application/json' })
          const url = URL.createObjectURL(blob)
          const anchor = document.createElement('a')
          anchor.href = url
          anchor.download = 'dsh-composer-dock-row.custom.json'
          document.body.appendChild(anchor)
          anchor.click()
          anchor.remove()
          window.setTimeout(() => { try { URL.revokeObjectURL(url) } catch {} }, 0)
          setNotice({ tone: 'info', text: '已导出配置 JSON' })
        } catch {
          setNotice({ tone: 'error', text: '导出配置失败' })
        }
      }
      const importFile = (event) => {
        const input = event.target
        const file = input.files && input.files[0]
        input.value = ''
        if (!file) return
        if (typeof file.text === 'function') {
          file.text().then((text) => {
            const result = parseImportText(text)
            if (result.errors.length > 0) {
              setImportErrors(result.errors)
              setNotice({ tone: 'error', text: '导入失败，请修正文件后重试' })
              return
            }
            setDraft(cloneJson(result.config))
            setDirty(true)
            setSelectedId(null)
            setConfirmDelete(null)
            setImportErrors([])
            setNotice({ tone: 'info', text: '已载入导入的配置；检查后点击“保存更改”即可应用' })
          }).catch(() => {
            setImportErrors(['无法读取这个文件'])
            setNotice({ tone: 'error', text: '读取导入文件失败' })
          })
        }
      }

      const statusNode = notice
        ? h('div', { className: 'dshcc-settings-notice', 'data-tone': notice.tone, role: notice.tone === 'error' ? 'alert' : 'status' }, notice.text)
        : null
      const issueNode = snapshot.issue
        ? h('div', { className: 'dshcc-settings-notice', 'data-tone': 'error', role: 'alert' }, snapshot.issue + (snapshot.invalidRaw ? '（原始内容尚未被覆盖，可恢复默认或导入有效配置后再保存）' : ''))
        : null
      const conflictNode = conflict
        ? h(
          'div',
          { className: 'dshcc-settings-notice', 'data-tone': 'warning', role: 'alert' },
          '配置已在其他窗口更新，当前页面有未保存修改。 ',
          h('button', {
            type: 'button',
            className: 'dshcc-link-button',
            onClick: () => {
              setDraft(cloneJson(snapshotConfig))
              setBaseRev(snapshotConfig.rev)
              setDirty(false)
              setSelectedId(null)
              setConfirmDelete(null)
              setNotice({ tone: 'info', text: '已载入其他窗口保存的最新配置' })
            },
          }, '放弃当前修改并载入最新配置'),
        )
        : null
      const importErrorsNode = importErrors.length > 0
        ? h('div', { className: 'dshcc-settings-errors', role: 'alert' }, ...importErrors.slice(0, 12).map((message, index) => h('div', { key: index }, '• ' + message)))
        : null
      const validationNode = errors.length > 0
        ? h(
          'div',
          { className: 'dshcc-settings-errors', role: 'alert' },
          h('div', { key: 'summary' }, '当前配置有 ' + errors.length + ' 个问题，修正后才能保存：'),
          ...errors.slice(0, 8).map((message, index) => h('div', { key: 'error-' + index }, '• ' + message)),
          errors.length > 8 ? h('div', { key: 'more' }, '… 还有 ' + (errors.length - 8) + ' 项') : null,
        )
        : null

      const actionsBar = h(
        'div',
        { className: 'dshcc-settings-bar' },
        h('div', { className: 'dshcc-settings-bar-info' }, dirty ? '有未保存的修改' : (snapshot.storageAvailable ? '配置已同步到本地浏览器存储' : '本地存储不可用')),
        h(
          'div',
          { className: 'dshcc-settings-bar-actions' },
          h('button', { type: 'button', className: 'dshcc-btn', onClick: discard, disabled: !dirty && selectedId === null }, '放弃修改'),
          h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--primary', onClick: save, disabled: errors.length > 0 || !dirty }, '保存更改'),
        ),
      )

      const header = h(
        'div',
        { className: 'dshcc-settings-head' },
        h('div', null,
          h('h2', { className: 'dshcc-settings-title' }, '输入框工具栏'),
          h('p', { className: 'dshcc-settings-desc' }, '创建自己的按钮和菜单，和「移动工作区」「模式切换」等插件控件一起显示在输入框上方。'),
        ),
        h(
          'div',
          { className: 'dshcc-settings-tools' },
          h('input', { ref: fileRef, type: 'file', accept: '.json,application/json', style: { display: 'none' }, onChange: importFile }),
          h('button', { type: 'button', className: 'dshcc-btn', onClick: () => fileRef.current?.click() }, '导入 JSON'),
          h('button', { type: 'button', className: 'dshcc-btn', onClick: exportConfig, disabled: errors.length > 0 }, '导出 JSON'),
          h('button', { type: 'button', className: 'dshcc-btn', onClick: resetDefault }, '恢复默认'),
        ),
      )

      let body = null
      if (selected !== null) {
        const item = draft.items[selectedIndex]
        const editFields = []
        editFields.push(h(
          'div',
          { key: 'top', className: 'dshcc-settings-editor-head' },
          h('button', { type: 'button', className: 'dshcc-btn', onClick: () => { setSelectedId(null); setConfirmDelete(null) } }, '← 返回列表'),
          h('strong', null, item.type === 'menu' ? '编辑菜单' : '编辑按钮'),
        ))
        editFields.push(h(
          'div',
          { key: 'basic', className: 'dshcc-settings-card' },
          h('div', { className: 'dshcc-settings-card-title' }, '基本信息'),
          h(
            'label',
            { className: 'dshcc-settings-field' },
            h('span', { className: 'dshcc-settings-field-label' }, '名称'),
            h('input', {
              className: 'dshcc-settings-input',
              type: 'text',
              value: item.label,
              maxLength: 64,
              onChange: (event) => updateDraft((next) => { next.items[selectedIndex].label = event.target.value }),
            }),
            h('span', { className: 'dshcc-settings-hint' }, '最多 ' + CONFIG_LIMITS.label + ' 个字符；超出时按钮内省略显示。'),
          ),
          h(
            'label',
            { className: 'dshcc-settings-field' },
            h('span', { className: 'dshcc-settings-field-label' }, '图标'),
            h(
              'select',
              {
                className: 'dshcc-settings-input',
                value: item.icon || '',
                onChange: (event) => updateDraft((next) => { next.items[selectedIndex].icon = event.target.value }),
              },
              ...ICON_OPTIONS.map((pair) => h('option', { key: pair[0], value: pair[0] }, pair[1])),
            ),
          ),
          h(
            'label',
            { className: 'dshcc-settings-field' },
            h('span', { className: 'dshcc-settings-field-label' }, '悬停提示'),
            h('input', {
              className: 'dshcc-settings-input',
              type: 'text',
              value: item.tooltip || '',
              placeholder: '可选，鼠标悬停时显示',
              onChange: (event) => updateDraft((next) => { next.items[selectedIndex].tooltip = event.target.value }),
            }),
          ),
          h(
            'label',
            { className: 'dshcc-settings-check' },
            h('input', {
              type: 'checkbox',
              checked: item.enabled !== false,
              onChange: (event) => updateDraft((next) => { next.items[selectedIndex].enabled = event.target.checked }),
            }),
            h('span', null, '启用这个条目'),
          ),
        ))
        if (item.type === 'button') {
          editFields.push(h(
            'div',
            { key: 'action', className: 'dshcc-settings-card' },
            h('div', { className: 'dshcc-settings-card-title' }, '按钮动作'),
            h(ActionEditor, {
              action: item.action,
              onChange: (nextAction) => updateDraft((next) => { setAction(next.items[selectedIndex], null, nextAction) }),
            }),
          ))
        } else {
          const childCards = item.items.map((child, childIndex) => h(
            'div',
            { key: child.id, className: 'dshcc-settings-child' },
            h(
              'div',
              { className: 'dshcc-settings-child-head' },
              h('strong', null, '菜单项 ' + (childIndex + 1)),
              h(
                'div',
                { className: 'dshcc-settings-row-actions' },
                h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small', disabled: childIndex === 0, onClick: () => moveChild(childIndex, -1) }, '上移'),
                h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small', disabled: childIndex === item.items.length - 1, onClick: () => moveChild(childIndex, 1) }, '下移'),
                h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small', onClick: () => duplicateChild(childIndex) }, '复制'),
                h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small dshcc-btn--danger', onClick: () => removeChild(childIndex) }, '删除'),
              ),
            ),
            h(
              'label',
              { className: 'dshcc-settings-field' },
              h('span', { className: 'dshcc-settings-field-label' }, '名称'),
              h('input', {
                className: 'dshcc-settings-input',
                type: 'text',
                value: child.label,
                maxLength: 64,
                onChange: (event) => updateDraft((next) => { next.items[selectedIndex].items[childIndex].label = event.target.value }),
              }),
            ),
            h(
              'div',
              { className: 'dshcc-settings-grid' },
              h(
                'label',
                { className: 'dshcc-settings-field' },
                h('span', { className: 'dshcc-settings-field-label' }, '说明'),
                h('input', {
                  className: 'dshcc-settings-input',
                  type: 'text',
                  value: child.description || '',
                  placeholder: '可选，显示在菜单项下方',
                  onChange: (event) => updateDraft((next) => { next.items[selectedIndex].items[childIndex].description = event.target.value }),
                }),
              ),
              h(
                'label',
                { className: 'dshcc-settings-field' },
                h('span', { className: 'dshcc-settings-field-label' }, '图标'),
                h(
                  'select',
                  {
                    className: 'dshcc-settings-input',
                    value: child.icon || '',
                    onChange: (event) => updateDraft((next) => { next.items[selectedIndex].items[childIndex].icon = event.target.value }),
                  },
                  ...ICON_OPTIONS.map((pair) => h('option', { key: pair[0], value: pair[0] }, pair[1])),
                ),
              ),
            ),
            h(
              'label',
              { className: 'dshcc-settings-check' },
              h('input', {
                type: 'checkbox',
                checked: child.enabled !== false,
                onChange: (event) => updateDraft((next) => { next.items[selectedIndex].items[childIndex].enabled = event.target.checked }),
              }),
              h('span', null, '启用这个菜单项'),
            ),
            h(ActionEditor, {
              action: child.action,
              onChange: (nextAction) => updateDraft((next) => { setAction(next.items[selectedIndex], child.id, nextAction) }),
            }),
          ))
          editFields.push(h(
            'div',
            { key: 'menu-items', className: 'dshcc-settings-card' },
            h('div', { className: 'dshcc-settings-card-head' },
              h('div', { className: 'dshcc-settings-card-title' }, '菜单项'),
              h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small', disabled: item.items.length >= CONFIG_LIMITS.menuItems, onClick: addChild }, '添加菜单项'),
            ),
            h('p', { className: 'dshcc-settings-hint' }, '菜单最多 ' + CONFIG_LIMITS.menuItems + ' 项，全部启用的菜单项都不可用时会自动隐藏入口。'),
            ...childCards,
          ))
        }
        body = h('div', { className: 'dshcc-settings-editor' }, ...editFields)
      } else {
        const listRows = draft.items.map((item, index) => {
          const summary = item.type === 'menu'
            ? '菜单 · ' + (item.items ? item.items.length : 0) + ' 项'
            : '按钮 · ' + (ACTION_LABELS[item.action?.type] || '未知动作')
          const confirming = confirmDelete === item.id
          return h(
            'div',
            { key: item.id, className: 'dshcc-settings-item' },
            h(
              'label',
              { className: 'dshcc-settings-item-check' },
              h('input', {
                type: 'checkbox',
                checked: item.enabled !== false,
                'aria-label': '启用 ' + item.label,
                onChange: (event) => updateDraft((next) => { next.items[index].enabled = event.target.checked }),
              }),
            ),
            h('span', { className: 'dshcc-settings-item-glyph' }, item.icon ? glyph(item.icon, 16) : glyph(item.type === 'menu' ? 'folder' : 'note', 16)),
            h(
              'div',
              { className: 'dshcc-settings-item-main' },
              h('div', { className: 'dshcc-settings-item-title' }, item.label || '（未命名）'),
              h('div', { className: 'dshcc-settings-item-meta' }, summary + (item.enabled === false ? ' · 已停用' : '')),
            ),
            h(
              'div',
              { className: 'dshcc-settings-row-actions' },
              confirming
                ? h(React.Fragment, null,
                  h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small dshcc-btn--danger', onClick: () => removeItem(index) }, '确认删除'),
                  h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small', onClick: () => setConfirmDelete(null) }, '取消'),
                )
                : h(React.Fragment, null,
                  h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small', disabled: index === 0, onClick: () => moveItem(index, -1) }, '上移'),
                  h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small', disabled: index === draft.items.length - 1, onClick: () => moveItem(index, 1) }, '下移'),
                  h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small', onClick: () => { setSelectedId(item.id); setConfirmDelete(null) } }, '编辑'),
                  h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small', disabled: draft.items.length >= CONFIG_LIMITS.items, onClick: () => duplicateItem(index) }, '复制'),
                  h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small dshcc-btn--danger', onClick: () => setConfirmDelete(item.id) }, '删除'),
                ),
            ),
          )
        })
        body = h(
          'div',
          { className: 'dshcc-settings-list' },
          h(
            'div',
            { className: 'dshcc-settings-card' },
            h('div', { className: 'dshcc-settings-card-title' }, '显示位置'),
            h(
              'div',
              { className: 'dshcc-settings-radio-row' },
              h('label', { className: 'dshcc-settings-radio' },
                h('input', { type: 'radio', name: uid + '-placement', checked: draft.customPlacement !== 'before', onChange: () => updateDraft((next) => { next.customPlacement = 'after' }) }),
                h('span', null, '插件按钮之后（默认）'),
              ),
              h('label', { className: 'dshcc-settings-radio' },
                h('input', { type: 'radio', name: uid + '-placement', checked: draft.customPlacement === 'before', onChange: () => updateDraft((next) => { next.customPlacement = 'before' }) }),
                h('span', null, '插件按钮之前'),
              ),
            ),
            h('p', { className: 'dshcc-settings-hint' }, '只影响自定义分组相对第三方插件按钮的位置，不会改变第三方插件内部的排序。'),
          ),
          h(
            'div',
            { className: 'dshcc-settings-card' },
            h(
              'div',
              { className: 'dshcc-settings-card-head' },
              h('div', { className: 'dshcc-settings-card-title' }, '自定义条目'),
              h('div', { className: 'dshcc-settings-add-actions' },
                h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small', disabled: draft.items.length >= CONFIG_LIMITS.items, onClick: () => addItem('button') }, '＋ 新增按钮'),
                h('button', { type: 'button', className: 'dshcc-btn dshcc-btn--small', disabled: draft.items.length >= CONFIG_LIMITS.items, onClick: () => addItem('menu') }, '＋ 新增菜单'),
              ),
            ),
            draft.items.length === 0
              ? h('div', { className: 'dshcc-settings-empty' }, '还没有自定义按钮或菜单。点击右上角“新增按钮”或“新增菜单”开始；第三方插件按钮不受影响。')
              : h('div', { className: 'dshcc-settings-items' }, ...listRows),
          ),
        )
      }

      return h(
        'div',
        { className: 'dshcc-settings' },
        header,
        issueNode,
        conflictNode,
        statusNode,
        importErrorsNode,
        validationNode,
        actionsBar,
        body,
      )
    }

    function RowEntry(props) {
      const configSnapshot = useConfigState()
      const anchorRef = React.useRef(null)
      const viewportRef = React.useRef(null)
      const trackRef = React.useRef(null)
      const thumbRef = React.useRef(null)
      const hostRef = React.useRef(null)
      const inlineHostRef = React.useRef(null)
      const dragCleanupRef = React.useRef(null)
      const [host, setHost] = React.useState(null)
      const [inline, setInline] = React.useState(portalInto === null)
      const [rowVisible, setRowVisible] = React.useState(false)
      const [metrics, setMetrics] = React.useState(EMPTY_METRICS)
      const allow = useAllowConversation(props)
      const viewportId = typeof React.useId === 'function' ? React.useId() : 'dshcc-viewport'
      const renderSlot = props.renderSlot
      const showRow = allow && rowVisible

      // Create the external host exactly once per RowEntry mount.
      useIsoLayoutEffect(() => {
        if (typeof document === 'undefined') return undefined
        if (portalInto === null) {
          setInline(true)
          warnMountOnce(new Error('react-dom createPortal unavailable'))
          return undefined
        }
        const anchor = anchorRef.current
        if (anchor === null) return undefined
        const target = findMount(anchor)
        if (target === null) {
          setInline(true)
          warnMountOnce(new Error('composer anchor not found'))
          return undefined
        }
        const el = document.createElement('div')
        el.className = 'dshcc-row dshcc-row--empty'
        el.setAttribute('data-dshcc-row', '')
        el.setAttribute('aria-hidden', 'true')
        target.container.insertBefore(el, target.stack)
        hostRef.current = el
        setHost(el)

        const ensure = () => {
          const next = findMount(anchor)
          if (next === null) return
          if (el.parentElement !== next.container || el.nextSibling !== next.stack) {
            next.container.insertBefore(el, next.stack)
          }
        }
        const observer = typeof MutationObserver === 'function' ? new MutationObserver(() => { try { ensure() } catch {} }) : null
        observer?.observe(target.container, { childList: true })
        const seat = anchor.closest('[data-composer-seat]')
        const seatObserver = seat !== null && typeof MutationObserver === 'function'
          ? new MutationObserver(() => { try { ensure() } catch {} })
          : null
        seatObserver?.observe(seat, { childList: true })
        const onResize = () => { try { ensure() } catch {} }
        window.addEventListener('resize', onResize)

        return () => {
          window.removeEventListener('resize', onResize)
          observer?.disconnect()
          seatObserver?.disconnect()
          dragCleanupRef.current?.()
          dragCleanupRef.current = null
          if (hostRef.current === el) hostRef.current = null
          el.remove()
          setHost(null)
        }
      }, [])

      // Keep the external host's emptiness class in sync (inline hosts use React props below).
      useIsoLayoutEffect(() => {
        if (inline || host === null) return
        host.classList.toggle('dshcc-row--empty', !showRow)
        if (showRow) {
          host.removeAttribute('aria-hidden')
          host.inert = false
        } else {
          host.setAttribute('aria-hidden', 'true')
          host.inert = true
        }
      }, [inline, host, showRow])

      // Measure overflow, drive the custom scrollbar and watch layout/content changes.
      useIsoLayoutEffect(() => {
        const layoutHost = inline ? inlineHostRef.current : host
        const viewport = viewportRef.current
        if (!allow || viewport === null || layoutHost === null) {
          setRowVisible(false)
          setMetrics((prev) => (sameMetrics(prev, EMPTY_METRICS) ? prev : EMPTY_METRICS))
          return undefined
        }
        let disposed = false
        let raf = 0

        const measure = () => {
          raf = 0
          if (disposed) return
          const vp = viewportRef.current
          if (vp === null) return
          const visible = hasVisibleControl(vp)
          setRowVisible((prev) => (prev === visible ? prev : visible))
          if (!visible) {
            setMetrics((prev) => (sameMetrics(prev, EMPTY_METRICS) ? prev : EMPTY_METRICS))
            return
          }
          const sw = vp.scrollWidth
          const cw = vp.clientWidth
          const max = Math.max(0, sw - cw)
          const overflow = max > 0.5
          if (!overflow && vp.scrollLeft !== 0) vp.scrollLeft = 0
          const trackW = cw
          const thumbW = overflow ? Math.min(trackW, Math.max(24, (trackW * cw) / Math.max(sw, 1))) : 0
          const travel = Math.max(0, trackW - thumbW)
          const offset = overflow && max > 0 ? Math.min(travel, Math.max(0, (vp.scrollLeft / max) * travel)) : 0
          const next = {
            overflow,
            maxScroll: max,
            thumbWidth: thumbW,
            thumbOffset: offset,
            trackWidth: trackW,
            valueNow: Math.round(vp.scrollLeft),
          }
          setMetrics((prev) => (sameMetrics(prev, next) ? prev : next))
        }

        const schedule = () => {
          if (disposed || raf !== 0) return
          raf = typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame(measure)
            : setTimeout(measure, 0)
        }

        const onFocusIn = (event) => {
          const vp = viewportRef.current
          if (vp === null) return
          const target = event.target
          if (typeof Element === 'undefined' || !(target instanceof Element) || !vp.contains(target)) return
          const vr = vp.getBoundingClientRect()
          const tr = target.getBoundingClientRect()
          if (tr.width <= 0 || tr.height <= 0) return
          const pad = 4
          if (tr.left < vr.left) vp.scrollLeft += tr.left - vr.left - pad
          else if (tr.right > vr.right) vp.scrollLeft += tr.right - vr.right + pad
          else return
          schedule()
        }

        measure()
        const onScroll = () => schedule()
        viewport.addEventListener('scroll', onScroll, { passive: true })
        viewport.addEventListener('focusin', onFocusIn)

        const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
        ro?.observe(viewport)
        const mo = typeof MutationObserver === 'function' ? new MutationObserver(schedule) : null
        mo?.observe(viewport, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'disabled'],
        })
        if (typeof document !== 'undefined' && document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
          document.fonts.ready.then(schedule).catch(() => {})
        }

        return () => {
          disposed = true
          if (raf !== 0) {
            if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
            else clearTimeout(raf)
            raf = 0
          }
          viewport.removeEventListener('scroll', onScroll)
          viewport.removeEventListener('focusin', onFocusIn)
          ro?.disconnect()
          mo?.disconnect()
        }
      }, [allow, host, inline, configSnapshot.config])

      // Pointer drag and click-to-jump for the custom scrollbar.
      const onTrackPointerDown = (event) => {
        const vp = viewportRef.current
        const track = trackRef.current
        if (vp === null || track === null) return
        if (event.button !== undefined && event.button !== 0) return
        const max = Math.max(0, vp.scrollWidth - vp.clientWidth)
        if (max <= 0.5) return
        event.preventDefault()
        dragCleanupRef.current?.()
        dragCleanupRef.current = null
        const rect = track.getBoundingClientRect()
        const trackW = rect.width
        if (trackW <= 0) return
        const thumbW = Math.min(trackW, Math.max(24, (trackW * vp.clientWidth) / Math.max(vp.scrollWidth, 1)))
        const travel = Math.max(0, trackW - thumbW)
        if (travel <= 0) return
        const currentOffset = (vp.scrollLeft / max) * travel
        const isThumb = event.target === thumbRef.current ||
          (typeof Element !== 'undefined' && event.target instanceof Element && event.target.closest('.dshcc-thumb') !== null)
        const grabOffset = isThumb
          ? Math.max(0, Math.min(thumbW, event.clientX - rect.left - currentOffset))
          : thumbW / 2
        const apply = (clientX) => {
          const left = Math.max(0, Math.min(travel, clientX - rect.left - grabOffset))
          vp.scrollLeft = (left / travel) * max
        }
        apply(event.clientX)
        const onMove = (ev) => {
          ev.preventDefault()
          apply(ev.clientX)
        }
        const onUp = () => {
          dragCleanupRef.current?.()
          dragCleanupRef.current = null
        }
        window.addEventListener('pointermove', onMove, { passive: false })
        window.addEventListener('pointerup', onUp, { passive: true })
        window.addEventListener('pointercancel', onUp, { passive: true })
        dragCleanupRef.current = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onUp)
        }
        try {
          track.setPointerCapture?.(event.pointerId)
        } catch {}
      }

      const onTrackKeyDown = (event) => {
        const vp = viewportRef.current
        if (vp === null) return
        const max = Math.max(0, vp.scrollWidth - vp.clientWidth)
        if (max <= 0) return
        let next = vp.scrollLeft
        if (event.key === 'ArrowLeft') next -= 40
        else if (event.key === 'ArrowRight') next += 40
        else if (event.key === 'Home') next = 0
        else if (event.key === 'End') next = max
        else return
        next = Math.max(0, Math.min(max, next))
        if (next !== vp.scrollLeft) {
          event.preventDefault()
          vp.scrollLeft = next
        }
      }

      const customConfig = configSnapshot.config
      const customVisible = allow && visibleTopItems(customConfig).length > 0
      const children = allow && typeof renderSlot === 'function' ? renderSlot(ITEMS_SLOT, {}) : null
      const customBefore = customVisible && customConfig.customPlacement === 'before'
        ? h(CustomItems, { config: customConfig, rowProps: props })
        : null
      const customAfter = customVisible && customConfig.customPlacement !== 'before'
        ? h(CustomItems, { config: customConfig, rowProps: props })
        : null
      const viewport = h(
        'div',
        {
          className: 'dshcc-viewport',
          ref: viewportRef,
          id: viewportId,
        },
        customBefore,
        children,
        customAfter,
        allow ? h(DockPlusControl, { key: 'dshcc-plus', sessionId: props.sessionId, onOpenSettingsPage: props.openDockSettings }) : null,
      )
      const track = h(
        'div',
        {
          className: 'dshcc-track',
          ref: trackRef,
          role: 'scrollbar',
          'aria-orientation': 'horizontal',
          'aria-controls': viewportId,
          'aria-valuemin': 0,
          'aria-valuemax': Math.round(metrics.maxScroll),
          'aria-valuenow': metrics.valueNow,
          'aria-hidden': metrics.overflow ? undefined : 'true',
          'data-visible': metrics.overflow && showRow ? 'true' : 'false',
          tabIndex: metrics.overflow && showRow ? 0 : -1,
          onPointerDown: onTrackPointerDown,
          onKeyDown: onTrackKeyDown,
          onDragStart: (event) => event.preventDefault(),
        },
        h('div', {
          className: 'dshcc-thumb',
          ref: thumbRef,
          style: {
            width: metrics.thumbWidth + 'px',
            transform: 'translateX(' + metrics.thumbOffset + 'px)',
          },
        }),
      )
      const body = h(React.Fragment, null, viewport, track)

      if (!inline && host !== null && portalInto !== null) {
        return h(
          React.Fragment,
          null,
          h('span', { ref: anchorRef, className: 'dshcc-anchor', hidden: true, 'aria-hidden': 'true' }),
          portalInto(body, host),
        )
      }
      if (inline) {
        return h(
          React.Fragment,
          null,
          h('span', { ref: anchorRef, className: 'dshcc-anchor', hidden: true, 'aria-hidden': 'true' }),
          h(
            'div',
            {
              ref: inlineHostRef,
              className: 'dshcc-row dshcc-row--inline' + (showRow ? '' : ' dshcc-row--empty'),
              'data-dshcc-row': '',
              'aria-hidden': showRow ? undefined : 'true',
              inert: showRow ? undefined : true,
            },
            body,
          ),
        )
      }
      return h('span', { ref: anchorRef, className: 'dshcc-anchor', hidden: true, 'aria-hidden': 'true' })
    }

    const CSS = `
      .dshcc-anchor { display: none !important; }
      .dshcc-row {
        position: relative; left: 4px;
        box-sizing: border-box; display: block; flex: none;
        height: 38px;
        width: calc(100% - var(--dsh-composer-side-clearance, 0px) * 2);
        max-width: var(--dsh-composer-card-max-width, 100%);
        margin: 0 auto 5px; padding: 0; min-width: 0;
      }
      .dshcc-row--inline { margin-bottom: -1px; }
      .dshcc-row--empty { height: 0; margin: 0; overflow: hidden; pointer-events: none; }
      .dshcc-viewport {
        box-sizing: border-box; display: flex; flex-direction: row; flex-wrap: nowrap;
        align-items: center; gap: 6px;
        width: 100%; height: 32px; min-width: 0;
        overflow-x: auto; overflow-y: hidden;
        overscroll-behavior-x: contain;
        scroll-padding-inline: 6px;
        scrollbar-width: none; -ms-overflow-style: none;
      }
      .dshcc-viewport::-webkit-scrollbar { display: none; width: 0; height: 0; }
      .dshcc-viewport [data-slot-item] > * { flex: 0 0 auto; }
      .dshcc-viewport > * { flex: 0 0 auto; }
      .dshcc-track {
        position: absolute; left: 0; right: 0; bottom: 0; height: 4px;
        border-radius: 999px; box-sizing: border-box;
        background: color-mix(in srgb, var(--dsw-alias-label-primary, #9ca3af) 14%, transparent);
        touch-action: none; cursor: pointer; user-select: none;
      }
      .dshcc-track[data-visible="false"] { visibility: hidden; pointer-events: none; }
      .dshcc-track:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4f8cff)); outline-offset: 1px; }
      .dshcc-thumb {
        height: 4px; border-radius: 999px; box-sizing: border-box;
        background: color-mix(in srgb, var(--dsw-alias-label-primary, #9ca3af) 38%, transparent);
        will-change: transform;
      }
      .dshcc-track:hover .dshcc-thumb { background: color-mix(in srgb, var(--dsw-alias-label-primary, #9ca3af) 55%, transparent); }

      .dshcc-chip {
        box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px;
        height: 32px; max-width: 240px; flex: 0 0 auto; min-width: 0;
        padding: 0 10px; border: .5px solid var(--dsw-alias-border-l2, #d5d9e0);
        border-radius: var(--dsw-radius-md, 10px);
        background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, #ffffff) 55%, transparent);
        color: var(--dsw-alias-label-primary, #1f2937);
        font: inherit; font-size: 13px; line-height: 20px; white-space: nowrap; cursor: pointer;
        transition: background-color .15s ease, border-color .15s ease;
      }
      .dshcc-chip:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .12)); border-color: var(--dsw-alias-border-l1, #c2c8d2); }
      .dshcc-chip:active { transform: translateY(.5px); }
      .dshcc-chip:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4f8cff)); outline-offset: 1px; }
      .dshcc-chip:disabled { opacity: .45; cursor: not-allowed; transform: none; }
      .dshcc-chip-icon { flex: 0 0 auto; display: block; }
      .dshcc-chip-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dshcc-chip-chevron { flex: 0 0 auto; opacity: .65; }

      .dshcc-add-button {
        box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center;
        width: 32px; height: 32px; flex: 0 0 auto; padding: 0; border: 0; border-radius: var(--dsw-radius-md, 8px);
        background: transparent; color: var(--dsw-alias-label-tertiary, #6b7280); cursor: pointer;
        transition: background-color .15s ease, color .15s ease;
      }
      .dshcc-add-button:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .12)); color: var(--dsw-alias-label-primary, #1f2937); }
      .dshcc-add-button:active { transform: translateY(.5px); }
      .dshcc-add-button:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4f8cff)); outline-offset: 1px; }

      .dshcc-menu {
        position: fixed; z-index: 2147482800; box-sizing: border-box;
        display: flex; flex-direction: column; gap: 2px; padding: 4px;
        max-height: min(380px, calc(100vh - 16px)); overflow-y: auto;
        border: .5px solid var(--dsw-alias-border-l2, #d5d9e0); border-radius: var(--dsw-radius-lg, 12px);
        background: var(--dsw-alias-bg-layer-2, #ffffff); color: var(--dsw-alias-label-primary, #1f2937);
        box-shadow: 0 10px 30px rgba(0, 0, 0, .16), 0 2px 8px rgba(0, 0, 0, .08);
        font: inherit; font-size: 13px; line-height: 20px;
      }
      .dshcc-menu-item {
        box-sizing: border-box; display: flex; align-items: flex-start; gap: 8px; width: 100%;
        padding: 7px 8px; border: 0; border-radius: var(--dsw-radius-md, 8px);
        background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
      }
      .dshcc-menu-item:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .12)); }
      .dshcc-menu-item:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4f8cff)); outline-offset: -2px; }
      .dshcc-menu-item:disabled { opacity: .45; cursor: not-allowed; }
      .dshcc-menu-icon { flex: 0 0 auto; margin-top: 2px; }
      .dshcc-menu-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1; }
      .dshcc-menu-label { font-size: 13px; line-height: 18px; overflow-wrap: anywhere; }
      .dshcc-menu-desc { font-size: 11.5px; line-height: 16px; color: var(--dsw-alias-label-tertiary, #6b7280); overflow-wrap: anywhere; }
      .dshcc-menu-empty { padding: 8px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, #6b7280); }

      .dshcc-toast {
        position: fixed; left: 50%; bottom: 92px; transform: translateX(-50%);
        z-index: 2147482900; max-width: min(420px, calc(100vw - 24px)); box-sizing: border-box;
        padding: 8px 14px; border: .5px solid var(--dsw-alias-border-l2, #d5d9e0); border-radius: 10px;
        background: var(--dsw-alias-bg-layer-2, #ffffff); color: var(--dsw-alias-label-primary, #1f2937);
        box-shadow: 0 8px 24px rgba(0, 0, 0, .16); font-size: 12.5px; line-height: 18px; text-align: center;
        pointer-events: none;
      }
      .dshcc-toast[data-tone="error"] { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #d14343) 45%, transparent); color: var(--dsw-alias-state-error-primary, #b42318); }

      .dshcc-modal-mask {
        position: fixed; inset: 0; z-index: 2147483000; box-sizing: border-box;
        display: flex; align-items: center; justify-content: center; padding: 16px;
        background: rgba(0, 0, 0, .36);
      }
      .dshcc-modal {
        width: min(400px, 100%); box-sizing: border-box; padding: 18px;
        border: .5px solid var(--dsw-alias-border-l2, #d5d9e0); border-radius: var(--dsw-radius-xl, 14px);
        background: var(--dsw-alias-bg-layer-2, #ffffff); color: var(--dsw-alias-label-primary, #1f2937);
        box-shadow: 0 18px 50px rgba(0, 0, 0, .24); font: inherit;
      }
      .dshcc-modal-title { font-size: 15px; line-height: 22px; font-weight: 600; margin-bottom: 8px; }
      .dshcc-modal-text { font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary, #4b5563); margin-bottom: 16px; }
      .dshcc-modal-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }

      .dshcc-btn {
        box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
        height: 32px; padding: 0 12px; flex: 0 0 auto; white-space: nowrap; cursor: pointer;
        border: .5px solid var(--dsw-alias-border-l2, #d5d9e0); border-radius: var(--dsw-radius-md, 8px);
        background: transparent; color: var(--dsw-alias-label-primary, #1f2937);
        font: inherit; font-size: 12.5px; line-height: 18px;
        transition: background-color .15s ease, border-color .15s ease;
      }
      .dshcc-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .12)); }
      .dshcc-btn:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4f8cff)); outline-offset: 1px; }
      .dshcc-btn:disabled { opacity: .45; cursor: not-allowed; }
      .dshcc-btn--primary { background: var(--dsw-alias-state-business-primary, #4f8cff); border-color: transparent; color: #ffffff; }
      .dshcc-btn--primary:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4f8cff) 88%, #000000); }
      .dshcc-btn--danger { color: var(--dsw-alias-state-error-primary, #b42318); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #d14343) 35%, transparent); }
      .dshcc-btn--small { height: 26px; padding: 0 8px; font-size: 11.5px; }

      .dshcc-plus-menu { min-width: 220px; }
      .dshcc-quick-modal { width: min(520px, 100%); max-height: min(86vh, 780px); overflow-y: auto; }
      .dshcc-quick-body { display: flex; flex-direction: column; gap: 10px; margin-bottom: 14px; min-width: 0; }
      .dshcc-manager-mask { align-items: center; justify-content: center; }
      .dshcc-manager-panel {
        position: relative; box-sizing: border-box; width: min(920px, 100%); max-height: min(88vh, 900px);
        overflow-y: auto; padding: 16px 18px 22px; border: .5px solid var(--dsw-alias-border-l2, #d5d9e0);
        border-radius: var(--dsw-radius-xl, 14px); background: var(--dsw-alias-bg-base, #ffffff);
        color: var(--dsw-alias-label-primary, #1f2937); box-shadow: 0 18px 50px rgba(0, 0, 0, .24);
      }
      .dshcc-manager-panel .dshcc-settings-head { padding-right: 36px; }
      .dshcc-manager-close {
        position: absolute; top: 10px; right: 12px; z-index: 2; box-sizing: border-box;
        display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px;
        padding: 0; border: 0; border-radius: 8px; background: transparent;
        color: var(--dsw-alias-label-secondary, #4b5563); font: inherit; font-size: 20px; line-height: 1; cursor: pointer;
      }
      .dshcc-manager-close:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .12)); color: var(--dsw-alias-label-primary, #1f2937); }
      .dshcc-manager-close:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4f8cff)); outline-offset: 1px; }

      .dshcc-settings {
        display: flex; flex-direction: column; gap: 14px; width: 100%; max-width: 860px; min-width: 0;
        margin: 0 auto; padding: 8px 0 24px; box-sizing: border-box;
        color: var(--dsw-alias-label-primary, #1f2937); font-family: inherit;
      }
      .dshcc-settings-head { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 10px; }
      .dshcc-settings-title { margin: 0; font-size: 18px; line-height: 26px; font-weight: 600; }
      .dshcc-settings-desc { margin: 4px 0 0; font-size: 12.5px; line-height: 19px; color: var(--dsw-alias-label-secondary, #4b5563); }
      .dshcc-settings-tools { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
      .dshcc-settings-bar {
        display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;
        padding: 8px 10px; border: .5px solid var(--dsw-alias-border-l3, #e2e5ea); border-radius: 10px;
        background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base, #ffffff));
      }
      .dshcc-settings-bar-info { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, #6b7280); }
      .dshcc-settings-bar-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .dshcc-settings-card {
        display: flex; flex-direction: column; gap: 10px; min-width: 0; box-sizing: border-box; padding: 12px;
        border: .5px solid var(--dsw-alias-border-l3, #e2e5ea); border-radius: var(--dsw-radius-lg, 12px);
        background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2937) 3%, transparent);
      }
      .dshcc-settings-card-title { font-size: 13px; line-height: 19px; font-weight: 600; }
      .dshcc-settings-card-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
      .dshcc-settings-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .dshcc-settings-field-label { font-size: 12px; line-height: 17px; color: var(--dsw-alias-label-secondary, #4b5563); }
      .dshcc-settings-input, .dshcc-settings-textarea {
        width: 100%; min-width: 0; box-sizing: border-box; padding: 6px 8px;
        border: .5px solid var(--dsw-alias-border-l2, #d5d9e0); border-radius: 7px;
        background: var(--dsw-alias-bg-base, #ffffff); color: var(--dsw-alias-label-primary, #1f2937);
        font: inherit; font-size: 13px; line-height: 20px; outline: none;
      }
      .dshcc-settings-input:focus-visible, .dshcc-settings-textarea:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4f8cff)); outline-offset: 1px; }
      .dshcc-settings-textarea { min-height: 84px; resize: vertical; }
      .dshcc-settings-hint { font-size: 11.5px; line-height: 16px; color: var(--dsw-alias-label-tertiary, #6b7280); }
      .dshcc-settings-check, .dshcc-settings-radio { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; line-height: 18px; cursor: pointer; }
      .dshcc-settings-radio-row { display: flex; flex-wrap: wrap; gap: 8px 16px; }
      .dshcc-settings-items { display: flex; flex-direction: column; }
      .dshcc-settings-item {
        display: flex; align-items: center; flex-wrap: wrap; gap: 7px; min-width: 0; padding: 7px 6px; border-radius: 8px;
      }
      .dshcc-settings-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .08)); }
      .dshcc-settings-item + .dshcc-settings-item { border-top: .5px solid var(--dsw-alias-border-l3, #e2e5ea); border-radius: 0 0 8px 8px; }
      .dshcc-settings-item-check { display: inline-flex; flex: none; }
      .dshcc-settings-item-glyph { display: inline-flex; align-items: center; flex: none; color: var(--dsw-alias-label-secondary, #4b5563); }
      .dshcc-settings-item-main { flex: 1; min-width: 100px; }
      .dshcc-settings-item-title { font-size: 12.5px; line-height: 18px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dshcc-settings-item-meta { font-size: 11.5px; line-height: 16px; color: var(--dsw-alias-label-tertiary, #6b7280); }
      .dshcc-settings-row-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 4px; flex: none; }
      .dshcc-settings-add-actions { display: flex; flex-wrap: wrap; gap: 6px; }
      .dshcc-settings-empty { padding: 18px 8px; text-align: center; font-size: 12.5px; line-height: 20px; color: var(--dsw-alias-label-tertiary, #6b7280); }
      .dshcc-settings-editor { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
      .dshcc-settings-editor-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .dshcc-settings-editor-head strong { font-size: 13px; }
      .dshcc-settings-child {
        display: flex; flex-direction: column; gap: 9px; min-width: 0; padding: 10px;
        border: .5px solid var(--dsw-alias-border-l3, #e2e5ea); border-radius: 9px;
        background: var(--dsw-alias-bg-layer-1, transparent);
      }
      .dshcc-settings-child-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; }
      .dshcc-settings-child-head strong { font-size: 12px; }
      .dshcc-settings-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; }
      .dshcc-settings-action { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
      .dshcc-settings-notice {
        padding: 8px 10px; border: .5px solid var(--dsw-alias-border-l3, #e2e5ea); border-radius: 8px;
        background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4f8cff) 7%, transparent);
        font-size: 12.5px; line-height: 18px; overflow-wrap: anywhere;
      }
      .dshcc-settings-notice[data-tone="error"] {
        border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #d14343) 40%, transparent);
        background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #d14343) 8%, transparent);
        color: var(--dsw-alias-state-error-primary, #b42318);
      }
      .dshcc-settings-notice[data-tone="warning"] {
        border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #b7791f) 40%, transparent);
        background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #b7791f) 9%, transparent);
      }
      .dshcc-settings-errors {
        padding: 8px 10px; border-radius: 8px; font-size: 12px; line-height: 18px;
        color: var(--dsw-alias-state-error-primary, #b42318);
        background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #d14343) 7%, transparent);
        overflow-wrap: anywhere;
      }
      .dshcc-link-button { padding: 0; border: 0; background: transparent; color: var(--dsw-alias-state-business-primary, #4f8cff); font: inherit; text-decoration: underline; cursor: pointer; }
    `

    const testSink = typeof globalThis !== 'undefined' ? globalThis.__DSH_COMPOSER_DOCK_ROW_TEST__ : undefined
    if (testSink && typeof testSink === 'object') {
      Object.assign(testSink, {
        CONFIG_KEY, CONFIG_VERSION, CONFIG_LIMITS, ICON_PATHS,
        emptyConfig, defaultAction, newCustomItem, validateConfig, parseImportText,
        loadStateFromRaw, getConfigState, readLocalStorage, writeConfig, refreshConfigFromStorage,
        visibleTopItems, actionDisabledReason, safeHttpUrl, openDockSettings,
      })
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.effect(() => {
          if (typeof document === 'undefined') return () => {}
          const style = document.getElementById(STYLE_ID) ?? document.createElement('style')
          style.id = STYLE_ID
          style.textContent = CSS
          if (!style.isConnected) document.head.appendChild(style)
          return () => {
            style.remove()
          }
        }, 'composer-dock-row: styles')
        ctx.effect(() => installStorageListener(), 'composer-dock-row: config storage sync')
        ctx.slots.inject('conversation.input.dock', () =>
          ctx.slots.register(
            {
              name: 'conversation.input.dock',
              id: 'c-joe1.composer-dock-row',
              order: 5,
              inject: (sessionId) => ({ sessionId, openDockSettings: () => openDockSettings(ctx) }),
              children: {
                [ITEMS_SLOT]: { kind: 'list', scope: 'session' },
              },
            },
            RowEntry,
          ),
        )
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: 'composer-dock-row',
              order: 60,
              label: '输入框工具栏',
            },
            SettingsPage,
          ),
        )
      },
    }
  },
})
