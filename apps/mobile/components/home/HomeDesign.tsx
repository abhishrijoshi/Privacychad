import type { ReactElement } from "react";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  currentReadySessionGeneration,
  currentSessionGeneration,
  settledSessionToken,
  subscribeSessionGeneration,
} from "../../lib/api/session";
import {
  organizationSwitchEpoch,
  subscribeOrganizationSwitch,
} from "../../lib/spaces/organizations";
import { HomeShell } from "./HomeShell";

/** The Today design once someone is signed in; until then the classic screen sends them there. */
export function HomeDesign({
  wide,
  signedOut,
  chats,
}: {
  wide: boolean;
  signedOut: ReactElement;
  chats: ReactElement;
}) {
  const generation = useSyncExternalStore(subscribeSessionGeneration, currentSessionGeneration);
  const ready = useSyncExternalStore(subscribeSessionGeneration, currentReadySessionGeneration);
  const organizationEpoch = useSyncExternalStore(
    subscribeOrganizationSwitch,
    organizationSwitchEpoch,
  );
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let gone = false;
    void settledSessionToken().then((token) => {
      if (!gone) setSignedIn(Boolean(token));
    });
    return () => {
      gone = true;
    };
  }, [generation, ready]);
  if (!signedIn) return signedOut;
  return (
    <HomeShell key={`${generation}:${ready}:${organizationEpoch}`} wide={wide} chats={chats} />
  );
}
