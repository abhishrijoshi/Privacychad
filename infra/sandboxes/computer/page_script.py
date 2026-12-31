"""A bot's own script that reads pages, run on the tab it is on, over CDP (stdlib only).

The model writes the script, and a page may have steered the model. So a script can only open more of
the site the tab is on, scroll, wait and read text: it cannot press or type, run page code, read what a
field holds, or reach this computer. Its syntax tree is checked against an allowlist before anything
runs, and the objects it is given can do nothing else.
"""

from __future__ import annotations

import ast
import contextlib
import json
import math
import re
import resource
import signal
import time
import types
from typing import Any
from urllib.parse import unquote, urljoin, urlsplit

from page_secrets import attach, call_with, connect, main_frame, world_in

MAX_CODE_CHARS = 20_000
# With room for what is around it, so that the result shortener does not cut its middle.
MAX_OUTPUT_CHARS = 10_000
# Under the supervisor's limit on one call, with room for reading where the tab ended up.
RUN_SECONDS = 18.0
LOAD_SECONDS = 8.0
WAIT_SECONDS = 5.0
POLL_SECONDS = 0.1
# What a script may use on top of what the helper already holds, so it cannot fill the computer's memory.
MAX_MEMORY_BYTES = 256 * 1024 * 1024

READ_ONLY = ("Scripts only read: they can open pages of this site, scroll and read text. "
             "To press or type, use browser_act.")

MODULES = {
    "json": types.SimpleNamespace(dumps=json.dumps, loads=json.loads),
    "re": types.SimpleNamespace(search=re.search, match=re.match, fullmatch=re.fullmatch, findall=re.findall,
                                finditer=re.finditer, sub=re.sub, split=re.split, I=re.I, M=re.M, S=re.S),
    "math": types.SimpleNamespace(ceil=math.ceil, floor=math.floor),
    "time": types.SimpleNamespace(sleep=time.sleep, time=time.time),
}
BUILTINS = {fn.__name__: fn for fn in (
    abs, all, any, bool, dict, enumerate, filter, float, int, isinstance, len, list, map, max, min, range,
    repr, reversed, round, set, sorted, str, sum, tuple, zip,
    Exception, IndexError, KeyError, RuntimeError, TimeoutError, TypeError, ValueError,
)}

# Attributes a script may read or call. An allowlist, since modules and objects reach everything else
# through their attributes; `format` stays out because its templates read attributes from a string.
ATTRIBUTES = frozenset("""
    url title goto locator get_by_text inner_text text_content get_attribute is_visible count nth first last
    all all_inner_texts all_text_contents filter wait_for wait_for_selector wait_for_timeout
    wait_for_load_state scroll_into_view_if_needed mouse wheel
    dumps loads search match fullmatch findall finditer sub split group groups groupdict start end span
    I M S ceil floor sleep time
    strip lstrip rstrip splitlines join lower upper replace startswith endswith find index isdigit
    removeprefix removesuffix partition rpartition rsplit
    append extend insert pop remove sort reverse items keys values get update add copy setdefault
    union intersection difference
""".split())

NODES = (
    ast.Module, ast.Expr, ast.Assign, ast.AugAssign, ast.For, ast.While, ast.If, ast.Break, ast.Continue,
    ast.Pass, ast.Try, ast.ExceptHandler, ast.Raise, ast.Assert, ast.FunctionDef, ast.Return, ast.Lambda,
    ast.arguments, ast.arg, ast.Call, ast.keyword, ast.Starred, ast.Attribute, ast.Name, ast.Constant,
    ast.JoinedStr, ast.FormattedValue, ast.List, ast.Tuple, ast.Dict, ast.Set, ast.Subscript, ast.Slice,
    ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp, ast.comprehension, ast.IfExp, ast.NamedExpr,
    ast.BoolOp, ast.BinOp, ast.UnaryOp, ast.Compare, ast.Import, ast.alias,
    ast.boolop, ast.operator, ast.unaryop, ast.cmpop, ast.expr_context,
)


class ScriptRefused(ValueError):
    """The script asks for something scripts cannot do, so none of it ran."""


class ScriptTimeout(BaseException):
    """Out of time. Not an Exception, so the script's own `except` cannot carry on past it."""


class WithoutImports(ast.NodeTransformer):
    """The modules a script may import are already there, so the import itself has nothing to do."""

    def visit_Import(self, node: ast.Import) -> ast.Pass:
        return ast.copy_location(ast.Pass(), node)


def compiled(code: str) -> Any:
    """The script, once every part of it is on the allowlist."""
    tree = ast.parse(code, "<script>")
    for node in ast.walk(tree):
        line = f" (line {node.lineno})" if hasattr(node, "lineno") else ""
        if not isinstance(node, NODES):
            raise ScriptRefused(f"{type(node).__name__} is not available in scripts{line}.")
        for name in (getattr(node, "id", None), getattr(node, "name", None), getattr(node, "arg", None)):
            if isinstance(name, str) and name.startswith("__"):
                raise ScriptRefused(f"{name} is not available in scripts{line}.")
        if isinstance(node, ast.Attribute) and (node.attr not in ATTRIBUTES or not isinstance(node.ctx, ast.Load)):
            raise ScriptRefused(f".{node.attr} is not available in scripts{line}. {READ_ONLY}")
        if isinstance(node, ast.Import) and any(name.name not in MODULES or name.asname for name in node.names):
            raise ScriptRefused(f"Scripts can use only {', '.join(MODULES)}{line}.")
        if isinstance(node, ast.FunctionDef) and node.decorator_list:
            raise ScriptRefused(f"Decorators are not available in scripts{line}.")
        if isinstance(node, ast.ExceptHandler) and node.type is None:
            raise ScriptRefused(f"Name what to catch, such as `except Exception`{line}.")
    return compile(WithoutImports().visit(tree), "<script>", "exec")


# A field's text is never read: saved logins, cards and the person's details may be in it. That goes for
# selectors too, which could otherwise ask for a value one letter at a time.
FIELD_SELECTOR = re.compile(r"value|\\|:checked|:default|:autofill|:-webkit", re.I)
SAFE_ATTRIBUTE = re.compile(
    r"(?!.*value)(?:href|src|srcset|alt|title|id|class|name|role|rel|type|datetime|content|lang|target|label"
    r"|itemprop|itemtype|property|placeholder|colspan|rowspan|open|aria-[a-z-]+|data-[a-z0-9_.-]+)", re.I)

READ_PAGE = r"""function (steps, op, arg) {
  const MAX_TEXT = 200000;
  const MAX_FOUND = 5000;
  const FIELDS = "script, style, noscript, template, input, textarea, select, option";
  const plain = (text) => String(text || "").replace(/\s+/g, " ").trim();
  const within = (root, selector) => {
    const found = [...root.querySelectorAll(selector)];
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) found.push(...within(el.shadowRoot, selector));
    return found;
  };
  // Text as the page holds it, without what any field holds.
  const held = (el) => {
    if (el.closest(FIELDS)) return "";
    let text = "";
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode())
      if (!walker.currentNode.parentElement?.closest(FIELDS)) text += walker.currentNode.data;
    return text;
  };
  const shown = (el) => (el.closest(FIELDS) ? "" : String(el.innerText ?? held(el)));
  const holds = (el, wanted) => plain(held(el)).toLowerCase().includes(plain(wanted).toLowerCase());
  // The smallest elements with this text.
  const smallest = (el, wanted) => {
    if (!holds(el, wanted)) return [];
    const inner = [...el.children].flatMap((child) => smallest(child, wanted));
    return inner.length ? inner : [el];
  };
  let found = [document];
  for (const [kind, wanted, exact] of steps) {
    if (kind === "css") found = [...new Set(found.flatMap((root) => within(root, wanted)))];
    else if (kind === "has") found = found.filter((el) => holds(el, wanted));
    else if (kind === "nth") found = found.slice(wanted, wanted === -1 ? undefined : wanted + 1);
    else if (kind === "text")
      found = [...new Set(found.flatMap((root) => smallest(root.body || root, wanted)))].filter(
        (el) => !exact || plain(held(el)) === plain(wanted));
  }
  if (op === "count") return found.length;
  if (op === "visible") {
    const el = found[0];
    return Boolean(el && el.getClientRects().length && getComputedStyle(el).visibility === "visible");
  }
  if (op === "texts") {
    let left = MAX_TEXT;
    return found.slice(0, MAX_FOUND).map((el) => {
      const text = (arg ? shown(el) : held(el)).slice(0, left);
      left -= text.length;
      return text;
    });
  }
  const el = found[0];
  if (!el) return null;
  if (op === "text") return { text: (arg ? shown(el) : held(el)).slice(0, MAX_TEXT) };
  if (op === "attribute") return { text: el.closest("input[type=hidden]") ? null : el.getAttribute(arg) };
  if (op === "into_view") {
    el.scrollIntoView({ block: "center", behavior: "instant" });
    return {};
  }
  return null;
}"""

PAGE_STATE = """function () {
  return { url: location.href, title: document.title, ready: document.readyState,
           size: document.body ? document.body.innerText.length : 0 };
}"""

SCROLL_PAGE = """function (x, y) {
  let el = document.scrollingElement || document.documentElement;
  if (el.scrollHeight <= el.clientHeight + 1) {
    // The page itself does not scroll: the biggest part of it that does.
    const parts = [...document.querySelectorAll("*")].filter((part) =>
      part.scrollHeight > part.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(part).overflowY));
    el = parts.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0] || el;
  }
  el.scrollBy({ left: x, top: y, behavior: "instant" });
}"""


# Opening an address can change something by itself: a link that deletes, pays or signs out.
CHANGING_ADDRESS = re.compile(
    r"(?:^|[^A-Za-z]|(?<=[a-z])(?=[A-Z]))(?i:delete|remove|destroy|erase|purge|cancel|refund|pay|buy|purchase"
    r"|checkout|unsubscribe|log[-_]?out|sign[-_]?out|confirm|approve|accept)(?:[^a-z]|$)")


def next_address(current: str, asked: Any) -> str:
    """An address of the site the page is on, or a refusal."""
    raw = str(asked).strip().replace(" ", "%20")
    here, there = urlsplit(current), urlsplit(urljoin(current, raw))
    refusal = f"goto only opens pages of {here.hostname}. Open other sites with browser_navigate."
    if "\\" in raw or re.search(r"[\x00-\x20\x7f]", raw):
        raise ValueError(refusal)
    port = {"http": 80, "https": 443}
    upgrade = here.scheme == "http" and there.scheme == "https" and not here.port and not there.port
    if (there.scheme not in port or not there.hostname or there.username is not None or there.password is not None
            or (here.scheme == "https" and there.scheme != "https")
            or not (upgrade or (there.port or port[there.scheme]) == (here.port or port.get(here.scheme)))):
        raise ValueError(refusal)
    if here.hostname.lower().removeprefix("www.") != there.hostname.lower().removeprefix("www."):
        raise ValueError(refusal)
    return there.geturl()


def reading_address(url: str) -> str:
    parts = urlsplit(url)
    if CHANGING_ADDRESS.search(unquote(f"{parts.path}?{parts.query}")):
        raise ValueError("Opening that address may change something, so scripts leave it. Use browser_navigate.")
    return url


class Tab:
    """The tab over CDP. Scripts never get this object, only the ones below."""

    def __init__(self, port: int, target: str) -> None:
        self.client = connect(port)
        self.session = attach(self.client, target)

    def ask(self, function: str, *values: Any) -> Any:
        frame = main_frame(self.client, self.session)["id"]
        return call_with(self.client, self.session, world_in(self.client, self.session, frame), function, *values)

    def state(self) -> dict[str, Any]:
        return self.ask(PAGE_STATE)

    def go(self, url: Any) -> None:
        there = reading_address(next_address(self.state()["url"], url))
        answer = self.client.call("Page.navigate", {"url": there}, session_id=self.session)
        if answer.get("errorText"):
            raise RuntimeError(f"{there} did not open: {answer['errorText']}")
        self.settle(answer.get("loaderId"))
        try:
            next_address(there, self.state()["url"])
        except ValueError:
            raise RuntimeError(f"{there} led to another site. Look at it with browser_snapshot.") from None

    def settle(self, loader: str | None = None) -> None:
        """Until the page has loaded and its text has stopped growing, or time is up."""
        until = time.monotonic() + LOAD_SECONDS
        size = -1
        while time.monotonic() < until:
            with contextlib.suppress(RuntimeError):  # The old document is on its way out.
                if loader is None or main_frame(self.client, self.session).get("loaderId") == loader:
                    state = self.state()
                    if state["ready"] == "complete" and state["size"] == size:
                        return
                    size = state["size"]
            time.sleep(POLL_SECONDS * 2)


class Locator:
    def __init__(self, tab: Tab, steps: list[list[Any]]) -> None:
        self._tab, self._steps = tab, steps

    def _with(self, *step: Any) -> Locator:
        return Locator(self._tab, [*self._steps, list(step)])

    def _read(self, op: str, arg: Any = None) -> Any:
        return self._tab.ask(READ_PAGE, self._steps, op, arg)

    def _one(self, op: str, arg: Any = None, timeout: float | None = None) -> dict[str, Any]:
        until = time.monotonic() + (WAIT_SECONDS if timeout is None else float(timeout) / 1000)
        while (found := self._read(op, arg)) is None:
            if time.monotonic() >= until:
                raise TimeoutError(f"Nothing on the page matches {self}")
            time.sleep(POLL_SECONDS)
        return found

    def __repr__(self) -> str:
        return " > ".join(str(step[1]) for step in self._steps)

    def locator(self, selector: str, has_text: str | None = None) -> Locator:
        found = self._with("css", css(selector))
        return found if has_text is None else found.filter(has_text)

    def get_by_text(self, text: str, exact: bool = False) -> Locator:
        return self._with("text", str(text), bool(exact))

    def filter(self, has_text: str) -> Locator:
        return self._with("has", str(has_text))

    def nth(self, index: int) -> Locator:
        if not isinstance(index, int) or index < -1:
            raise ValueError("nth takes 0 or more, or -1 for the last")
        return self._with("nth", index)

    @property
    def first(self) -> Locator:
        return self.nth(0)

    @property
    def last(self) -> Locator:
        return self.nth(-1)

    def all(self) -> list[Locator]:
        return [self.nth(index) for index in range(min(self.count(), 1000))]

    def count(self) -> int:
        return self._read("count")

    def is_visible(self) -> bool:
        return self._read("visible")

    def inner_text(self, timeout: float | None = None) -> str:
        return self._one("text", True, timeout)["text"]

    def text_content(self, timeout: float | None = None) -> str:
        return self._one("text", False, timeout)["text"]

    def all_inner_texts(self) -> list[str]:
        return self._read("texts", True)

    def all_text_contents(self) -> list[str]:
        return self._read("texts", False)

    def get_attribute(self, name: str, timeout: float | None = None) -> str | None:
        if not SAFE_ATTRIBUTE.fullmatch(str(name)):
            raise ValueError(f"The attribute {name} cannot be read by a script")
        return self._one("attribute", str(name), timeout)["text"]

    def wait_for(self, timeout: float | None = None, state: str = "visible") -> None:
        if state not in ("visible", "attached"):
            raise ValueError("Scripts can wait for visible or attached")
        until = time.monotonic() + (WAIT_SECONDS if timeout is None else float(timeout) / 1000)
        while not (self.is_visible() if state == "visible" else self.count()):
            if time.monotonic() >= until:
                raise TimeoutError(f"Nothing on the page matches {self}")
            time.sleep(POLL_SECONDS)

    def scroll_into_view_if_needed(self, timeout: float | None = None) -> None:
        self._one("into_view", None, timeout)


def css(selector: Any) -> str:
    if not isinstance(selector, str) or FIELD_SELECTOR.search(selector):
        raise ValueError(f"Scripts take CSS selectors that do not look at what a field holds, not {selector}")
    return selector


class Mouse:
    def __init__(self, tab: Tab) -> None:
        self._tab = tab

    def wheel(self, delta_x: float, delta_y: float) -> None:
        self._tab.ask(SCROLL_PAGE, float(delta_x), float(delta_y))
        time.sleep(POLL_SECONDS * 3)


class Page:
    """The part of Playwright's page that reads. Other arguments Playwright takes are ignored."""

    def __init__(self, tab: Tab) -> None:
        self._tab = tab
        self.mouse = Mouse(tab)

    @property
    def url(self) -> str:
        return self._tab.state()["url"]

    def title(self) -> str:
        return self._tab.state()["title"]

    def goto(self, url: str, **_: Any) -> None:
        self._tab.go(url)

    def locator(self, selector: str, has_text: str | None = None) -> Locator:
        return Locator(self._tab, []).locator(selector, has_text)

    def get_by_text(self, text: str, exact: bool = False) -> Locator:
        return Locator(self._tab, []).get_by_text(text, exact)

    def inner_text(self, selector: str = "body", **_: Any) -> str:
        return self.locator(selector).inner_text()

    def text_content(self, selector: str = "body", **_: Any) -> str:
        return self.locator(selector).text_content()

    def get_attribute(self, selector: str, name: str, **_: Any) -> str | None:
        return self.locator(selector).get_attribute(name)

    def is_visible(self, selector: str, **_: Any) -> bool:
        return self.locator(selector).is_visible()

    def wait_for_selector(self, selector: str, timeout: float | None = None, state: str = "visible") -> None:
        self.locator(selector).wait_for(timeout, state)

    def wait_for_timeout(self, timeout: float) -> None:
        time.sleep(max(0.0, float(timeout)) / 1000)

    def wait_for_load_state(self, *_: Any, **__: Any) -> None:
        self._tab.settle()


class Output:
    """What the script prints, up to the most a tool result holds."""

    def __init__(self) -> None:
        self.text = ""
        self.cut = False

    def write(self, *values: Any, sep: str = " ", end: str = "\n", flush: bool = False) -> None:
        text = str(sep).join(str(value) for value in values) + str(end)
        room = MAX_OUTPUT_CHARS - len(self.text)
        self.cut = self.cut or len(text) > room
        self.text += text[:room]


@contextlib.contextmanager
def limits(seconds: float) -> Any:
    """Bound the script's time, and the memory it may add."""

    def out_of_time(*_: Any) -> None:
        raise ScriptTimeout()

    before = resource.getrlimit(resource.RLIMIT_AS)
    with contextlib.suppress(OSError, ValueError):
        with open("/proc/self/statm", encoding="ascii") as source:
            used = int(source.read().split()[0]) * resource.getpagesize()
        resource.setrlimit(resource.RLIMIT_AS, (used + MAX_MEMORY_BYTES, before[1]))
    signal.signal(signal.SIGALRM, out_of_time)
    # Again every few seconds, in case the first one lands in the script's `finally`.
    signal.setitimer(signal.ITIMER_REAL, max(0.1, seconds), 2.0)
    try:
        yield
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        with contextlib.suppress(OSError, ValueError):
            resource.setrlimit(resource.RLIMIT_AS, before)


def run_script(port: int, target: str, code: Any, seconds: float = RUN_SECONDS) -> dict[str, Any]:
    """Run a script that reads the tab `target`. Nothing it does can change anything on a page."""

    def refused(error: str) -> dict[str, Any]:
        return {"ok": False, "uncertain": False, "url": "", "title": "", "error": error}

    if not isinstance(code, str) or not code.strip():
        return refused("code is required")
    if len(code) > MAX_CODE_CHARS:
        return refused(f"code is longer than {MAX_CODE_CHARS} characters")
    try:
        script = compiled(code)
    except ScriptRefused as error:
        return refused(str(error))
    except (SyntaxError, ValueError, RecursionError, MemoryError) as error:
        return refused(f"{type(error).__name__}: {error}")
    tab: Tab | None = None
    output = Output()
    error = None
    try:
        try:
            with limits(seconds):
                tab = Tab(port, target)
                names = {"__builtins__": {**BUILTINS, "print": output.write}, "page": Page(tab), **MODULES}
                exec(script, names)  # noqa: S102 - every node was checked above
        except ScriptTimeout:
            error = (f"The script ran out of time after {int(seconds)} seconds. "
                     "Read fewer pages in one script and go on from this one.")
        except MemoryError:
            error = "The script used too much memory. Read less at a time."
        except Exception as exc:  # noqa: BLE001
            error = f"{type(exc).__name__}: {str(exc)[:1000]}"
            step = exc.__traceback__
            while step and step.tb_frame.f_code.co_filename != "<script>":
                step = step.tb_next
            if step:
                error += f" (line {step.tb_lineno})"
        where = {"url": "", "title": ""}
        with contextlib.suppress(Exception, ScriptTimeout), limits(3.0):
            state = tab.state() if tab else where
            where = {"url": state["url"], "title": str(state["title"])[:200]}
        return {"ok": error is None, "uncertain": False, **where, "output": output.text,
                **({"error": error} if error else {}),
                **({"note": f"Only the first {MAX_OUTPUT_CHARS} characters printed are shown."} if output.cut else {})}
    finally:
        if tab:
            tab.client.close()
