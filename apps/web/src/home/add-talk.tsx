import { useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { Check, Mic, X } from "lucide-react";
import { useCallSession } from "../lib/calls/call-session";
import { usesServerDictation, webSpeechAvailable } from "../lib/calls/dictation";
import { useSpaceQueries } from "../lib/query/query";
import { useHoldToTalk } from "../pages/shell/composer/hold-to-talk";

const DRAFT_KEY = "home-add-task";

/** The composer's dictation, for the box in Add task. */
export function useAddTalk(onText: (text: string) => void) {
  const queries = useSpaceQueries();
  const allowed = useQuery(queries.me.queryOptions()).data?.phoneCallsEnabled === true;
  const status = useQuery({ ...queries.voice.status.queryOptions(), enabled: allowed }).data;
  const transcribe = status ? Boolean(status.transcribe) : undefined;
  const onCall = useCallSession() !== null;
  const available = allowed && !onCall && (webSpeechAvailable() || usesServerDictation(transcribe));
  // What was heard always waits in the box: nothing starts from talking alone.
  const talk = useHoldToTalk({
    draftKey: DRAFT_KEY,
    hasDraft: true,
    transcribe,
    disabled: !available,
    onText,
  });
  return { ...talk, available };
}

/** One press listens, the next puts the words in the box. */
export function AddTalkButton({ talk }: { talk: ReturnType<typeof useAddTalk> }) {
  const { t } = useLingui();
  if (!talk.available && !talk.recording) return null;
  if (!talk.recording)
    return (
      <button
        type="button"
        className="hp-button text-body-lg"
        data-size="small"
        data-tone="strong"
        onClick={talk.startHandsFree}
      >
        <Mic size={18} strokeWidth={2} aria-hidden="true" />
        {t`Talk`}
      </button>
    );
  return (
    <>
      <button
        type="button"
        className="hp-button"
        data-size="icon"
        aria-label={t`Discard recording`}
        onClick={talk.cancel}
      >
        <X size={18} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="hp-button text-body-lg"
        data-size="small"
        data-tone="strong"
        disabled={talk.transcribing}
        onClick={talk.submit}
      >
        <Check size={18} strokeWidth={2} aria-hidden="true" />
        {talk.transcribing ? t`Writing it down…` : t`Stop`}
      </button>
    </>
  );
}
