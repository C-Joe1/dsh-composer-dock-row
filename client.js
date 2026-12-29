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

    function RowEntry(props) {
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
      }, [allow, host, inline])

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

      const children = allow && typeof renderSlot === 'function' ? renderSlot(ITEMS_SLOT, {}) : null
      const viewport = h(
        'div',
        {
          className: 'dshcc-viewport',
          ref: viewportRef,
          id: viewportId,
        },
        children,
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
    `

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
        ctx.slots.inject('conversation.input.dock', () =>
          ctx.slots.register(
            {
              name: 'conversation.input.dock',
              id: 'c-joe1.composer-dock-row',
              order: 5,
              inject: (sessionId) => ({ sessionId }),
              children: {
                [ITEMS_SLOT]: { kind: 'list', scope: 'session' },
              },
            },
            RowEntry,
          ),
        )
      },
    }
  },
})
