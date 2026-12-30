import { Trans } from "@lingui/react/macro";
import { BOT_COLOR_LIST } from "@rakazo/contracts";
import { Button, LogoAvatar } from "@rakazo/ui-web";
import { WindowChrome } from "../../components/WindowChrome";
import { desktopBridge, windowChromeKind } from "../../lib/platform/desktop";

export const submitClass = "mt-3 w-full";

export function AuthFrame({
  title,
  surface = false,
  leading,
  onSubmit,
  children,
}: {
  title: React.ReactNode;
  surface?: boolean;
  leading?: React.ReactNode;
  onSubmit: (event: React.FormEvent) => void;
  children: React.ReactNode;
}) {
  const desktop = desktopBridge();
  const server = desktop?.server;
  const hasWindowChrome = windowChromeKind(desktop) !== "none";
  return (
    <div
      className="flex min-h-full flex-col bg-background text-foreground"
      data-rakazo-surface="auth"
    >
      {hasWindowChrome ? (
        <div className="app-drag flex items-center gap-2 px-5 py-[18px]">
          <WindowChrome />
        </div>
      ) : null}
      <div className="flex flex-1 items-center justify-center px-6 pb-16">
        <form
          onSubmit={onSubmit}
          className={
            surface
              ? "flex w-full max-w-[520px] flex-col rounded-3xl border border-border bg-card px-8 pt-8 pb-9 shadow-sm"
              : "flex w-full max-w-[460px] flex-col items-center"
          }
        >
          {leading ? <div className="mb-4 self-start">{leading}</div> : null}
          <div className={surface ? "flex w-full flex-col items-center" : "contents"}>
            <LogoAvatar
              size={74}
              avatarValue={BOT_COLOR_LIST.find((color) => color.id === "orange")?.hex}
              motion={false}
            />
            <h1
              aria-live="polite"
              className={
                surface
                  ? "mt-5 mb-6 text-balance text-center text-display font-medium tracking-tight"
                  : "mt-7 mb-9 text-balance text-center text-display font-medium tracking-tight"
              }
            >
              {title}
            </h1>
          </div>
          {children}
        </form>
      </div>
      {server ? (
        <div className="flex justify-center pb-6">
          <Button type="button" variant="text" size="sm" onClick={() => void server.change()}>
            <Trans>Change server</Trans>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
