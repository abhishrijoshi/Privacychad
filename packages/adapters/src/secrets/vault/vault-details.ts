import type { SecretStore } from "@rakazo/adapter-kit";
import type { MyDetailsField } from "@rakazo/contracts";
import {
  decodeContactSecret,
  isMyDetails,
  MY_DETAILS_FIELDS,
  MY_DETAILS_NAME,
  MY_DETAILS_SITE_LIMIT,
  myDetailsValues,
  OneTimeCodeTarget,
} from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import type { FleetCardSummary } from "../../approvals/approval-ask.js";
import type { BotSecretScope, VaultItemUse } from "./vault-access.js";
import { lockVault, usableVaultFields } from "./vault-access.js";
import { DETAILS_NOT_ALLOWED, detailsMissing, NO_DETAILS } from "./vault-details.prompt.js";
import { openVaultValue } from "./vault-values.js";

/**
 * The owner's own details one browser_act call types on one site: carried in the persisted request
 * by field name, never value, so a replay types exactly those fields on exactly that site.
 * `remembered` is a use the owner allowed before, which did not ask.
 */
export type VaultDetailsUse = {
  kind: "details";
  site: string;
  fields: MyDetailsField[];
  remembered?: true;
};

const isField = (value: unknown): value is MyDetailsField =>
  (MY_DETAILS_FIELDS as readonly unknown[]).includes(value);

/** A details use as the persisted request holds it, or nothing when it is not one. */
export function vaultDetailsUseOf(value: unknown): VaultDetailsUse | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { kind, site, fields, remembered } = value as Record<string, unknown>;
  if (
    kind !== "details" ||
    !OneTimeCodeTarget.safeParse({ origin: site }).success ||
    !Array.isArray(fields) ||
    !fields.every(isField)
  )
    return undefined;
  return {
    kind,
    site: new URL(site as string).origin,
    fields,
    ...(remembered === true ? { remembered } : {}),
  };
}

/** Each of the owner's details a browser_act call types, once and in their usual order. */
export function requestedDetails(actions: unknown): MyDetailsField[] {
  const asked = new Set(
    (Array.isArray(actions) ? actions : []).flatMap((step) =>
      step?.kind === "fill_details" ? [step.field] : [],
    ),
  );
  return MY_DETAILS_FIELDS.filter((field) => asked.has(field));
}

const FIELD_WORDS: Record<MyDetailsField, string> = {
  name: "name",
  first_name: "first name",
  last_name: "last name",
  email: "email",
  phone: "phone",
  line1: "address",
  line2: "address line 2",
  city: "city",
  region: "state",
  postal_code: "postal code",
  country: "country",
};

/**
 * Sites whose one address serves forms or booking pages that anyone can make, so allowing one form says nothing of
 * the next: these ask every time.
 */
const FORM_HOSTS = new Set([
  "airtable.com",
  "app.smartsheet.com",
  "cal.com",
  "calendly.com",
  "docs.google.com",
  "form.jotform.com",
  "form.typeform.com",
  "forms.clickup.com",
  "forms.cloud.microsoft",
  "forms.fillout.com",
  "forms.microsoft.com",
  "forms.monday.com",
  "forms.office.com",
  "lu.ma",
  "luma.com",
  "sites.google.com",
  "script.google.com",
  "tally.so",
  "www.cognitoforms.com",
  "www.jotform.com",
  "www.surveymonkey.com",
]);
// Zoho has one forms address in each of its regions.
const ZOHO_FORMS = /^(?:forms|survey)\.(?:zohopublic|zoho)\./;

/** Whether an answer for this site may stand for its later forms. */
export function detailsSiteMayStand(site: string): boolean {
  // A trailing dot names the same host.
  const hostname = new URL(site).hostname.replace(/\.$/, "");
  return !FORM_HOSTS.has(hostname) && !ZOHO_FORMS.test(hostname);
}

/** The approval card for typing the owner's details on a site: which ones and where, never a value. */
export function detailsUseSummary(use: VaultDetailsUse, steered = false): FleetCardSummary {
  const { host } = new URL(use.site);
  return {
    onceOnly: true,
    title: `Type your details on ${host}?`,
    lines: [
      ...(steered ? ["Something your agent read here tried to give it orders."] : []),
      `This form gets your ${use.fields.map((field) => FIELD_WORDS[field]).join(", ")}.`,
      // An answer given under suspicion, or where anyone can make a form, is for this form alone.
      ...(steered || !detailsSiteMayStand(use.site)
        ? []
        : [`After this, any of My details can go into forms on ${host} unasked.`]),
    ],
  };
}

async function findDetails(prisma: PrismaClient, scope: BotSecretScope) {
  const row = await prisma.vaultCredential.findFirst({
    where: { ...(await usableVaultFields(prisma, scope)), name: MY_DETAILS_NAME },
  });
  return row && isMyDetails(row) ? row : undefined;
}

type SavedDetails = {
  row: { id: string; name: string; spaceId: string | null };
  values: ReturnType<typeof myDetailsValues>;
  sites: string[];
};

/** What is saved and where it may go unasked, or why nothing can be typed. */
export async function readDetails(
  prisma: PrismaClient,
  secretStore: Pick<SecretStore, "load">,
  scope: BotSecretScope,
): Promise<SavedDetails | { error: string }> {
  const row = await findDetails(prisma, scope);
  if (!row) return { error: NO_DETAILS };
  const values = myDetailsValues(
    decodeContactSecret(await openVaultValue(prisma, secretStore, row)),
  );
  return { row, values, sites: row.alsoOn ?? [] };
}

/** The owner allowed their details on this site, so its next form does not ask. */
export async function rememberDetailsSite(
  prisma: PrismaClient,
  scope: BotSecretScope,
  site: string,
) {
  await prisma.$transaction(async (tx) => {
    await lockVault(tx, scope);
    const row = await findDetails(tx as PrismaClient, scope);
    const sites = row?.alsoOn ?? [];
    if (!row || sites.includes(site)) return;
    await tx.vaultCredential.update({
      where: { id: row.id },
      data: { alsoOn: [...sites, site].slice(-MY_DETAILS_SITE_LIMIT) },
    });
  });
}

/**
 * One of the owner's details for a page fill. The caller passes the returned origin to the page
 * browser, which refuses to fill unless the page is still on it.
 */
export function detailsFill(
  details: SavedDetails | { error: string },
  /** What this call may type, from the request that was checked or approved. */
  use: VaultDetailsUse | undefined,
  field: MyDetailsField,
): { text: string; origin: string; used: VaultItemUse } | { error: string } {
  if (!use?.fields.includes(field)) return { error: DETAILS_NOT_ALLOWED };
  if ("error" in details) return { error: details.error };
  const text = details.values[field];
  if (!text) return { error: detailsMissing([field]) };
  const { id, name, spaceId } = details.row;
  return { text, origin: use.site, used: { id, name, spaceId, kind: "contact" } };
}
