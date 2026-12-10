import type { AdapterContext } from "@rakazo/adapter-kit";
import { recordAuditEvent } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { ModelEgressEvent } from "./privacy-guard.js";

/** Records each request sent to a model provider in the space's audit log: where, and how much was hidden. */
export function auditModelEgress(
  event: ModelEgressEvent,
  context: Partial<AdapterContext> | undefined,
  record: typeof recordAuditEvent = recordAuditEvent,
): void {
  if (!context?.spaceId) return;
  // One key for the per-kind counts: the audit store drops keys named after content, such as
  // "email" or "secret", so a key per kind would lose those counts.
  const kinds = Object.entries(event.swapped)
    .filter(([, count]) => count)
    .map(([kind, count]) => `${count} ${kind}`)
    .join(", ");
  void bestEffort(
    "record model egress",
    record({
      action: "model.request",
      actor: context.botId ? { type: "bot", id: context.botId, label: "Bot" } : { type: "system" },
      spaceId: context.spaceId,
      target: { type: "model_provider", id: event.provider, label: event.host || event.provider },
      outcome: "success",
      runId: event.runId ?? context.runId ?? null,
      metadata: {
        provider: event.provider,
        model: event.model,
        host: event.host,
        privacy_mode: event.mode,
        stripped_headers: event.strippedHeaders,
        swapped_total: Object.values(event.swapped).reduce((sum, count) => sum + (count ?? 0), 0),
        swapped_kinds: kinds || null,
      },
    }),
  );
}
