import {
  HUMAN_CHECK_HEADER,
  HUMAN_CHECK_PATH,
  humanCheckUrl,
  parseHumanCheckMessage,
} from "@rakazo/contracts";
import { HumanCheckTokens } from "@rakazo/core";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import { serverHeaders } from "../api/server-headers";
import { getActiveUiLocale } from "../i18n/i18n";
import { useResolvedAppearance } from "../native/native";

/** Room for the check's box, when it shows one. */
const HEIGHT = 65;

/**
 * The server's human check for new accounts, in a web view. `view` goes in the form: it stays out
 * of sight unless the check wants a tap. `headers` waits for a pass, or answers null without one.
 *
 * With `ahead` the check runs while the form is filled in; otherwise it loads when first asked for.
 */
export function useHumanCheck(apiBase: string, enabled: boolean, ahead: boolean) {
  const appearance = useResolvedAppearance();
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

  async function headers(): Promise<Record<string, string> | null> {
    if (!enabled) return {};
    setAsked(true);
    const token = await tokens.take();
    return token ? { [HUMAN_CHECK_HEADER]: token } : null;
  }

  const failed = () => tokens.receive({ source: "human-check", state: "failed" });
  const uri = humanCheckUrl(apiBase, appearance, getActiveUiLocale());
  const view =
    enabled && (ahead || asked) ? (
      <View
        style={{ height: shown ? HEIGHT : 0, marginTop: shown ? 12 : 0 }}
        pointerEvents={shown ? "auto" : "none"}
        accessibilityElementsHidden={!shown}
        importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
      >
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            height: HEIGHT,
            opacity: shown ? 1 : 0,
          }}
        >
          <WebView
            key={`${apiBase}:${load}`}
            source={{ uri, headers: serverHeaders(apiBase) }}
            style={{ flex: 1, backgroundColor: "transparent" }}
            scrollEnabled={false}
            onMessage={(event) => {
              const message = parseHumanCheckMessage(event.nativeEvent.data);
              if (!message) return;
              setShown(message.state === "shown");
              tokens.receive(message);
            }}
            onError={failed}
            onHttpError={failed}
            onRenderProcessGone={failed}
            onContentProcessDidTerminate={failed}
            javaScriptEnabled
            domStorageEnabled
            allowFileAccess={false}
            setSupportMultipleWindows={false}
            allowsLinkPreview={false}
            mixedContentMode="never"
            // The page itself stays put; only the check's own frames load inside it.
            originWhitelist={["*"]}
            onShouldStartLoadWithRequest={({ url, isTopFrame }) =>
              isTopFrame === false || url.startsWith(`${apiBase}${HUMAN_CHECK_PATH}?`)
            }
          />
        </View>
      </View>
    ) : null;
  return { view, headers };
}
