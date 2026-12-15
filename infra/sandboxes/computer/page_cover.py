"""Private details covered on the bot's screen for the moment of a screenshot, over CDP (stdlib only).

A screenshot goes to the model's provider, so the run's real details must not be in it. When that
cannot be made sure of, a step says why and the caller takes no screenshot.
"""

from __future__ import annotations

import re
import subprocess
import time
from typing import Any

from page_secrets import all_frames, connect, eval_json, page_value, world_in

# Private details are covered for the moment of a screenshot, in the same isolated world: the page
# cannot read the patterns, which hold the real values. Nothing is wrapped or moved, so the page
# keeps its layout and its own scripts keep their elements.
COVER_HELPERS = r"""
(() => {
  if (window.__rakazoCover) return true;
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);
  let covered = null;
  let timer = 0;
  const compile = (patterns) => patterns.map((p) => new RegExp(p.source, p.cased ? "gu" : "giu"));
  const hits = (text, tests) => tests.some((test) => { test.lastIndex = 0; return test.test(text); });
  function* roots(root) {
    yield root;
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) yield* roots(el.shadowRoot);
  }
  const blockOf = (el) => {
    while (el.parentElement && getComputedStyle(el).display.startsWith("inline")) el = el.parentElement;
    return el;
  };
  // Everything a control shows: its value, its hint, its chosen option, and a date in either order.
  function shown(el) {
    if (el.tagName === "SELECT") return [...el.selectedOptions].map((option) => option.text);
    if (el.type === "password" || el.type === "hidden") return [];
    const texts = [el.value, el.placeholder || ""];
    const date = /^(\d{4})-(\d{2})-(\d{2})/.exec(el.value);
    if (date && /^date/.test(el.type))
      texts.push(`${date[3]}/${date[2]}/${date[1]}`, `${date[2]}/${date[3]}/${date[1]}`);
    return texts;
  }
  // Text a highlight does not repaint: drawn as a graphic, outlined, or showing its background through.
  function drawn(el) {
    if (el instanceof SVGElement) return true;
    const style = getComputedStyle(el);
    if (parseFloat(style.webkitTextStrokeWidth) > 0) return true;
    for (let at = el; at; at = at.parentElement)
      if (getComputedStyle(at).backgroundClip.includes("text")) return true;
    return false;
  }
  // The controls that show a detail, and the stretches of page text that do.
  function find(tests) {
    const controls = new Set();
    const texts = new Map();
    const add = (node, start, end) => {
      const el = node.parentElement;
      if (el && drawn(el)) return void controls.add(el);
      const spans = texts.get(node) || new Set();
      spans.add(`${Math.max(0, start)}-${Math.min(node.data.length, end)}`);
      texts.set(node, spans);
    };
    for (const root of roots(document)) {
      for (const el of root.querySelectorAll("input, textarea, select"))
        if (shown(el).some((text) => text && hits(text, tests))) controls.add(el);
      // Text split between elements, such as a number drawn in groups, is read as one block.
      let block = null, nodes = [], text = "";
      const flush = () => {
        for (const test of tests) {
          test.lastIndex = 0;
          for (const match of text.matchAll(test)) {
            const end = match.index + match[0].length;
            for (const part of nodes)
              if (part.start < end && match.index < part.end)
                add(part.node, match.index - part.start, end - part.start);
          }
        }
        nodes = []; text = "";
      };
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const el = node.parentElement || root.host;
        if (!el || SKIP.has(el.tagName) || !node.data.trim()) continue;
        for (const test of tests) {
          test.lastIndex = 0;
          for (const match of node.data.matchAll(test)) add(node, match.index, match.index + match[0].length);
        }
        const at = blockOf(el);
        if (at !== block) { flush(); block = at; }
        nodes.push({ node, start: text.length, end: text.length + node.data.length });
        text += node.data;
      }
      flush();
    }
    return { controls, texts };
  }
  // Details found that are not covered, as the page is now.
  function uncovered(tests) {
    const { controls, texts } = find(tests);
    return {
      controls: [...controls].filter((el) => !covered?.controls.has(el)),
      texts: [...texts].filter(([node, spans]) => {
        const held = covered?.texts.get(node);
        return !held || held.data !== node.data || [...spans].some((span) => !held.spans.has(span));
      }),
    };
  }
  // Painted over in place: nothing may change size, since the bot clicks where the screenshot shows.
  const HIGHLIGHT = "rakazo-cover";
  const PAINT = "color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important;";
  function paint(texts) {
    for (const [node, spans] of texts) covered.texts.set(node, { data: node.data, spans });
    const ranges = [];
    for (const [node, { spans }] of covered.texts)
      for (const span of spans) {
        const [start, end] = span.split("-").map(Number);
        if (end > node.data.length) continue;
        const range = new StaticRange({ startContainer: node, startOffset: start, endContainer: node, endOffset: end });
        ranges.push(range);
      }
    const highlight = new Highlight(...ranges);
    highlight.priority = 2147483647;
    CSS.highlights.set(HIGHLIGHT, highlight);
    for (const [node] of covered.texts) {
      const root = node.getRootNode();
      if (covered.sheets.has(root) || !root.adoptedStyleSheets) continue;
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`::highlight(${HIGHLIGHT}) { ${PAINT} background-color: #777 !important; }
        ::selection { ${PAINT} }`);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      covered.sheets.set(root, sheet);
    }
  }
  function hide(el) {
    covered.controls.add(el);
    const field = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
    const styles = !field ? { visibility: "hidden" }
      : el.tagName === "SELECT" || (el.tagName === "INPUT" && /^(button|submit|reset|date|datetime-local)$/.test(el.type))
        ? { color: "transparent", "-webkit-text-fill-color": "transparent", "text-shadow": "none" }
        // Dots stay inside a text field's own box.
        : { "-webkit-text-security": "disc" };
    for (const [name, value] of Object.entries({ ...styles, transition: "none" })) {
      covered.styles.push({ el, name, value: el.style.getPropertyValue(name), priority: el.style.getPropertyPriority(name) });
      el.style.setProperty(name, value, "important");
    }
  }
  function restore() {
    clearTimeout(timer);
    CSS.highlights.delete(HIGHLIGHT);
    for (const [root, sheet] of covered?.sheets || [])
      root.adoptedStyleSheets = [...root.adoptedStyleSheets].filter((each) => each !== sheet);
    for (const { el, name, value, priority } of (covered?.styles || []).reverse()) {
      if (value) el.style.setProperty(name, value, priority);
      else el.style.removeProperty(name);
      if (!el.getAttribute("style")) el.removeAttribute("style");
    }
    covered = null;
  }
  const painted = () => Promise.race([
    new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    new Promise((done) => setTimeout(done, 250)),
  ]);
  window.__rakazoCover = {
    async cover(patterns) {
      restore();
      covered = { controls: new Set(), texts: new Map(), sheets: new Map(), styles: [] };
      const tests = compile(patterns);
      // Covering can make a page draw its text again, so it is read until nothing new turns up.
      for (let round = 0; round < 3; round++) {
        const { controls, texts } = uncovered(tests);
        if (!controls.length && !texts.length) break;
        controls.forEach(hide);
        if (texts.length) paint(texts);
        await painted();
      }
      await painted();
      // If the second half never comes, the person still gets their page back.
      timer = setTimeout(restore, 15000);
      return true;
    },
    // Whether anything private was in view after all, then the page as it was.
    uncover(patterns, top) {
      const changed = covered === null;
      const left = uncovered(compile(patterns));
      const missed = left.controls.length > 0 || left.texts.length > 0;
      restore();
      return missed || (top && changed);
    },
    unreadable: () => document.contentType === "application/pdf"
      || !!document.querySelector('embed[type="application/pdf"], object[type="application/pdf"]'),
    visible: () => document.visibilityState === "visible",
    address(patterns) {
      let url = location.href;
      try { url += " " + decodeURIComponent(location.href.replace(/\+/g, " ")); } catch {}
      return hits(url, compile(patterns));
    },
    titled: (patterns, titles) => titles.some((title) => hits(title, compile(patterns))),
  };
  return true;
})()
"""

COVER_SECONDS = 8.0


class CoverFailed(RuntimeError):
    """Why a screenshot may show a private detail, as a fixed word that holds none itself."""


def foreign_window(display: str) -> bool:
    """Whether the screen shows a window other than a browser's own: its text cannot be searched."""
    def ask(*args: str) -> str:
        return subprocess.run(["xprop", "-display", display, *args], capture_output=True, text=True,
                              timeout=3, check=True).stdout

    def xwininfo(*args: str) -> str:
        return subprocess.run(["xwininfo", "-display", display, *args], capture_output=True, text=True,
                              timeout=3, check=True).stdout

    # An open dropdown, suggestion list or menu is a nameless window of its own, outside any page. The
    # window manager's own (its toolbar and frames) share its X client, the high bits of a window's id.
    manager = re.search(r"0x[0-9a-f]+", ask("-root", "_NET_SUPPORTING_WM_CHECK").partition("#")[2])
    client = int(manager.group(), 16) >> 21 if manager else None
    for window in re.findall(r"^\s+(0x[0-9a-f]+) ", xwininfo("-root", "-children"), re.M):
        if int(window, 16) >> 21 == client:
            continue
        try:
            about = xwininfo("-id", window)
        except subprocess.CalledProcessError:
            continue  # Closed since it was listed.
        size = re.search(r"Width: (\d+)\s+Height: (\d+)", about)
        if ("Override Redirect State: yes" in about and "Map State: IsViewable" in about
                and size and min(int(size[1]), int(size[2])) > 10):
            raise CoverFailed("menu")
    for window in re.findall(r"0x[0-9a-f]+", ask("-root", "_NET_CLIENT_LIST_STACKING").partition("#")[2]):
        if int(window, 16) == 0:
            continue
        about = ask("-id", window, "WM_CLASS", "WM_WINDOW_ROLE", "_NET_WM_STATE")
        if "_NET_WM_STATE_HIDDEN" in about:
            continue
        browser = re.search(r"WM_CLASS.*chrom|WM_CLASS.*brave", about, re.I)
        if not browser or not re.search(r'WM_WINDOW_ROLE.*"(?:browser|pop-up)"', about):
            return True
    return False


def cover_pages(port: int, tabs: list[dict[str, Any]], patterns: list[dict[str, Any]], uncover: bool) -> bool:
    """Cover the private details on every tab in view, or check them and put the pages back.

    Returns whether a detail was in view uncovered. Raises when any page in view cannot be searched."""
    client = connect(port)
    deadline = time.monotonic() + COVER_SECONDS
    missed = False
    try:
        for tab in tabs:
            url = str(tab.get("url") or "")
            session = client.call("Target.attachToTarget", {"targetId": tab["id"], "flatten": True})["sessionId"]
            state = page_value(client.call("Runtime.evaluate", {"expression": "document.visibilityState",
                                                                "returnByValue": True}, session_id=session, timeout_s=2.0))
            if state != "visible":
                continue
            if re.match(r"(?:about:blank|chrome://(?:newtab|new-tab-page))", url):
                continue
            if not re.match(r"(?:https?|data|file|blob|about):", url):
                raise CoverFailed("browser_page")
            client.call("Page.enable", session_id=session)
            for frame_session, frame, parent in all_frames(client, session, complete=True):
                if time.monotonic() > deadline:
                    raise CoverFailed("slow_page")
                world = world_in(client, frame_session, frame)
                eval_json(client, frame_session, COVER_HELPERS, context_id=world)

                def ask(name: str, *values: Any) -> Any:
                    # Values are arguments, so no script or error ever quotes a private detail.
                    return page_value(client.call("Runtime.callFunctionOn", {
                        "functionDeclaration": f"(...values) => window.__rakazoCover.{name}(...values)",
                        "executionContextId": world, "arguments": [{"value": value} for value in values],
                        "returnByValue": True, "awaitPromise": True,
                    }, session_id=frame_session, timeout_s=5.0))

                top = parent is None
                if uncover:
                    missed = bool(ask("uncover", patterns, top)) or missed
                    continue
                if ask("unreadable"):
                    raise CoverFailed("document")
                if top and (ask("address", patterns)
                            or ask("titled", patterns, [str(each.get("title") or "") for each in tabs])):
                    raise CoverFailed("address_bar")
                ask("cover", patterns)
        return missed
    finally:
        client.close()
