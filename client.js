window.__ModuleLoader__.load({
  id: 'dsh-context-search',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } = React

    /** Locale namespace registered through the Client locale service. */
    const NS = 'dshContextSearch'
    const zh = {
      'find.label': '在对话中查找',
      'find.placeholder': '在对话中查找',
      'find.previous': '上一个匹配',
      'find.next': '下一个匹配',
      'find.matchCase': '区分大小写',
      'find.close': '关闭查找',
      'find.noResults': '无结果',
    }
    const en = {
      'find.label': 'Find in conversation',
      'find.placeholder': 'Find in conversation',
      'find.previous': 'Previous match',
      'find.next': 'Next match',
      'find.matchCase': 'Match case',
      'find.close': 'Close find',
      'find.noResults': 'No results',
    }
    const fallbackT = key => en[key] !== undefined ? en[key] : key

    const ALL_HIGHLIGHT = 'dsh-cfind-all'
    const CURRENT_HIGHLIGHT = 'dsh-cfind-current'
    const MAX_MATCHES = 4000
    const INLINE_TAGS = new Set([
      'A', 'ABBR', 'B', 'BDI', 'BDO', 'BR', 'CITE', 'CODE', 'DATA', 'DEL', 'DFN',
      'EM', 'I', 'INS', 'KBD', 'LABEL', 'MARK', 'Q', 'RP', 'RT', 'RUBY', 'S',
      'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR', 'WBR',
    ])
    const SKIP_TAGS = new Set([
      'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'INPUT', 'SELECT',
      'OPTION', 'SVG', 'CANVAS', 'VIDEO', 'AUDIO', 'IFRAME', 'OBJECT',
    ])
    const SPACE_RE = /[ \t\r\n\f\v\u00a0\u2028\u2029]/

    // ---------------------------------------------------------------------
    // Find-bar store: one bar for the whole page.
    // ---------------------------------------------------------------------

    let barState = { open: false, prefill: '', seq: 0, focusSeq: 0 }
    const barListeners = new Set()

    function emitBar(next) {
      barState = next
      for (const listener of barListeners) listener()
    }

    function subscribeBar(listener) {
      barListeners.add(listener)
      return () => { barListeners.delete(listener) }
    }

    function getBar() {
      return barState
    }

    function openBar(prefill) {
      controller.captureFocus()
      const initial = prefill !== '' ? prefill : controller.lastQuery()
      emitBar({ open: true, prefill: initial, seq: barState.seq + 1, focusSeq: barState.focusSeq })
    }

    function closeBar() {
      const root = controller.root()
      const focusInside = root !== null && root.contains(document.activeElement)
      emitBar({ open: false, prefill: '', seq: barState.seq + 1, focusSeq: barState.focusSeq })
      controller.stop()
      if (focusInside) controller.restoreFocus()
    }

    // ---------------------------------------------------------------------
    // Search controller: owns the scrollport, match ranges, and highlights.
    // ---------------------------------------------------------------------

    function highlightRegistry() {
      return typeof CSS !== 'undefined' && CSS !== null ? CSS.highlights : undefined
    }

    function highlightConstructor() {
      return typeof Highlight === 'function' ? Highlight : undefined
    }

    function createController() {
      let enabled = false
      let scrollerEl = null
      let observedRoot = null
      let observer = null
      let refreshTimer = 0
      let revealTimer = 0
      let checkTimer = 0
      let rootEl = null
      let lastFocus = null
      let queryText = ''
      let caseFlag = false
      let lastQueryText = ''
      let findRanges = []
      let active = -1
      let truncated = false
      let revealTries = 0
      let status = { count: 0, active: -1, truncated: false, ready: false }
      const statusListeners = new Set()

      function publish() {
        const next = { count: findRanges.length, active, truncated, ready: scrollerEl !== null }
        if (next.count === status.count && next.active === status.active
          && next.truncated === status.truncated && next.ready === status.ready) return
        status = next
        for (const listener of statusListeners) listener()
      }

      function subscribeStatus(listener) {
        statusListeners.add(listener)
        return () => { statusListeners.delete(listener) }
      }

      function getStatus() {
        return status
      }

      function locateScroller() {
        if (typeof document === 'undefined') return null
        const candidates = document.querySelectorAll('[data-conversation-scroll]')
        let fallback = null
        for (const element of candidates) {
          const rect = element.getBoundingClientRect()
          if (rect.width > 0 && rect.height > 0) return element
          if (fallback === null) fallback = element
        }
        return fallback
      }

      function ensureObserver() {
        if (observer !== null || typeof MutationObserver === 'undefined') return
        observer = new MutationObserver(() => {
          if (!enabled) return
          if (refreshTimer !== 0) clearTimeout(refreshTimer)
          refreshTimer = setTimeout(() => {
            refreshTimer = 0
            if (!enabled || queryText === '') return
            if (!scrollerEl || !scrollerEl.isConnected) {
              checkScope()
              return
            }
            search(queryText, caseFlag, { preserve: true, land: false })
          }, 320)
        })
      }

      function observe(root) {
        if (observedRoot === root && observer !== null) return
        if (observer === null) ensureObserver()
        if (observer !== null) observer.disconnect()
        observedRoot = root
        if (observer !== null && root !== null) {
          observer.observe(root, { childList: true, subtree: true, characterData: true })
        }
      }

      function checkScope() {
        if (!enabled) return
        const root = locateScroller()
        if (root !== scrollerEl) {
          scrollerEl = root
          observe(root)
          if (queryText !== '') search(queryText, caseFlag, { preserve: true, land: false })
          else publish()
        }
      }

      function isSkipped(node) {
        let element = node.parentElement
        while (element !== null && element !== scrollerEl) {
          if (SKIP_TAGS.has(element.tagName)) return true
          if (element.hasAttribute('data-composer-seat')) return true
          if (element.getAttribute('aria-hidden') === 'true') return true
          const hidden = element.getAttribute('hidden')
          if (hidden !== null && hidden !== 'until-found') return true
          element = element.parentElement
        }
        return false
      }

      function blockOf(node) {
        let element = node.parentElement
        while (element !== null) {
          if (!INLINE_TAGS.has(element.tagName)) return element
          element = element.parentElement
        }
        return null
      }

      function collectSegments(scope) {
        const segments = []
        if (typeof document === 'undefined') return segments
        const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
          acceptNode(node) {
            if (node.data === '') return NodeFilter.FILTER_REJECT
            return isSkipped(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
          },
        })
        let node = walker.nextNode()
        while (node !== null) {
          segments.push({ node, data: node.data, block: blockOf(node) })
          node = walker.nextNode()
        }
        return segments
      }

      function buildIndex(segments) {
        const chars = []
        const segOf = []
        const offsetOf = []
        let previousBlock = null
        let lastWasSpace = true
        const append = (character, segmentIndex, offset) => {
          chars.push(character)
          segOf.push(segmentIndex)
          offsetOf.push(offset)
        }
        for (let s = 0; s < segments.length; s += 1) {
          const segment = segments[s]
          if (previousBlock !== null && segment.block !== previousBlock) {
            append('\n', -1, 0)
            lastWasSpace = true
          }
          const data = segment.data
          let i = 0
          while (i < data.length) {
            if (SPACE_RE.test(data.charAt(i))) {
              const runStart = i
              while (i < data.length && SPACE_RE.test(data.charAt(i))) i += 1
              if (!lastWasSpace) {
                append(' ', s, runStart)
                lastWasSpace = true
              }
            } else {
              append(data.charAt(i), s, i)
              lastWasSpace = false
              i += 1
            }
          }
          previousBlock = segment.block
        }
        return { joined: chars.join(''), segOf, offsetOf }
      }

      function rangeFor(start, end, segments, index) {
        const firstSegment = index.segOf[start]
        const lastSegment = index.segOf[end - 1]
        if (firstSegment < 0 || lastSegment < 0) return null
        const startNode = segments[firstSegment].node
        const endNode = segments[lastSegment].node
        const range = document.createRange()
        try {
          range.setStart(startNode, index.offsetOf[start])
          range.setEnd(endNode, Math.min(endNode.data.length, index.offsetOf[end - 1] + 1))
        } catch (error) {
          return null
        }
        return range
      }

      function rangeIsRendered(range) {
        if (hiddenUntilFound(range).length > 0) return true
        const node = range.startContainer
        const element = node.nodeType === 1 ? node : node.parentElement
        if (element === null || typeof element.checkVisibility !== 'function') return true
        try {
          return element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        } catch (error) {
          return true
        }
      }

      function escapeRegExp(text) {
        return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      }

      function atNode(range) {
        const node = range.startContainer
        return node.nodeType === 1 ? node : node.parentElement
      }

      function hiddenUntilFound(range) {
        const roots = []
        let element = atNode(range)
        while (element !== null && element !== document.body) {
          if (element.getAttribute('hidden') === 'until-found') roots.push(element)
          element = element.parentElement
        }
        return roots
      }

      function visibleRectOf(range) {
        const rects = range.getClientRects()
        for (const rect of rects) {
          if (rect.width > 0 || rect.height > 0) return rect
        }
        return null
      }

      function isScrollBox(element) {
        if (element === null || element === document.body || element === document.documentElement) return false
        if (element.scrollHeight <= element.clientHeight + 1) return false
        const overflowY = getComputedStyle(element).overflowY
        return overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay'
      }

      function scrollableAncestors(node) {
        const elements = []
        let element = node
        while (element !== null && element !== document.body) {
          if (isScrollBox(element)) elements.push(element)
          element = element.parentElement
        }
        return elements
      }

      function setScrollTop(element, top) {
        const max = Math.max(0, element.scrollHeight - element.clientHeight)
        const next = Math.max(0, Math.min(max, top))
        if (Math.abs(next - element.scrollTop) < 0.5) return false
        try {
          element.scrollTo({ top: next, behavior: 'instant' })
        } catch (error) {
          element.scrollTop = next
        }
        return true
      }

      function scrollBoxToRect(box, rect, options) {
        const boxRect = box.getBoundingClientRect()
        if (boxRect.height <= 0) return false
        const bottomEdge = options.bottomEdge === undefined
          ? boxRect.bottom
          : Math.min(boxRect.bottom, options.bottomEdge)
        const viewHeight = bottomEdge - boxRect.top
        if (viewHeight <= 0) return false
        const margin = options.margin === undefined ? 16 : options.margin
        let target = null
        if (options.center === true) {
          target = box.scrollTop + (rect.top - boxRect.top) - (viewHeight / 2 - rect.height / 2)
        } else if (rect.top < boxRect.top + margin) {
          target = box.scrollTop + (rect.top - boxRect.top) - margin
        } else if (rect.bottom > bottomEdge - margin) {
          target = box.scrollTop + (rect.bottom - bottomEdge) + margin
        }
        if (target === null) return false
        return setScrollTop(box, target)
      }

      function composerTopFor(box) {
        const seat = box.querySelector('[data-composer-seat]')
        if (seat === null) return undefined
        if (getComputedStyle(seat).position !== 'sticky') return undefined
        const seatRect = seat.getBoundingClientRect()
        if (seatRect.height <= 0) return undefined
        return seatRect.top
      }

      /**
       * Put one match at the middle of its reachable conversation scrollport.
       * Nested capped group scrollers are moved first; the outer transcript
       * scroller then centers the match below the sticky composer.
       */
      function revealAndScroll(range) {
        let rect = visibleRectOf(range)
        if (rect === null) return
        const start = atNode(range)
        if (start === null) return
        const all = scrollableAncestors(start)
        const scrollers = scrollerEl === null
          ? all
          : all.filter(element => scrollerEl.contains(element))
        if (scrollers.length === 0) return
        for (let i = 0; i < scrollers.length - 1; i += 1) {
          if (scrollBoxToRect(scrollers[i], rect, { margin: 16, center: false })) {
            rect = visibleRectOf(range) || rect
          }
        }
        const main = scrollers[scrollers.length - 1]
        const bottomEdge = main === scrollerEl ? composerTopFor(main) : undefined
        scrollBoxToRect(main, rect, { margin: 24, center: true, bottomEdge })
      }

      function scrollToActive() {
        if (!scrollerEl || active < 0) return
        const range = findRanges[active]
        if (!range) return
        const hidden = hiddenUntilFound(range)
        if (hidden.length > 0) {
          if (revealTries >= 3) {
            revealTries = 0
            return
          }
          revealTries += 1
          for (let i = hidden.length - 1; i >= 0; i -= 1) {
            try {
              hidden[i].dispatchEvent(new Event('beforematch'))
            } catch (error) {
              // A row that refuses the synthetic reveal simply stays collapsed.
            }
          }
          if (revealTimer !== 0) clearTimeout(revealTimer)
          revealTimer = setTimeout(() => {
            revealTimer = 0
            if (!enabled) return
            search(queryText, caseFlag, { preserve: true, land: false })
            const fresh = findRanges[active]
            if (!fresh) return
            if (fresh.getClientRects().length === 0 && revealTries < 3) {
              scrollToActive()
              return
            }
            revealTries = 0
            revealAndScroll(fresh)
          }, 150)
          return
        }
        revealTries = 0
        revealAndScroll(range)
      }

      function clearHighlights() {
        const registry = highlightRegistry()
        if (!registry) return
        try {
          registry.delete(ALL_HIGHLIGHT)
          registry.delete(CURRENT_HIGHLIGHT)
        } catch (error) {
          // Older registries may not expose delete for missing keys.
        }
      }

      function applyHighlights() {
        const registry = highlightRegistry()
        const HighlightCtor = highlightConstructor()
        if (!registry || !HighlightCtor) return
        try {
          if (findRanges.length > 0) registry.set(ALL_HIGHLIGHT, new HighlightCtor(...findRanges))
          else registry.delete(ALL_HIGHLIGHT)
          if (active >= 0 && findRanges[active] !== undefined) {
            registry.set(CURRENT_HIGHLIGHT, new HighlightCtor(findRanges[active]))
          } else {
            registry.delete(CURRENT_HIGHLIGHT)
          }
        } catch (error) {
          // Highlight painting is best effort; navigation still works.
        }
      }

      function search(query, matchCase, options) {
        const settings = options || {}
        const keepActive = settings.preserve === true
        const land = settings.land !== false
        queryText = query
        caseFlag = matchCase
        if (query !== '') lastQueryText = query
        const previousActive = active
        findRanges = []
        truncated = false
        active = -1
        scrollerEl = locateScroller()
        ensureObserver()
        if (queryText.trim() === '' || scrollerEl === null) {
          clearHighlights()
          publish()
          return
        }
        observe(scrollerEl)
        const scope = scrollerEl.querySelector('[data-chat-flow]') || scrollerEl
        const segments = collectSegments(scope)
        if (segments.length > 0) {
          const index = buildIndex(segments)
          const matcher = new RegExp(escapeRegExp(queryText), caseFlag ? 'g' : 'gi')
          let match = matcher.exec(index.joined)
          while (match !== null) {
            const start = match.index
            const end = start + match[0].length
            if (match[0].length > 0) {
              const range = rangeFor(start, end, segments, index)
              if (range !== null && rangeIsRendered(range)) findRanges.push(range)
              if (findRanges.length >= MAX_MATCHES) {
                truncated = true
                break
              }
            }
            match = matcher.exec(index.joined)
          }
          if (findRanges.length > 0) {
            active = keepActive && previousActive >= 0
              ? Math.min(previousActive, findRanges.length - 1)
              : 0
          }
        }
        applyHighlights()
        publish()
        if (land) {
          revealTries = 0
          scrollToActive()
        }
      }

      function navigate(delta) {
        if (findRanges.length === 0) return
        revealTries = 0
        active = (active + delta + findRanges.length) % findRanges.length
        applyHighlights()
        publish()
        scrollToActive()
      }

      function captureFocus() {
        const element = document.activeElement
        if (!element || element === document.body) {
          lastFocus = null
          return
        }
        if (rootEl !== null && rootEl.contains(element)) return
        lastFocus = element
      }

      function restoreFocus() {
        const element = lastFocus
        lastFocus = null
        if (element && element.isConnected && typeof element.focus === 'function') {
          try {
            element.focus({ preventScroll: true })
          } catch (error) {
            // The previous owner may refuse focus after a layout change.
          }
        }
      }

      function measure() {
        const root = locateScroller()
        const viewport = document.documentElement.clientWidth || window.innerWidth
        if (root === null) return { top: 72, right: 24 }
        const rect = root.getBoundingClientRect()
        const right = Math.max(12, Math.min(viewport - rect.right + 24, viewport - 372))
        const top = Math.max(10, Math.min(rect.top + 12, window.innerHeight - 52))
        return { top, right }
      }

      function start() {
        enabled = true
        ensureObserver()
        const root = locateScroller()
        scrollerEl = root
        observe(root)
        if (checkTimer === 0) checkTimer = setInterval(checkScope, 900)
      }

      function stop() {
        enabled = false
        if (refreshTimer !== 0) clearTimeout(refreshTimer)
        if (revealTimer !== 0) clearTimeout(revealTimer)
        refreshTimer = 0
        revealTimer = 0
        if (checkTimer !== 0) clearInterval(checkTimer)
        checkTimer = 0
        if (observer !== null) observer.disconnect()
        observer = null
        observedRoot = null
        scrollerEl = null
        queryText = ''
        findRanges = []
        active = -1
        truncated = false
        revealTries = 0
        clearHighlights()
        publish()
      }

      return {
        subscribeStatus,
        getStatus,
        search,
        navigate,
        start,
        stop,
        measure,
        captureFocus,
        restoreFocus,
        setRoot(element) { rootEl = element },
        root() { return rootEl },
        lastQuery() { return lastQueryText },
        scroller() { return locateScroller() },
      }
    }

    const controller = createController()

    // ---------------------------------------------------------------------
    // Selection prefill and the global shortcut.
    // ---------------------------------------------------------------------

    function selectionInside(root) {
      try {
        const selection = window.getSelection()
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return ''
        const text = selection.toString()
        if (text.trim() === '' || text.length > 200) return ''
        const anchor = selection.anchorNode
        const container = anchor === null ? null : (anchor.nodeType === 1 ? anchor : anchor.parentElement)
        if (container === null || !root.contains(container)) return ''
        return text.trim().replace(/\s+/g, ' ')
      } catch (error) {
        return ''
      }
    }

    function tryOpen() {
      if (typeof document === 'undefined') return false
      if (document.querySelector('[aria-modal="true"]') !== null) return false
      const root = controller.scroller()
      if (root === null) return false
      openBar(selectionInside(root))
      return true
    }

    // ---------------------------------------------------------------------
    // Overlay component.
    // ---------------------------------------------------------------------

    const STYLE = `
      .dsh-cfind-root {
        position: fixed;
        z-index: 40;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 2px;
        width: 360px;
        width: min(360px, calc(100vw - 24px));
        max-width: calc(100vw - 24px);
        padding: 3px 4px 3px 10px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 10px;
        background: var(--dsw-alias-bg-overlay);
        color: var(--dsw-alias-label-primary);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16), 0 1px 2px rgba(0, 0, 0, 0.08);
        font: 13px/1.4 system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        pointer-events: auto;
      }
      .dsh-cfind-search {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        flex: 1 1 auto;
      }
      .dsh-cfind-icon {
        width: 16px;
        height: 16px;
        flex: none;
        display: block;
        color: var(--dsw-alias-label-secondary);
      }
      .dsh-cfind-input {
        width: 100%;
        min-width: 0;
        border: 0;
        outline: 0;
        padding: 5px 0;
        background: transparent;
        color: inherit;
        font: inherit;
      }
      .dsh-cfind-input::placeholder {
        color: var(--dsw-alias-label-secondary);
      }
      .dsh-cfind-count {
        flex: none;
        min-width: 46px;
        padding: 0 4px;
        text-align: right;
        font-size: 12px;
        color: var(--dsw-alias-label-secondary);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .dsh-cfind-sep {
        flex: none;
        width: 1px;
        height: 18px;
        margin: 0 3px;
        background: var(--dsw-alias-border-l1);
      }
      .dsh-cfind-btn {
        flex: none;
        width: 28px;
        height: 28px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        border: 0;
        border-radius: 7px;
        background: transparent;
        color: var(--dsw-alias-label-secondary);
        cursor: pointer;
      }
      .dsh-cfind-btn:hover {
        background: var(--dsw-alias-bg-layer-2);
        color: var(--dsw-alias-label-primary);
      }
      .dsh-cfind-btn:focus-visible {
        outline: 2px solid rgba(59, 130, 246, 0.55);
        outline: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent);
        outline-offset: 1px;
      }
      .dsh-cfind-btn:disabled {
        opacity: 0.4;
        background: transparent;
        cursor: default;
      }
      .dsh-cfind-btn[aria-pressed="true"] {
        background: rgba(59, 130, 246, 0.16);
        background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent);
        color: var(--dsw-alias-label-primary);
      }
      .dsh-cfind-case {
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.2px;
      }
      .dsh-cfind-glyph {
        width: 16px;
        height: 16px;
        display: block;
      }
      ::highlight(dsh-cfind-all) {
        background-color: rgba(244, 183, 64, 0.38);
        background-color: color-mix(in srgb, #f4b740 38%, transparent);
        color: inherit;
      }
      ::highlight(dsh-cfind-current) {
        background-color: #f4a11b;
        color: #241500;
      }
      @media (forced-colors: active) {
        ::highlight(dsh-cfind-all) {
          background-color: Highlight;
          color: HighlightText;
        }
        ::highlight(dsh-cfind-current) {
          background-color: Mark;
          color: MarkText;
        }
      }
    `

    function glyph(d) {
      return h('svg', { className: 'dsh-cfind-glyph', viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d, stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function FindBar(props) {
      const t = typeof props.t === 'function' ? props.t : fallbackT
      const bar = useSyncExternalStore(subscribeBar, getBar, getBar)
      const status = useSyncExternalStore(controller.subscribeStatus, controller.getStatus, controller.getStatus)
      const [query, setQuery] = useState('')
      const [matchCase, setMatchCase] = useState(false)
      const [position, setPosition] = useState({ top: 72, right: 24 })
      const inputRef = useRef(null)
      const rootCallback = useRef(element => controller.setRoot(element))

      useEffect(() => () => {
        if (barState.open) {
          emitBar({ open: false, prefill: '', seq: barState.seq + 1, focusSeq: barState.focusSeq })
        }
      }, [])

      useEffect(() => {
        if (!bar.open) return undefined
        controller.start()
        setQuery(bar.prefill)
        return () => controller.stop()
      }, [bar.open, bar.seq])

      useEffect(() => {
        if (!bar.open) return
        const element = inputRef.current
        if (element !== null) {
          element.focus({ preventScroll: true })
          element.select()
        }
      }, [bar.open, bar.seq, bar.focusSeq])

      useEffect(() => {
        if (!bar.open) return undefined
        const timer = setTimeout(() => {
          controller.search(query, matchCase, { land: true })
        }, 120)
        return () => clearTimeout(timer)
      }, [bar.open, bar.seq, query, matchCase])

      useLayoutEffect(() => {
        if (!bar.open) return undefined
        let frame = 0
        const place = () => {
          frame = 0
          const next = controller.measure()
          setPosition(previous => (previous.top === next.top && previous.right === next.right ? previous : next))
        }
        const schedule = () => {
          if (frame === 0) frame = requestAnimationFrame(place)
        }
        place()
        window.addEventListener('resize', schedule)
        const scroller = controller.scroller()
        let observer = null
        if (scroller !== null && typeof ResizeObserver !== 'undefined') {
          observer = new ResizeObserver(schedule)
          observer.observe(scroller)
        }
        return () => {
          window.removeEventListener('resize', schedule)
          if (observer !== null) observer.disconnect()
          if (frame !== 0) cancelAnimationFrame(frame)
        }
      }, [bar.open])

      useEffect(() => {
        if (!bar.open) return undefined
        const onKeyDown = event => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            closeBar()
          } else if (event.key === 'F3') {
            event.preventDefault()
            event.stopPropagation()
            controller.navigate(event.shiftKey ? -1 : 1)
          }
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => document.removeEventListener('keydown', onKeyDown, true)
      }, [bar.open])

      if (!bar.open) return null

      const count = status.count
      const current = status.active >= 0 ? status.active + 1 : 0
      const countLabel = query === ''
        ? ''
        : count === 0
          ? t('find.noResults')
          : status.truncated
            ? `${current} / ${count}+`
            : `${current} / ${count}`
      const disabled = count === 0

      const onInputKeyDown = event => {
        if (event.isComposing || (event.nativeEvent !== undefined && event.nativeEvent.isComposing)) return
        if (event.key === 'Enter') {
          event.preventDefault()
          controller.navigate(event.shiftKey ? -1 : 1)
        }
      }

      return h('div', {
        ref: rootCallback.current,
        className: 'dsh-cfind-root',
        style: { top: position.top, right: position.right },
        role: 'search',
        'aria-label': t('find.label'),
        'aria-keyshortcuts': 'Control+F Meta+F',
      },
      h('style', { key: 'dsh-context-search-style' }, STYLE),
      h('div', { className: 'dsh-cfind-search' },
        h('svg', { className: 'dsh-cfind-icon', viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
          h('circle', { cx: 7, cy: 7, r: 4.5, stroke: 'currentColor', strokeWidth: 1.5 }),
          h('path', { d: 'M10.4 10.4 L14 14', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' })),
        h('input', {
          ref: inputRef,
          className: 'dsh-cfind-input',
          type: 'text',
          value: query,
          placeholder: t('find.placeholder'),
          'aria-label': t('find.placeholder'),
          spellCheck: false,
          autoComplete: 'off',
          onChange: event => setQuery(event.target.value),
          onKeyDown: onInputKeyDown,
        })),
      h('span', { className: 'dsh-cfind-count', role: 'status', 'aria-live': 'polite' }, countLabel),
      h('button', {
        type: 'button',
        className: 'dsh-cfind-btn dsh-cfind-case',
        'aria-pressed': matchCase ? 'true' : 'false',
        'aria-label': t('find.matchCase'),
        title: t('find.matchCase'),
        onMouseDown: event => event.preventDefault(),
        onClick: () => setMatchCase(value => !value),
      }, h('span', { 'aria-hidden': true }, 'Aa')),
      h('div', { className: 'dsh-cfind-sep', 'aria-hidden': true }),
      h('button', {
        type: 'button',
        className: 'dsh-cfind-btn',
        'aria-label': t('find.previous'),
        title: t('find.previous'),
        disabled,
        onMouseDown: event => event.preventDefault(),
        onClick: () => controller.navigate(-1),
      }, glyph('M4 10 L8 6 L12 10')),
      h('button', {
        type: 'button',
        className: 'dsh-cfind-btn',
        'aria-label': t('find.next'),
        title: t('find.next'),
        disabled,
        onMouseDown: event => event.preventDefault(),
        onClick: () => controller.navigate(1),
      }, glyph('M4 6 L8 10 L12 6')),
      h('button', {
        type: 'button',
        className: 'dsh-cfind-btn',
        'aria-label': t('find.close'),
        title: t('find.close'),
        onClick: closeBar,
      }, h('svg', { className: 'dsh-cfind-glyph', viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M4.5 4.5 L11.5 11.5 M11.5 4.5 L4.5 11.5', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }))))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(NS, { zh, en }),
          'dsh-context-search: dictionaries',
        )
        ctx.effect(() => {
          const onKeyDown = event => {
            if (event.defaultPrevented || event.isComposing) return
            const modifier = event.ctrlKey || event.metaKey
            const key = event.key
            if (modifier && !event.altKey && !event.shiftKey && (key === 'f' || key === 'F')) {
              if (barState.open) {
                event.preventDefault()
                event.stopPropagation()
                emitBar({ ...barState, focusSeq: barState.focusSeq + 1 })
              } else if (tryOpen()) {
                event.preventDefault()
                event.stopPropagation()
              }
            }
          }
          document.addEventListener('keydown', onKeyDown, true)
          return () => document.removeEventListener('keydown', onKeyDown, true)
        }, 'dsh-context-search: shortcut')
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'dsh-context-search',
          order: 100,
          locale: NS,
        }, FindBar))
      },
    }
  },
})
