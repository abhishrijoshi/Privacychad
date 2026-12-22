import { useEffect } from "react";
import { useParams, useSearchParams } from "react-router-dom";

/** Set on a chat's address to open its bot's computer over it, once. */
const OPEN_COMPUTER_PARAM = "computer";

export function botComputerPath(botId: string): string {
  return `/app/${encodeURIComponent(botId)}?${OPEN_COMPUTER_PARAM}=open`;
}

/** Opens the computer a chat's address asks for once its bot is loaded, and drops the ask. */
export function useRequestedComputer(
  activeBotId: string | undefined,
  openComputer: (botId: string) => unknown,
): void {
  const { botId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const requested =
    searchParams.has(OPEN_COMPUTER_PARAM) && activeBotId === botId ? activeBotId : undefined;
  useEffect(() => {
    if (!requested) return;
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(OPEN_COMPUTER_PARAM);
        return next;
      },
      { replace: true },
    );
    void openComputer(requested);
  }, [requested]);
}
