import { useLingui } from "@lingui/react/macro";
import type { OutgoingDraftValues as DraftValues } from "@rakazo/contracts";
import { OutgoingDraftValues, outgoingDraftAnswer } from "@rakazo/contracts";
import type { AskBlock } from "@rakazo/core";
import { offersAllowAll } from "@rakazo/core";
import { allowAllErrorText } from "@rakazo/i18n/allow-all";
import { Input, Label, SectionHeading, Textarea, toast } from "@rakazo/ui-web";
import { ArrowUpRight, Globe, MousePointerClick } from "lucide-react";
import type { ReactNode } from "react";
import { useId, useState } from "react";
import { AllowAllButton } from "../components/approvals/allow-all";
import { Notice } from "../components/Notice";
import { useSave } from "../lib/query/query";
import { errorText } from "../lib/query/user-error";
import type { useAnswer } from "./review-answer";
import { useReadFirst } from "./review-answer";

const PLAIN_FIELD =
  "hp-field rounded-sm border-transparent bg-transparent px-0 py-0 shadow-none dark:bg-transparent";

type SendChoice = "send" | "allow-all" | "deny";

/** A message on its way out: who gets it, the words, and the press that sends it. */
export function ReviewSend({
  block,
  draft,
  agentName,
  answer,
  children,
}: {
  block: AskBlock;
  draft: NonNullable<AskBlock["outgoingDraft"]>;
  agentName: string;
  answer: ReturnType<typeof useAnswer>;
  /** What else came with the request, as a file. */
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const id = useId();
  const [values, setValues] = useState<DraftValues>(draft.values);
  const sending = useSave({
    save: ({ choice, start }: { choice: SendChoice; start?: () => Promise<void> }) =>
      choice === "deny"
        ? answer("deny", () => toast.success(t`It will not be sent.`))
        : answer(
            outgoingDraftAnswer(values),
            () => toast.success(t`Approved. ${agentName} is sending it now.`),
            start,
          ),
    closesScreen: true,
  });
  const post = values.kind === "post";
  const reply = values.kind === "post" && Boolean(values.replyTo);
  const valid = OutgoingDraftValues.safeParse(values).success;
  const missing =
    values.kind !== "post" && !values.to.trim()
      ? t`Add who it goes to before you send it.`
      : values.kind === "email" && !OutgoingDraftValues.safeParse({ ...values, body: "x" }).success
        ? t`Check the email address.`
        : !valid
          ? t`Write something before you send it.`
          : null;
  const title = post
    ? reply
      ? t`Post this reply?`
      : t`Post this?`
    : values.kind === "email"
      ? t`Send this email?`
      : t`Send this message?`;

  function change(next: DraftValues) {
    sending.reset();
    setValues(next);
  }

  return (
    <>
      <SectionHeading as="h2" className="mt-4 mb-3 text-heading1 font-semibold text-inherit">
        {title}
      </SectionHeading>
      {block.detail ? (
        <p className="hp-warn mb-3 whitespace-pre-wrap wrap-anywhere px-3.5 py-2.5 text-body-lg">
          {block.detail}
        </p>
      ) : null}
      <fieldset disabled={sending.pending} className="min-w-0">
        {values.kind === "post" ? (
          <p className="mb-3 flex items-start gap-2.5 text-body-lg">
            <Globe size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>
              {t`Public on ${draft.source}. Anyone can see it.`}{" "}
              {draft.replyLink ? (
                <a
                  href={draft.replyLink}
                  target="_blank"
                  rel="noreferrer"
                  className="hp-link min-h-0 underline underline-offset-3"
                >
                  {t`View the post`}
                  <ArrowUpRight size={15} aria-hidden="true" />
                </a>
              ) : null}
            </span>
          </p>
        ) : (
          <div className="mb-1 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-5 gap-y-2 text-body-lg">
            <Label htmlFor={`${id}-to`} className="h-soft text-body-lg font-normal">
              {t({ message: "To", context: "recipient" })}
            </Label>
            <Textarea
              id={`${id}-to`}
              rows={1}
              dir="ltr"
              inputMode={values.kind === "email" ? "email" : "text"}
              spellCheck={false}
              autoCapitalize="none"
              className={`${PLAIN_FIELD} field-sizing-content min-h-0 resize-none break-all text-start text-body-lg font-semibold md:text-body-lg`}
              value={values.to}
              onChange={(event) =>
                // An address is one line, so Enter here adds nothing.
                change({ ...values, to: event.target.value.replace(/[\r\n]/g, "") })
              }
            />
            <span className="h-soft">{t`Using`}</span>
            <span className="min-w-0 wrap-anywhere">{draft.source}</span>
            {values.kind === "email" ? (
              <>
                <Label htmlFor={`${id}-subject`} className="h-soft text-body-lg font-normal">
                  {t`Subject`}
                </Label>
                <Input
                  id={`${id}-subject`}
                  dir="auto"
                  className={`${PLAIN_FIELD} h-auto text-body-lg font-semibold md:text-body-lg`}
                  value={values.subject}
                  onChange={(event) => change({ ...values, subject: event.target.value })}
                />
              </>
            ) : null}
          </div>
        )}
        <div className="h-letter hp-letter mt-3 px-5 py-4">
          <Textarea
            aria-label={t`Message`}
            placeholder={t`Message`}
            dir="auto"
            rows={4}
            className={`${PLAIN_FIELD} hp-letter-text field-sizing-content min-h-28 resize-none text-heading3 font-normal leading-relaxed md:text-heading3`}
            value={values.body}
            onChange={(event) => change({ ...values, body: event.target.value })}
          />
        </div>
      </fieldset>
      {children}
      <ReviewButtons
        pending={sending.pending ? (sending.input?.choice ?? null) : null}
        no={post ? t`Don’t post` : t`Don’t send`}
        yes={post ? t`Post it` : t`Send it`}
        busy={t`Sending…`}
        disabled={!valid}
        error={
          sending.error
            ? allowAllErrorText(sending.error, errorText, t`That did not go through. Try again.`)
            : null
        }
        hint={
          missing ??
          (post
            ? t`Nothing is posted until you press Post it.`
            : t`Nothing is sent until you press Send it.`)
        }
        onNo={() => sending.run({ choice: "deny" })}
        onYes={() => sending.run({ choice: "send" })}
        allowAll={
          offersAllowAll(block)
            ? {
                botId: block.approvalBotId,
                onPress: (start) => sending.run({ choice: "allow-all", start }),
              }
            : undefined
        }
      />
    </>
  );
}

/** The two answers, kept in view while the message scrolls. Neither is ever focused for the person. */
export function ReviewButtons({
  pending,
  no,
  yes,
  busy,
  disabled = false,
  error,
  hint,
  onNo,
  onYes,
  allowAll,
}: {
  pending: string | null;
  no: string;
  yes: string;
  busy: string;
  disabled?: boolean;
  error: string | null;
  hint: string;
  onNo: () => void;
  onYes: () => void;
  /** For a card that offers "Allow all": its agent, and what gets the start to run before the answer. */
  allowAll?: { botId: string; onPress: (start: () => Promise<void>) => void };
}) {
  const { t } = useLingui();
  const hintId = useId();
  const readFirst = useReadFirst();
  const denying = pending === "deny";
  return (
    <div className="mt-auto pt-6">
      {error ? (
        <Notice tone="error" className="mb-3">
          {error}
        </Notice>
      ) : null}
      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          className="hp-button flex-[1_1_8rem] text-heading3"
          disabled={pending !== null}
          onClick={readFirst(onNo)}
        >
          {denying ? t`One moment…` : no}
        </button>
        <button
          type="button"
          className="hp-button flex-[1.6_1_11rem] wrap-anywhere text-heading3"
          data-tone="strong"
          aria-describedby={hintId}
          disabled={pending !== null || disabled}
          onClick={readFirst(onYes)}
        >
          {pending !== null && !denying && pending !== "allow-all" ? busy : yes}
        </button>
      </div>
      <p
        id={hintId}
        className="h-soft mt-3 flex items-center justify-center gap-2 text-center text-body"
      >
        <MousePointerClick size={16} aria-hidden="true" className="shrink-0" />
        {hint}
      </p>
      {allowAll ? (
        <AllowAllButton
          home
          busy={pending === "allow-all"}
          disabled={pending !== null || disabled}
          botId={allowAll.botId}
          onPress={allowAll.onPress}
        />
      ) : null}
    </div>
  );
}
