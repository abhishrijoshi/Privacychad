import { useLingui } from "@lingui/react/macro";
import { StyleSheet, View } from "react-native";
import { useModelSignIn } from "../../../lib/models/model-sign-in";
import { HomeButton, HomeCard, HomeText } from "../ui";

/** A model subscription's sign-in ended or ends soon, said on Today before work stops on it. */
export function SignInNotice() {
  const { t } = useLingui();
  const { expiring } = useModelSignIn(null, { ended: true });
  if (!expiring) return null;
  return (
    <HomeCard style={styles.card}>
      <HomeText accessibilityRole="alert">{expiring.summary}</HomeText>
      <View style={styles.buttons}>
        <HomeButton size="small" label={t`Sign in again`} onPress={expiring.open} />
        <HomeButton size="small" tone="quiet" label={t`Dismiss`} onPress={expiring.dismiss} />
      </View>
    </HomeCard>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12, padding: 18, marginTop: 12 },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
