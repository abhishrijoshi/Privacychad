// @vitest-environment jsdom
import type { AuthCapabilities } from "@rakazo/contracts";
import { deferred, flush } from "@rakazo/core/test-async";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

interface SessionState {
  isPending: boolean;
  data: { user: { id: string } } | null;
  error: { status: number } | null;
}

const signedIn: SessionState = { isPending: false, data: { user: { id: "user-1" } }, error: null };
const capability = vi.hoisted(() => ({
  enabled: false,
  boardLoaded: vi.fn(),
  screen: vi.fn(async () => ({ ok: true })),
  session: null as SessionState | null,
  authMounts: 0,
  fetchAuthCapabilities: vi.fn<() => Promise<AuthCapabilities>>(),
  syncCallIdentity: vi.fn(),
}));
vi.mock("./lib/bootstrap", () => ({
  getLabs: () => (capability.enabled ? ["board"] : []),
  subscribeLabs: () => () => {},
}));
vi.mock("./lib/auth/auth", () => ({
  authClient: {
    useSession: () => ({ ...(capability.session ?? signedIn), refetch: vi.fn() }),
  },
}));
vi.mock("./pages/auth/Auth", async () => {
  const { useEffect } = await import("react");
  return {
    AuthPage: ({ mode }: { mode: string }) => {
      useEffect(() => {
        capability.authMounts += 1;
      }, []);
      return <div>Auth {mode}</div>;
    },
  };
});
vi.mock("./lib/auth/auth-capabilities", () => ({
  fetchAuthCapabilities: capability.fetchAuthCapabilities,
}));
vi.mock("./lib/calls/call-session", () => ({ syncCallIdentity: capability.syncCallIdentity }));
vi.mock("./lib/preferences/remote-images-preference", () => ({
  remoteImagesPreference: { use: () => false },
}));
vi.mock("./lib/platform/performance", () => ({ markOnce: () => {}, markAfterPaint: () => {} }));
vi.mock("./lib/query/rpc", () => ({
  rpc: { analytics: { screen: capability.screen } },
  selectedSpaceId: () => null,
}));
vi.mock("./components/billing/SubscriptionGate", () => ({
  SubscriptionGate: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./pages/Shell", async () => {
  const { useState } = await import("react");
  const { readComposerDraft } = await import("./lib/composer/composer-draft");
  return {
    // Reads the draft in its first render, as the composer does.
    ShellPage: () => {
      const [draft] = useState(() => readComposerDraft("group:shared"));
      return <div>Shell{draft}</div>;
    },
  };
});
vi.mock("./components/call/CallLayout", async () => {
  const { Outlet } = await import("react-router-dom");
  return { CallLayout: () => <Outlet /> };
});
vi.mock("./components/messages/markdown-link-prompt", () => ({
  MarkdownLinkPrompt: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./pages/space/Board", () => {
  capability.boardLoaded();
  return { BoardPage: () => <div>Board page</div> };
});
vi.mock("./pages/integrations/IntegrationSetup", () => ({ IntegrationSetupPage: () => null }));
vi.mock("./pages/integrations/McpOAuthCallback", () => ({
  McpOAuthCallbackPage: () => <div>MCP callback</div>,
}));

vi.mock("./pages/PageAppPage", () => ({
  default: ({ printOnly }: { printOnly: boolean }) => (printOnly ? "Print view" : "Page view"),
}));

import { writeComposerDraft } from "./lib/composer/composer-draft";
import { App } from "./App";
import { uiDesignPreference } from "./lib/preferences/ui-design";

// The Today design's own routes are covered in home/home-routes.test.tsx.
beforeEach(() => {
  uiDesignPreference.set("classic");
  vi.stubGlobal("matchMedia", () => new EventTarget());
});

it.each([
  signedIn,
  { isPending: true, data: null, error: null },
  { isPending: false, data: null, error: null },
])(
  "closes the integration callback without loading the app or requiring a web session (%j)",
  async (session) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const close = vi.spyOn(window, "close").mockImplementation(() => {});
    window.history.replaceState(null, "", "/integrations/callback?status=success");
    capability.session = session;
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <App />
          </MemoryRouter>,
        ),
      );
      expect(close).toHaveBeenCalledOnce();
      expect(container.textContent).toBe("You can close this window.");
      expect(container.querySelector("[data-rakazo-app-state]")).toBeNull();
    } finally {
      await act(async () => root.unmount());
      close.mockRestore();
      capability.session = null;
      window.history.replaceState(null, "", "/");
      vi.unstubAllGlobals();
    }
  },
);

it("loads the board chunk only after bootstrap enables the route", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  const render = () => (
    <MemoryRouter initialEntries={["/app/board"]}>
      <App />
    </MemoryRouter>
  );
  try {
    await act(async () => root.render(render()));
    expect(container.textContent).toBe("Shell");
    expect(capability.screen).toHaveBeenCalledExactlyOnceWith({ screen: "board", surface: "web" });
    expect(capability.boardLoaded).not.toHaveBeenCalled();
    capability.enabled = true;
    await act(async () => {
      root.render(render());
      await flush();
    });
    expect(capability.boardLoaded).toHaveBeenCalledOnce();
    expect(container.textContent).toBe("Board page");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it.each([
  ["hands a mobile sign-in back to the app", "mobile-session-1", "MCP callback"],
  ["sends a signed-out browser sign-in to sign in first", "session-1", "Auth in"],
])("on the MCP OAuth callback, %s", async (_name, state, text) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  capability.session = { isPending: false, data: null, error: null };
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[`/mcp/oauth/callback?code=code-1&state=${state}`]}>
          <App />
        </MemoryRouter>,
      ),
    );
    await vi.waitFor(() => expect(container.textContent).toBe(text));
  } finally {
    capability.session = null;
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it.each([
  ["/?next=%2Fintegrations%2Fsetup", false, "/sign-in?next=%2Fintegrations%2Fsetup"],
  ["/redeem/example", false, "/sign-in?next=%2Fredeem%2Fexample"],
  ["/", true, "/sign-up"],
])(
  "routes a first visit to %s with registration open=%s",
  async (entry, registrationOpen, target) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    localStorage.clear();
    capability.session = { isPending: false, data: null, error: null };
    const lookup = deferred<AuthCapabilities>();
    capability.fetchAuthCapabilities.mockReturnValue(lookup.promise);
    const container = document.createElement("div");
    const root = createRoot(container);
    function CurrentUrl() {
      const { pathname, search } = useLocation();
      return <output>{pathname + search}</output>;
    }
    try {
      await act(async () =>
        root.render(
          <MemoryRouter initialEntries={[entry]}>
            <CurrentUrl />
            <App />
          </MemoryRouter>,
        ),
      );
      expect(container.querySelector("output")?.textContent).toBe(entry);
      await act(async () =>
        lookup.resolve({
          sso: null,
          passwordAuth: true,
          passwordReset: false,
          resetUrl: null,
          registrationOpen,
        }),
      );
      expect(container.querySelector("output")?.textContent).toBe(target);
    } finally {
      await act(async () => root.unmount());
      capability.session = null;
      capability.fetchAuthCapabilities.mockReset();
      vi.unstubAllGlobals();
    }
  },
);

it("keeps the sign-in page mounted while a signed-out session refetches", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  const render = async (session: SessionState) => {
    capability.session = session;
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/sign-in"]}>
          <App />
        </MemoryRouter>,
      );
      await flush();
    });
  };
  try {
    capability.authMounts = 0;
    await render({ isPending: false, data: null, error: null });
    expect(container.textContent).toBe("Auth in");
    // Better Auth refetches a null session when the tab regains focus.
    await render({ isPending: true, data: null, error: null });
    expect(container.textContent).toBe("Auth in");
    await render({ isPending: false, data: null, error: null });
    expect(container.textContent).toBe("Auth in");
    expect(capability.authMounts).toBe(1);
  } finally {
    capability.session = null;
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it.each(["throw", "reject"])(
  "keeps screen reporting failures out of the app error boundary (%s)",
  async (mode) => {
    if (mode === "throw")
      capability.screen.mockImplementationOnce(() => {
        throw new Error("analytics unavailable");
      });
    else capability.screen.mockRejectedValueOnce(new Error("analytics unavailable"));
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter initialEntries={["/app"]}>
            <App />
          </MemoryRouter>,
        ),
      );
      expect(container.textContent).toBe("Shell");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  },
);

it("tells the call session who is signed in, without counting an unreachable lookup", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  const render = async (session: SessionState) => {
    capability.session = session;
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/app"]}>
          <App />
        </MemoryRouter>,
      ),
    );
  };
  try {
    capability.syncCallIdentity.mockClear();
    await render(signedIn);
    expect(capability.syncCallIdentity).toHaveBeenLastCalledWith("user-1");
    await render({ isPending: false, data: null, error: { status: 503 } });
    expect(capability.syncCallIdentity).not.toHaveBeenCalledWith(null);
    await render({ isPending: false, data: { user: { id: "user-2" } }, error: null });
    expect(capability.syncCallIdentity).toHaveBeenLastCalledWith("user-2");
    await render({ isPending: false, data: null, error: null });
    expect(capability.syncCallIdentity).toHaveBeenLastCalledWith(null);
  } finally {
    capability.session = null;
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("gives an unsent draft back after an expired session, but never to another account", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  // A page load per session, as a changed session reloads the page.
  const open = async (session: SessionState) => {
    capability.session = session;
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter initialEntries={["/app"]}>
            <App />
          </MemoryRouter>,
        ),
      );
      return container.textContent;
    } finally {
      await act(async () => root.unmount());
    }
  };
  const expired: SessionState = { isPending: false, data: null, error: null };
  try {
    // Saved by a release that did not record whose drafts these are.
    writeComposerDraft("group:shared", " unsent words");
    expect(await open(signedIn)).toBe("Shell unsent words");
    expect(await open(expired)).toBe("Auth in");
    expect(await open(signedIn)).toBe("Shell unsent words");
    expect(await open(expired)).toBe("Auth in");
    expect(await open({ ...signedIn, data: { user: { id: "user-2" } } })).toBe("Shell");
  } finally {
    capability.session = null;
    localStorage.clear();
    vi.unstubAllGlobals();
  }
});

it("drops a draft that could not be saved when another account signs in on the same page", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // Full or blocked storage: neither the draft nor its account can be recorded.
  vi.stubGlobal("localStorage", undefined);
  const container = document.createElement("div");
  const root = createRoot(container);
  const show = async (userId: string | null) => {
    capability.session = {
      isPending: false,
      data: userId ? { user: { id: userId } } : null,
      error: null,
    };
    await act(async () =>
      root.render(
        // A new address per session, as signing in opens the app again.
        <MemoryRouter key={userId} initialEntries={["/app"]}>
          <App />
        </MemoryRouter>,
      ),
    );
    return container.textContent;
  };
  try {
    await show("user-1");
    writeComposerDraft("group:shared", " unsent words");
    expect(await show(null)).toBe("Auth in");
    expect(await show("user-1")).toBe("Shell unsent words");
    expect(await show(null)).toBe("Auth in");
    expect(await show("user-2")).toBe("Shell");
  } finally {
    capability.session = null;
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    writeComposerDraft("group:shared", "");
  }
});

it.each([
  ["/page/sample/print/", "Print view"],
  ["/page/sample/PRINT", "Print view"],
  ["/page/print", "Page view"],
  ["/page/email", "Page view"],
  ["/page/sample/print/email/", "Print view"],
])("uses the matched page view for %s", async (entry, expected) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[entry]}>
          <App />
        </MemoryRouter>,
      ),
    );
    await vi.waitFor(() => expect(container.textContent).toBe(expected));
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
