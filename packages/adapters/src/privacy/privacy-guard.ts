import type { Api, Context, Model, ModelsSimpleStreamOptions } from "@earendil-works/pi-ai";
import type { AssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";
import type { PrivacySwap } from "@rakazo/contracts";
import { cacheDebug, reportCacheChange } from "./cache-diff.js";
import { privacyFetch, stripFingerprintHeaders } from "./egress-fetch.js";
import type { PiiKind } from "./pii-detect.js";
import type { EntityDetector } from "./pii-model.js";
import { privacyDetector } from "./pii-model.js";
import { privacyMode, pseudonymMapFor } from "./privacy-config.js";
import { authoredTexts, pseudonymizeContext } from "./privacy-context.js";
import { PRIVACY_NOTE } from "./privacy-note.prompt.js";
import type { PrivacyMode, PseudonymMap } from "./pseudonymize.js";
import { restoreStream } from "./restore-stream.js";
import { describeSwaps, showSwaps, swapList } from "./swap-display.js";

/** What left for a provider, without any content: safe for the audit log. */
export interface ModelEgressEvent {
  mode: Exclude<PrivacyMode, "off">;
  provider: string;
  model: string;
  host: string;
  runId?: string;
  /** How many details of each kind were swapped for fakes in this request. */
  swapped: Partial<Record<PiiKind, number>>;
  /** Each detail hidden, with the real value masked: shown only to its owner, never audited. */
  swaps: PrivacySwap[];
  strippedHeaders: number;
}

export interface PrivacyHooks {
  /** The run's known secret values, matched exactly wherever they appear. */
  secrets?: readonly string[];
  /** The chat the run belongs to: its stand-ins stay the same across the chat's runs. */
  chatId?: string;
  onEgress?: (event: ModelEgressEvent) => void;
}

// These Pi adapters reject fetch overrides other than globalThis.fetch.
const APIS_WITHOUT_CUSTOM_FETCH = new Set<string>(["google-generative-ai", "google-vertex"]);

function hostOf(url: string | undefined): string {
  try {
    return url ? new URL(url).host : "";
  } catch {
    return "";
  }
}

/** One model call's privacy guard, or undefined when PRIVACY_GUARD=off. */
export function privacyGuard(
  runId: string | undefined,
  hooks: PrivacyHooks = {},
  detector: EntityDetector | undefined = privacyDetector(),
) {
  const mode = privacyMode();
  if (mode === "off") return undefined;
  const map: PseudonymMap = pseudonymMapFor(runId, mode, Date.now(), hooks.chatId);
  map.setKnownSecrets(hooks.secrets ?? []);
  const counts = new Map<PiiKind, number>();
  const used = new Set<string>();
  const show = showSwaps();

  const report = (model: Model<Api>, host: string, strippedHeaders: number) => {
    // Straight to this terminal, never the logger: log and telemetry sinks must not see it.
    const swaps = swapList(used, map);
    if (show) process.stderr.write(describeSwaps(`${model.provider}/${model.id}`, swaps));
    try {
      hooks.onEgress?.({
        mode,
        provider: model.provider,
        model: model.id,
        host,
        ...(runId ? { runId } : {}),
        swapped: Object.fromEntries(counts),
        swaps,
        strippedHeaders,
      });
    } catch {
      /* The audit trail never blocks a model call. */
    }
  };

  return {
    mode,
    map,
    counts,
    /**
     * The context with details swapped for fakes. The detection model reads only what people
     * wrote, so a page or mail the bot reads keeps its public names (authors, public figures);
     * a name learned from what people wrote is hidden everywhere it recurs, pages included.
     */
    async context(context: Context, modelId = "") {
      if (detector) map.learn(await detector.find(authoredTexts(context)));
      const pseudonymized = pseudonymizeContext(context, map, counts, used);
      // Calls without tools fill in no pages, so they need no explanation.
      const sent =
        pseudonymized.systemPrompt && pseudonymized.tools?.length
          ? { ...pseudonymized, systemPrompt: `${pseudonymized.systemPrompt}\n\n${PRIVACY_NOTE}` }
          : pseudonymized;
      if (cacheDebug())
        reportCacheChange(`${hooks.chatId ?? runId ?? ""}:${modelId}`, context, sent);
      return sent;
    },
    options<T extends ModelsSimpleStreamOptions | undefined>(model: Model<Api>, options: T): T {
      let strippedFromHeaders = 0;
      const callerTransform = options?.transformHeaders;
      const transformHeaders = async (headers: Record<string, string | null>) => {
        const result = stripFingerprintHeaders(
          callerTransform ? await callerTransform(headers) : headers,
        );
        strippedFromHeaders = result.stripped;
        return result.headers;
      };
      if (APIS_WITHOUT_CUSTOM_FETCH.has(model.api)) {
        report(model, hostOf(model.baseUrl), 0);
        return { ...options, transformHeaders } as T;
      }
      return {
        ...options,
        transformHeaders,
        fetch: privacyFetch(options?.fetch ?? globalThis.fetch, ({ host, strippedHeaders }) =>
          report(model, host, strippedHeaders + strippedFromHeaders),
        ),
      } as T;
    },
    // Nothing was swapped in this run, so the reply passes through untouched.
    stream: (stream: AssistantMessageEventStream) =>
      map.longestFake ? restoreStream(stream, map) : stream,
  };
}
