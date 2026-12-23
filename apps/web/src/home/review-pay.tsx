import { useLingui } from "@lingui/react/macro";
import type { AskReceipt } from "@rakazo/contracts";
import type { AskBlock, HomeReview } from "@rakazo/core";
import { plainTextFromMarkdown, receiptItems } from "@rakazo/core";
import { SectionHeading, toast } from "@rakazo/ui-web";
import type { ReactNode } from "react";
import { useSave } from "../lib/query/query";
import { errorText } from "../lib/query/user-error";
import type { useAnswer } from "./review-answer";
import { ReviewButtons } from "./review-send";

/** The server's own title for a payment on a page whose site it could not read. */
const UNKNOWN_SITE_TITLE = "Complete a payment on this page?";

/** A payment: what it comes to and where, exactly as the page shows it. */
export function ReviewPay({
  block,
  review,
  receipt,
  agentName,
  answer,
  children,
}: {
  block: AskBlock;
  review: Extract<HomeReview, { kind: "pay" }>;
  receipt: AskReceipt;
  agentName: string;
  answer: ReturnType<typeof useAnswer>;
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const paying = useSave({
    save: (input: "allow" | "deny") =>
      answer(input, () =>
        toast.success(
          input === "allow" ? t`Approved. ${agentName} is paying now.` : t`It will not be paid.`,
        ),
      ),
    closesScreen: true,
  });
  const { total, button } = review;
  // A button can name less than the order comes to, as when part is paid later.
  const wholeOrder = receipt.total && receipt.total !== total ? receipt.total : null;
  const items = receiptItems(review.items, [t`Total`, t`On the button`]);
  const more = receipt.more;
  const count = more ? `${more.count}${more.atLeast ? "+" : ""}` : "";
  const siteUnknown = !review.site && block.text.trim() === UNKNOWN_SITE_TITLE;
  return (
    <>
      <SectionHeading
        as="h2"
        className="mt-4 wrap-anywhere text-heading1 font-semibold text-inherit"
      >
        {siteUnknown ? t`Pay for this?` : plainTextFromMarkdown(block.text)}
      </SectionHeading>
      <div className="mt-3">
        {total ? (
          <p className="wrap-anywhere">
            <span className="h-soft block text-body-lg">
              {receipt.amountSource === "button" && receipt.total !== total
                ? t`On the button`
                : t`Total`}
            </span>
            <span className="block text-display font-semibold tabular-nums" dir="auto">
              {total}
            </span>
          </p>
        ) : (
          <p className="hp-warn px-3.5 py-2.5 text-body-lg">
            {t`The page did not show a total. Look at the screen before you pay.`}
          </p>
        )}
        {siteUnknown ? (
          <p className="hp-warn mt-2.5 px-3.5 py-2.5 text-body-lg">
            {t`We could not tell which site this is. Look at the screen before you pay.`}
          </p>
        ) : null}
      </div>
      <div className="h-letter hp-letter mt-4 px-5 py-4 text-body-lg">
        <dl>
          {review.site ? <Line name={t`Site`} value={review.site} /> : null}
          {items.map((item, index) => (
            // Page lines can repeat, so their place is their key.
            <Line key={index} name={item.name} value={item.amount} />
          ))}
          {wholeOrder ? <Line name={t`Total on the page`} value={wholeOrder} /> : null}
        </dl>
        {more ? <p className="h-soft py-1">{t`${count} more`}</p> : null}
        <p className="h-soft pt-1 text-body">
          {button ? <span className="block wrap-anywhere">{t`Button “${button}”`}</span> : null}
          {t`Read from the page, not checked`}
        </p>
      </div>
      {children}
      <ReviewButtons
        pending={paying.pending ? (paying.input ?? null) : null}
        no={t`Don’t pay`}
        yes={total ? t`Pay ${total}` : t`Pay`}
        busy={t`Approving…`}
        error={
          paying.error ? errorText(paying.error, t`That did not go through. Try again.`) : null
        }
        hint={t`Nothing is paid until you press the button.`}
        onNo={() => paying.run("deny")}
        onYes={() => paying.run("allow")}
      />
    </>
  );
}

function Line({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1">
      <dt className="min-w-0 wrap-anywhere" dir="auto">
        {name}
      </dt>
      <dd className="min-w-0 shrink-0 wrap-anywhere font-semibold tabular-nums" dir="auto">
        {value}
      </dd>
    </div>
  );
}
