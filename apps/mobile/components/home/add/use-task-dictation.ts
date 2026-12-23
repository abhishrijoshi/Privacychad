import { useRef } from "react";
import { useCallSession } from "../../../lib/calls/call-session";
import { useComposerDictation } from "../../../lib/composer/composer-dictation";
import { changeTaskDraft, taskDraft } from "../../../lib/home/use-start-task";

/** Dictation into the task's words, by the same path as the chat box. */
export function useTaskDictation() {
  const onCall = useCallSession() !== null;
  const before = useRef("");
  const dictated = useRef("");
  const { status, toggle, finish } = useComposerDictation({
    disabled: onCall,
    onWords: (words, final) => {
      const { text } = taskDraft();
      // Live words never overwrite an edit made meanwhile; a transcript that arrives once joins it.
      if (text !== dictated.current) {
        if (!final) return;
        before.current = text;
      }
      dictated.current = before.current.trim() ? `${before.current.trimEnd()} ${words}` : words;
      changeTaskDraft({ text: dictated.current });
    },
  });
  return {
    status,
    /** A call has the microphone. */
    unavailable: onCall,
    toggle: () => {
      if (status === "idle") {
        before.current = taskDraft().text;
        dictated.current = before.current;
      }
      toggle();
    },
    /** Stops listening, then runs `then` once the words are in. */
    finish,
  };
}
