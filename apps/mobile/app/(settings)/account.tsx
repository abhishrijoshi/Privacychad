import { ph } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { WorkspaceAppDescriptor, WorkspaceAppId } from "@rakazo/contracts";
import {
  CHANGELOG_URL,
  enabledWorkspaceApps,
  FEEDBACK_ISSUE_URL,
  featureOn,
  parseLabs,
  SELF_HOST_URL,
  SUPPORT_EMAIL,
} from "@rakazo/contracts";
import { accountDisplay } from "@rakazo/core";
import type { Href } from "expo-router";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAccountSwitching } from "../../components/inbox/account-switching";
import { NativeActionButton } from "../../components/native/native-action-button";
import {
  SettingsGroup,
  SettingsRow,
  SettingsSwitch,
  useStackedSettings,
} from "../../components/settings/settings-group";
import type { SettingsIcon, SettingsLink } from "../../components/settings/settings-link-row";
import {
  SettingsLinkRow,
  SettingsRowIcon,
  settingsLinkKey,
} from "../../components/settings/settings-link-row";
import { AccountInitial } from "../../components/ui/account-initial";
import { AppMark } from "../../components/ui/app-mark";
import { RowMenu } from "../../components/ui/row-menu";
import { currentApiBase, rpc } from "../../lib/api/api";
import { displaySavedServer } from "../../lib/api/endpoint";
import type { MobileMe } from "../../lib/api/mobile-types";
import {
  ADD_ACCOUNT,
  accountTitle,
  addAccountAction,
  otherAccounts,
} from "../../lib/api/server-menu";
import {
  currentSessionAccount,
  parkedAccounts,
  subscribeParkedAccounts,
} from "../../lib/api/server-sessions";
import { errorText } from "../../lib/api/user-error";
import { signOut } from "../../lib/auth/api-auth";
import { replaceWithSignIn } from "../../lib/auth/auth-routing";
import {
  selfHosted,
  selfHostedSupportOffered,
  showSelfHostedSupport,
} from "../../lib/billing/self-hosted-support";
import { endCallBeforeSessionEnd } from "../../lib/calls/call-session";
import { useSideInsets } from "../../lib/layout/side-insets";
import { native, useThemedStyles } from "../../lib/native/native";
import { WORKSPACE_APP_META } from "../../lib/navigation/workspace-apps";
import { formatUpdateLabel, getAppVersionInfo } from "../../lib/platform/app-version";
import { openExternalUrl, openMailto } from "../../lib/platform/open-url";
import { openWriteReview, writeReviewUrl } from "../../lib/platform/store-review";
import { openStoreListing, useStoreUpdateAvailable } from "../../lib/platform/store-update";
import { allAccounts, useAllAccounts } from "../../lib/preferences/all-accounts";
import { useRestoreSpaces } from "../../lib/settings/back-to-settings";
import { createSettingsPageStyles } from "../../lib/settings/settings-page-styles";
import { confirmUnsentSendLoss } from "../../lib/thread/send/unsent-send-warning";

const ACCOUNT_SETTINGS_ACTION = "account-settings";

const changelogUrl = CHANGELOG_URL;
/** Where self-hosted feedback can go outside the app; null sends it to the server's form. */
const feedbackLinks =
  FEEDBACK_ISSUE_URL && SUPPORT_EMAIL
    ? { issueUrl: FEEDBACK_ISSUE_URL, supportEmail: SUPPORT_EMAIL }
    : null;

/** The settings hub: the account, then the same menu as on web, the files bots made, and support. */
export default function Account() {
  useRestoreSpaces();
  const sideInsets = useSideInsets();
  const { t } = useLingui();
  const router = useRouter();
  const [me, setMe] = useState<MobileMe | null>(null);
  const parked = useSyncExternalStore(subscribeParkedAccounts, parkedAccounts);
  const current = currentApiBase();
  const signedIn = useSyncExternalStore(subscribeParkedAccounts, () =>
    currentSessionAccount(current),
  );
  const others = otherAccounts(current, signedIn, parked);
  const showAll = useAllAccounts();
  const severalAccounts = others.length > 0;
  // A switch lands in the other account's inbox; this page showed the previous one.
  const accountSwitching = useAccountSwitching(current, signedIn, () => router.dismissTo("/"));
  const account = accountDisplay(me ?? {}, t`Your account`);
  const [signingOut, setSigningOut] = useState(false);
  // Held from the tap, so a second tap while the unsent-message check runs starts nothing.
  const signOutStarted = useRef(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const stacked = useStackedSettings();
  const styles = useThemedStyles(createAccountStyles);
  const versionInfo = getAppVersionInfo();
  const updateLabel = formatUpdateLabel(versionInfo.update);
  const versionAccessibility = [versionInfo.nativeLabel, updateLabel].filter(Boolean).join(". ");
  const storeUpdateAvailable = useStoreUpdateAvailable();

  const icon = (glyph: SettingsIcon) => <SettingsRowIcon {...glyph} />;
  const settingsLink = (link: SettingsLink) => (
    <SettingsLinkRow key={settingsLinkKey(link)} {...link} disabled={signingOut} />
  );

  // Read on every visit, so a name changed on the Account page shows on return.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void rpc("me")
        .then((next) => {
          if (active) setMe(next);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, []),
  );

  async function handleSignOut() {
    // Never alongside a switch, which is parking and adopting sessions.
    if (signOutStarted.current || !accountSwitching.canAct()) return;
    signOutStarted.current = true;
    if (!(await confirmUnsentSendLoss("sign-out"))) {
      signOutStarted.current = false;
      return;
    }
    setSigningOut(true);
    setSignOutError(null);
    try {
      // Hang up while the session still exists, so the server records the call's end.
      await endCallBeforeSessionEnd();
      await signOut({ allAccounts: severalAccounts });
      replaceWithSignIn();
    } catch (err) {
      setSignOutError(errorText(err, t`Could not sign out`));
      setSigningOut(false);
      signOutStarted.current = false;
    }
  }

  const files: SettingsLink[] = [
    {
      title: t`Artifacts`,
      href: "/artifacts",
      icon: { ios: "folder", android: "folder-outline" },
    },
    {
      title: t`Pages shared with you`,
      href: "/shared-pages",
      icon: { ios: "doc.on.doc", android: "documents-outline" },
    },
    ...enabledWorkspaceApps(me?.labs).map((app: WorkspaceAppDescriptor) => {
      const meta = WORKSPACE_APP_META[app.id as WorkspaceAppId];
      return {
        title: meta.label(),
        href: app.mobilePath as Href,
        icon: { ios: meta.ios, android: meta.android },
      };
    }),
  ];

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <ScrollView
        style={sideInsets}
        contentContainerStyle={[styles.content, stacked && styles.compactContent]}
        contentInsetAdjustmentBehavior="automatic"
      >
        <SettingsGroup>
          <RowMenu
            key="profile"
            actions={[
              { id: ACCOUNT_SETTINGS_ACTION, title: t`Account settings`, image: "gearshape" },
              addAccountAction(t`Add account…`),
            ]}
            onAction={(action) => {
              if (signOutStarted.current || !accountSwitching.canAct()) return;
              if (action === ACCOUNT_SETTINGS_ACTION) router.push("/profile");
              else if (action === ADD_ACCOUNT) void accountSwitching.addAccount();
            }}
          >
            <SettingsRow
              accessible
              accessibilityRole="button"
              accessibilityLabel={t`${ph({ name: account.label })}: account settings or add an account`}
              accessibilityState={severalAccounts ? { selected: true } : undefined}
              chevron="down"
              detail={me?.email && account.label !== me.email ? me.email : undefined}
              dimmed={accountSwitching.switching}
              prominent
              leading={
                severalAccounts ? <AccountInitial initial={account.initial ?? "?"} /> : undefined
              }
              title={account.label}
            />
          </RowMenu>
          {others.map((other) => (
            <SettingsRow
              key={`${other.apiBase}\n${other.userId}`}
              accessibilityLabel={t`Switch to ${ph({ account: accountTitle(other) })}`}
              detail={other.apiBase === current ? undefined : displaySavedServer(other.apiBase)}
              dimmed={accountSwitching.switching}
              disabled={signingOut}
              leading={<AccountInitial initial={accountDisplay(other, "?").initial ?? "?"} />}
              onPress={() => {
                if (signOutStarted.current || !accountSwitching.canAct()) return;
                void accountSwitching.switchToAccount(other);
              }}
              title={other.email}
            />
          ))}
          {severalAccounts && featureOn("all_accounts_inbox") ? (
            <SettingsSwitch
              label={t`Show all accounts in inbox`}
              value={showAll}
              onChange={(value) => void allAccounts.set(value)}
            />
          ) : null}
        </SettingsGroup>

        <SettingsGroup>
          {settingsLink({
            title: t`Look and chat`,
            href: "/general",
            icon: { ios: "paintpalette", android: "color-palette-outline" },
          })}
          {settingsLink({
            title: t`Privacy and approvals`,
            href: "/menu/privacy",
            icon: { ios: "checkmark.shield", android: "shield-checkmark-outline" },
          })}
          {settingsLink({
            title: t`Apps and logins`,
            href: "/menu/apps",
            icon: { ios: "puzzlepiece.extension", android: "extension-puzzle-outline" },
          })}
          {settingsLink({
            title: t`Memory`,
            href: "/memory",
            icon: { ios: "brain", android: { material: "brain" } },
          })}
          {settingsLink({
            title: t`Plan and usage`,
            href: "/menu/plan",
            icon: { ios: "gauge", android: "speedometer-outline" },
          })}
          {parseLabs(me?.labsAvailable).length
            ? settingsLink({
                title: t`Labs`,
                href: "/labs",
                icon: { ios: "flask", android: "flask-outline" },
              })
            : null}
          {settingsLink({
            title: t`Advanced`,
            href: "/menu/advanced",
            icon: { ios: "slider.horizontal.3", android: "options-outline" },
          })}
        </SettingsGroup>

        <SettingsGroup>{files.map(settingsLink)}</SettingsGroup>

        <SettingsGroup>
          {changelogUrl ? (
            <SettingsRow
              accessibilityRole="button"
              leading={icon({ ios: "clock.arrow.circlepath", android: "time-outline" })}
              title={t`Changelog`}
              onPress={() => void openExternalUrl(changelogUrl)}
            />
          ) : null}
          {me ? (
            <SettingsRow
              accessibilityRole="button"
              chevron={me.billingEnabled || !feedbackLinks ? "right" : undefined}
              leading={icon({ ios: "bubble.left", android: "chatbubble-ellipses-outline" })}
              title={t`Send feedback`}
              onPress={() => {
                if (me.billingEnabled || !feedbackLinks) {
                  router.push("/feedback");
                  return;
                }
                const { issueUrl, supportEmail: SUPPORT_EMAIL } = feedbackLinks;
                Alert.alert(t`Send feedback`, t`Open a GitHub issue or email ${SUPPORT_EMAIL}.`, [
                  {
                    text: t`Open a GitHub issue`,
                    onPress: () => void openExternalUrl(issueUrl),
                  },
                  {
                    text: t`Email us`,
                    onPress: () => {
                      void openMailto(SUPPORT_EMAIL).then((opened) => {
                        if (!opened) Alert.alert(t`Email us`, SUPPORT_EMAIL);
                      });
                    },
                  },
                  { text: t`Cancel`, style: "cancel" },
                ]);
              }}
            />
          ) : null}
          {selfHosted() ? (
            <>
              <SettingsRow
                accessibilityRole="link"
                title={t`Self-hosting guide`}
                onPress={() => void openExternalUrl(`${SELF_HOST_URL}#configure-and-operate`)}
              />
              {selfHostedSupportOffered() ? (
                <SettingsRow
                  accessibilityRole="button"
                  leading={icon({ ios: "heart", android: "heart-outline" })}
                  title={t`Support privacychad`}
                  onPress={showSelfHostedSupport}
                />
              ) : null}
            </>
          ) : null}
          {writeReviewUrl() ? (
            <SettingsRow
              accessibilityRole="button"
              leading={icon({ ios: "star", android: "star-outline" })}
              title={t`Rate privacychad`}
              onPress={openWriteReview}
            />
          ) : null}
        </SettingsGroup>

        <View style={styles.section}>
          <NativeActionButton
            disabled={signingOut}
            fill
            label={severalAccounts ? t`Sign out of all accounts` : t`Sign out`}
            onPress={() => void handleSignOut()}
            prominence="secondary"
          />
          {signOutError ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {signOutError}
            </Text>
          ) : null}
        </View>

        <View style={styles.about}>
          <AppMark />
          {versionInfo.nativeLabel || updateLabel ? (
            <View
              accessibilityLabel={versionAccessibility}
              accessibilityRole="summary"
              style={styles.versionFooter}
            >
              {versionInfo.nativeLabel ? (
                <Text style={styles.versionLine}>{versionInfo.nativeLabel}</Text>
              ) : null}
              {updateLabel ? <Text style={styles.versionLine}>{updateLabel}</Text> : null}
            </View>
          ) : null}
          {storeUpdateAvailable ? (
            <NativeActionButton
              label={t`Update`}
              onPress={openStoreListing}
              prominence="secondary"
              size="compact"
              style={styles.updateButton}
            />
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function createAccountStyles() {
  return StyleSheet.create({
    ...createSettingsPageStyles(),
    about: {
      alignItems: "center",
      gap: 16,
      paddingTop: 8,
      paddingBottom: 22,
    },
    versionFooter: {
      alignItems: "center",
    },
    updateButton: {
      alignSelf: "center",
    },
    versionLine: {
      color: native.secondaryLabel,
      fontSize: 13,
      textAlign: "center",
    },
  });
}
