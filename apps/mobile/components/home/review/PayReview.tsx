import { useLingui } from "@lingui/react/macro";
import type { AskBlock, HomeReview } from "@rakazo/core";
import { receiptItems } from "@rakazo/core";
import { StyleSheet, View } from "react-native";
import { plainAskTitle } from "../../../lib/cards/ask-title";
import { useHomePalette } from "../../../lib/home/use-home-look";
import { HomeText } from "../ui";
import { ReadableBox, ReviewField, ReviewNotice, ReviewTitle } from "./ReviewFrame";

type Payment = Extract<HomeReview, { kind: "pay" }>;

/** A payment that waits: the amount large, the site, and the order, each exactly as the page has it. */
export function PayReview({ block, payment }: { block: AskBlock; payment: Payment }) {
  const { t } = useLingui();
  const palette = useHomePalette();
  const { site, total, totalFrom, pageTotal, more, button } = payment;
  const items = receiptItems(payment.items, [t`Total`, t`On the button`]);
  const count = more ? `${more.count}${more.atLeast ? "+" : ""}` : "";
  return (
    <View>
      <ReviewTitle>{plainAskTitle(block.text)}</ReviewTitle>
      <ReadableBox>
        <View accessible>
          <HomeText variant="small" color={palette.soft}>
            {total && totalFrom === "button" ? t`On the button` : t`Total`}
          </HomeText>
          {total ? (
            <HomeText variant="title" style={styles.total}>
              {total}
            </HomeText>
          ) : (
            <HomeText variant="heading" color={palette.warn}>
              {t`The page doesn't show a total`}
            </HomeText>
          )}
        </View>
        {items.length || more || pageTotal ? (
          <View style={[styles.lines, { borderTopColor: palette.line }]}>
            {items.map((item, index) => (
              // Page lines can repeat, so their place is their key.
              <Line key={index} name={item.name} amount={item.amount} />
            ))}
            {more ? (
              <HomeText variant="small" color={palette.soft}>
                {t`${count} more`}
              </HomeText>
            ) : null}
            {pageTotal ? <Line name={t`Total on the page`} amount={pageTotal} /> : null}
          </View>
        ) : null}
      </ReadableBox>
      <ReviewField label={t`Site`}>
        {site ? (
          <HomeText selectable>{site}</HomeText>
        ) : (
          <HomeText color={palette.warn}>{t`Not known. Open the chat to check it.`}</HomeText>
        )}
      </ReviewField>
      {button ? (
        <ReviewField label={t`Button`}>
          <HomeText>{button}</HomeText>
        </ReviewField>
      ) : null}
      <ReviewNotice>{t`Read from the page, not checked`}</ReviewNotice>
    </View>
  );
}

function Line({ name, amount }: { name: string; amount: string }) {
  return (
    <View accessible style={styles.line}>
      <HomeText style={styles.lineName}>{name}</HomeText>
      <HomeText style={styles.lineAmount}>{amount}</HomeText>
    </View>
  );
}

const styles = StyleSheet.create({
  total: { fontVariant: ["tabular-nums"] },
  lines: { gap: 8, borderTopWidth: 1, paddingTop: 12 },
  line: { flexDirection: "row", alignItems: "baseline", gap: 16 },
  lineName: { flex: 1, fontWeight: "400" },
  lineAmount: { flexShrink: 1, fontVariant: ["tabular-nums"], textAlign: "right" },
});
