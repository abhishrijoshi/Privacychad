import { useLingui } from "@lingui/react/macro";
import { HUMAN_CHECK_HEADER, humanCheckMessageSchema, humanCheckUrl } from "@rakazo/contracts";
import { HumanCheckTokens } from "@rakazo/core";
import { useEffect, useRef, useState } from "react";
import { useEventListener } from "../use-event-listener";

/**
 * The server's human check for new accounts. `frame` goes in the form: it stays out of sight unless
 * the check wants a click. `headers` waits for a pass, or answers null when there is none.
 *
 * With `ahead` the check runs while the form is filled in; otherwise it loads when first asked for.
 */
export function useHumanCheck(enabled: boolean, ahead: boolean) {
  const { t, i18n } = useLingui();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [load, setLoad] = useState(0);
  const [asked, setAsked] = useState(false);
  const [shown, setShown] = useState(false);
  const [tokens] = useState(
    () =>
      new HumanCheckTokens(() => {
        setShown(false);
        setLoad((count) => count + 1);
      }),
  );
  useEffect(() => () => tokens.stop(), [tokens]);
  useEventListener(enabled ? window : null, "message", (event) => {
    if (event.origin !== window.location.origin) return;
    if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
    const message = humanCheckMessageSchema.safeParse(event.data);
    if (!message.success) return;
    setShown(message.data.state === "shown");
    tokens.receive(message.data);
  });

  async function headers(): Promise<Record<string, string> | null> {
    if (!enabled) return {};
    setAsked(true);
    const token = await tokens.take();
    return token ? { [HUMAN_CHECK_HEADER]: token } : null;
  }

  const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  const frame =
    enabled && (ahead || asked) ? (
      <div className={shown ? "mt-4 w-full" : "relative h-0 w-full"}>
        <iframe
          key={load}
          ref={frameRef}
          src={humanCheckUrl("", theme, i18n.locale)}
          title={t`Human check`}
          aria-hidden={!shown}
          tabIndex={shown ? undefined : -1}
          className={
            shown
              ? "h-[65px] w-full border-0"
              : "pointer-events-none absolute h-[65px] w-full border-0 opacity-0"
          }
        />
      </div>
    ) : null;
  return { frame, headers };
}
