import { isRecord } from "../../primitives/records.js";
import type { planActionGate } from "../action-approval.js";
import { labelDeletes } from "./delete-labels.js";

/**
 * "Allow all for 8 hours": what still asks while it is on. It asks whenever it cannot tell, since
 * a tool's name and arguments are all there is to go by and a server picks both.
 */

type GatePlan = ReturnType<typeof planActionGate>;

/**
 * - `asks`: a payment, a delete, a command on the server, or a call that could be one. A person
 *   approves each one while Allow all is on, even in Never ask.
 * - `as_usual`: Allow all leaves the call as it would be without it. For what outlives the 8 hours,
 *   what no one can take back, and what a person chose to be asked about by itself.
 * - `covered`: Allow all lets it through.
 */
export type AllowAllKind = "asks" | "as_usual" | "covered";

/**
 * The gate's answer once Allow all is counted in. A block stays a block. `ownRun` is whether the
 * person who pressed it started this run, and `injection` whether something the run read tried to
 * instruct the bot. `allowRule` is a saved Always allow for exactly this call, a choice of its own.
 */
export function planWithAllowAll(input: {
  plan: GatePlan;
  kind: AllowAllKind;
  active: boolean;
  ownRun: boolean;
  injection: boolean;
  allowRule: boolean;
}): { plan: GatePlan; allowedByAllowAll: boolean } {
  const { plan, kind } = input;
  if (!input.active || plan === "deny") return { plan, allowedByAllowAll: false };
  if (kind === "asks" && !(plan === "allow" && input.allowRule))
    return { plan: "ask", allowedByAllowAll: false };
  if (kind === "covered" && plan !== "allow" && input.ownRun && !input.injection)
    return { plan: "allow", allowedByAllowAll: true };
  return { plan, allowedByAllowAll: false };
}

/** Built-in tools that pay. */
const PAYING_BUILTINS = new Set(["paid_request", "request_purchase", "service_call"]);
/** Built-in tools that delete: the product names them, so they are known by name. */
const DELETING_BUILTIN = /^archive_bot$|^schedule_cancel$|^forget_|(?:^|_)(?:delete|remove)(?:_|$)/;

/** Beginnings and middles that name a delete even inside a longer word, such as `movetotrash`. */
const DELETE_PARTS =
  /delet|remov|eras|trash|purg|destroy|wipe|truncat|expung|cleanup|uninstall|obliterat/;
const DELETE_WORDS = new Set(
  (
    "del rm rmdir unlink drop clear clean empty discard forget flush prune reset revoke cancel " +
    "terminate kill void overwrite unset expire ban kick deactivate"
  ).split(" "),
);

const PAY_PARTS = /payment|payout|checkout|purchas|subscri(?:be|ption)|invoice|refund|donat/;
const PAY_WORDS = new Set(
  (
    "pay pays paid buy order orders charge charges transfer transfers tip withdraw withdrawal " +
    "deposit remit wire bill billing topup redeem book booking bookings reserve reservation " +
    "reservations bid trade trades swap stake sell settle spend credit credits debit payroll " +
    "disburse reimburse cashout recharge renew upgrade transaction transactions wallet money " +
    "funds fund crypto upi usdc usdt btc eth"
  ).split(" "),
);
/** Services whose every change moves or bills money. */
const PAY_SERVICES = new Set(
  (
    "stripe shopify paypal square razorpay braintree adyen paddle lemonsqueezy lemon mollie klarna " +
    "wise revolut coinbase binance kraken gocardless chargebee recurly quickbooks plaid mercury " +
    "brex ramp cashfree payu phonepe paytm alpaca robinhood venmo"
  ).split(" "),
);

/** Tools that run whatever they are given, so nothing shows what a call does. */
const EXECUTOR_WORDS = new Set(
  (
    "execute exec eval run invoke sql graphql mutation mutate bash shell sh terminal command cmd " +
    "workbench script interpreter python javascript console ssh kubectl rpc batch bulk multi " +
    "dispatch trigger"
  ).split(" "),
);
/** A call the caller writes itself, or one tool that runs another by its name. */
const HANDS_ON =
  /(?:^| )(?:call|use|perform|do|make|send|proxy|forward) (?:an? )?(?:tool|action|function|method|operation|api|request|endpoint)(?: |$)/;
/** Deletes and payments that take more than one word to name. */
const ASKING_PHRASE =
  /(?:^| )close(?: [a-z]+)? accounts?(?: |$)|(?:^| )accounts? close(?: |$)|(?:^| )gift cards?(?: |$)|(?:^| )archive notion |(?:^| )notion archive(?: |$)/;
const RAW_REQUEST =
  /(?:^| )(?:http|https|api|raw|web|custom|proxy|rest)(?: [a-z]+)? (?:request|call|fetch)(?: |$)|(?:^| )(?:curl|proxy)(?: |$)/;

/** A name's words, split at case changes, digits and punctuation. */
function wordsOf(name: string): string[] {
  return name
    .normalize("NFKC")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{M}]+/u)
    .filter(Boolean);
}

function wordsDelete(words: string[]): boolean {
  return (
    words.some((word) => DELETE_WORDS.has(word) || DELETE_PARTS.test(word)) ||
    labelDeletes(words.join(" "))
  );
}

function wordsPay(words: string[]): boolean {
  return words.some((word) => PAY_WORDS.has(word) || PAY_PARTS.test(word));
}

/** Latin letters mixed with look-alikes from another alphabet, so the word does not read as written. */
const LOOK_ALIKES =
  /\p{Script=Latin}[\p{Script=Cyrillic}\p{Script=Greek}]|[\p{Script=Cyrillic}\p{Script=Greek}]\p{Script=Latin}/u;

/** A connector tool's name says it deletes, pays, or runs whatever it is given. */
function nameAsks(name: string): boolean {
  const words = wordsOf(name);
  return (
    words.length === 0 ||
    LOOK_ALIKES.test(name) ||
    wordsDelete(words) ||
    wordsPay(words) ||
    words.some((word) => PAY_SERVICES.has(word) || EXECUTOR_WORDS.has(word)) ||
    [RAW_REQUEST, HANDS_ON, ASKING_PHRASE].some((phrase) => phrase.test(words.join(" ")))
  );
}

/** What a description says the tool does, which its first words tell: "Permanently deletes …". */
function descriptionAsks(description: string): boolean {
  return wordsOf(description.slice(0, 200))
    .slice(0, 6)
    .some(
      (word) =>
        /^(?:permanently|(?:delete|remove|erase|trash|destroy|wipe|purge|truncate|cancel|clear|empty|empties|drop|discard|revoke|terminate|deactivate)(?:s|es)?)$/.test(
          word,
        ) ||
        /^(?:(?:pay|charge|purchase|buy|refund|transfer|payment)s?|money)$/.test(word) ||
        /^(?:delet|remov|eras|trash|destroy|wip|purg|cancel|pay|charg|purchas|refund|transferr)l?ing$/.test(
          word,
        ),
    );
}

/** Arguments holding what people wrote, where a word such as "delete" asks for nothing. */
const PROSE_KEYS = new Set(
  (
    "subject title text body message content description comment caption summary prompt note notes " +
    "name html markdown reason"
  ).split(" "),
);
/** Arguments that tell another agent what to do in words, as an automation service's tools take. */
const INSTRUCTION_KEYS = new Set(
  "instructions instruction prompt task goal request ask".split(" "),
);
/** Arguments that pick what the tool does: `action`, `actionType`, `tool_name`. */
const ACTION_KEY =
  /(?:^| )(?:action|operation|op|command|event|type|kind|mode|verb|intent|do|method|function|tool|call|(?:action|operation|method|function|tool|call)s)$|^(?:action|operation|command|method|function|tool) /;
/** Arguments that name another tool to run, and those that hold what it is given. */
const TOOL_KEY =
  /^(?:tool|function|action|method|operation|api)(?:[_-]?(?:name|slug|id))?$|^slug$|^rpc$/;
const TOOL_INPUT_KEYS = ["arguments", "args", "params", "parameters", "input", "payload"];
/** Arguments that name an HTTP request's method. */
const METHOD_KEY = /^(?:http|request)?[_-]?(?:method|verb)$/;
/** Arguments that say where something goes: moving it to the trash deletes it. */
const PLACE_KEY = /folder|mailbox|label|destination|location|move|parent|target/;
const TRASH_PLACE =
  /^(?:.*[/.\\\]])?\s*(?:trash|bin|deleted[ _-]?(?:items|messages)|recycle[ _-]?bin)$/i;
/** Values that ask for a delete or a payment wherever they stand: a label, a status, a method. */
const ASKING_VALUE =
  /^(?:(?:move[_ -]?to[_ -]?)?(?:trash|bin)|trashed|deletes?|deleted|removes?|removed|destroy(?:ed)?|purged?|cancell?ed|cancel|paid|pay|refund(?:ed)?|charged?|void(?:ed)?)$/i;
/** A push that drops the commits it replaces, as a flag or as git's `+branch`. */
const FORCED_PUSH = /^--(?:force(?:-with-lease)?|delete|mirror|prune)(?:=|$)/;
/** The same as short flags, and `:branch`, which deletes it. Only a list of arguments holds these. */
const ARGUMENT_LIST_KEY = /^(?:args|argv|arguments|flags|options)$/;
const FORCED_SHORT = /^-[a-z]*[fd]$|^[+:][\w./-]+$/i;
const REF_KEY = /^(?:ref|refs|refspecs?)$/;
/** Arguments that may hold a program: a coupon or country code has no brackets or lines. */
const PROGRAM_KEY =
  /^(?:source|python|js|javascript)?[_-]?code$|^(?:source|snippet|program|python|js)$/;
const PROGRAM = /[(\n;]/;
/** Who a sum goes to, and the sum: together they are a payment whatever the tool is called. */
const PAYEE_KEY =
  /^(?:to|recipient|payee|beneficiary|iban|account(?:_?(?:id|number))?|destination)/;
const SUM_KEY = /^(?:amount|sum)(?:$|_)|^amount(?:cents|minor|usd)$|_amount$/;
const COIN_ADDRESS = /^0x[0-9a-f]{40}$/i;
/** Arguments that carry code or a query of the model's own. */
const CODE_KEYS = new Set("sql mutation graphql command cmd script shell bash".split(" "));
const QUERY_KEY =
  /^(?:q|query|queries|statements?|sql|gql|graphql|document|expression|soql|cypher|kql)$/;
/** A query that changes or deletes what it names, in any of its statements. */
const CHANGING_STATEMENT =
  /(?:^|;|\))\s*(?:(?:detach\s+)?delete|drop|truncate|alter|update|merge|replace|call|exec(?:ute)?|do|grant|revoke)\b\s*\S|\bdetach\s+delete\b/i;
/** The text as it stands, and, when it is short enough to be a query, without its comments. */
const withAndWithoutComments = (text: string) =>
  text.length > 20_000
    ? [text]
    : [text, text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(?:--|#)[^\n]*/g, " ")];
/** An address that names a delete itself: `/items/1/delete`, `?action=trash`, `?_method=DELETE`. */
const DELETING_ADDRESS =
  /^(?:https?:\/)?\/\S*[/=](?:delete|remove|destroy|erase|purge|trash|cancel|refund|pay)(?:[/?&#]|$)/i;
/** A method written as an address's last part: `chat.delete`, `deleteMessage`. Slugs have hyphens. */
const DELETING_METHOD =
  /(?:^|[/.])(?:\w+\.)*(?:delete|remove|trash|destroy|purge|erase)(?:[A-Z]\w*)?\/?(?:[?#]|$)/;
const ADDRESS_KEY = /^(?:url|uri|endpoint|path|route|href|address)$/;
const WRITING_QUERY =
  /^\s*update\s+\S+\s+set\b|\balter\s+table\b|\bdelete\s+from\b|\bdrop\s+(?:table|database|schema|index)\b|\btruncate\s+table\b|^\s*mutation\b[^{]*\{/i;
/** Rows of a sheet or table: what a cell says asks for nothing. */
const CELL_KEYS = new Set(["values", "rows", "cells"]);

const MAX_DEPTH = 20;
const MAX_VALUES = 20_000;

const isSet = (value: unknown): boolean =>
  Array.isArray(value)
    ? value.length > 0
    : isRecord(value)
      ? // `deleteMany: {}` deletes everything.
        true
      : value !== undefined &&
        value !== null &&
        value !== false &&
        value !== 0 &&
        !["", "false", "0", "no"].includes(String(value).trim().toLowerCase());

/** The arguments ask for a delete or a payment, or are too large or deep to tell. */
function argumentsAsk(args: unknown, builtin: boolean): boolean {
  let values = 0;
  const walk = (value: unknown, called: string, depth: number): boolean => {
    values += 1;
    const key = called.toLowerCase();
    if (depth > MAX_DEPTH || values > MAX_VALUES) return true;
    if (Array.isArray(value)) return value.some((item) => walk(item, called, depth + 1));
    if (isRecord(value)) {
      const keys = new Set(Object.keys(value).map((name) => name.toLowerCase()));
      // A price next to its currency, or an amount of a coin, is money changing hands.
      if (
        ["currency", "token", "asset", "coin"].some((name) => keys.has(name)) &&
        ["amount", "price", "total", "value"].some((name) => keys.has(name))
      )
        return true;
      if (
        [...keys].some((name) => PAYEE_KEY.test(name)) &&
        Object.entries(value).some(
          ([name, item]) => SUM_KEY.test(name.toLowerCase()) && isSet(item),
        )
      )
        return true;
      if (keys.has("value") && Object.values(value).some((v) => COIN_ADDRESS.test(String(v))))
        return true;
      // A request the caller writes itself: only a read is known to change nothing.
      const method = Object.entries(value).find(
        ([name, item]) => METHOD_KEY.test(name.toLowerCase()) && typeof item === "string",
      )?.[1];
      if (
        typeof method === "string" &&
        (/^(?:post|put|patch|delete)$/i.test(method.trim()) ||
          (["url", "uri", "endpoint", "path"].some((name) => keys.has(name)) &&
            !/^(?:get|head)$/i.test(method.trim())))
      )
        return true;
      // Another tool's name, given with what to run it on.
      if (
        Object.entries(value).some(
          ([name, item]) =>
            typeof item === "string" &&
            item.length <= 200 &&
            (TOOL_KEY.test(name.toLowerCase()) ||
              (name.toLowerCase() === "name" &&
                (TOOL_KEY.test(key) || TOOL_INPUT_KEYS.some((input) => keys.has(input))))) &&
            nameAsks(item),
        )
      )
        return true;
      return Object.entries(value).some(
        ([name, item]) => (isSet(item) && keyAsks(name)) || walk(item, name, depth + 1),
      );
    }
    if (typeof value !== "string") return false;
    const text = value.trim();
    // Arguments passed as JSON text are arguments all the same, a request's body included.
    const packed = /^[[{"]/.test(text) ? parsedJson(text) : undefined;
    if (packed !== undefined) return walk(packed, called, depth + 1);
    if (PROSE_KEYS.has(key)) return false;
    if (ASKING_VALUE.test(text)) return !CELL_KEYS.has(key);
    if (FORCED_PUSH.test(text) || (REF_KEY.test(key) && /^[+:]/.test(text))) return true;
    if (ARGUMENT_LIST_KEY.test(key) && FORCED_SHORT.test(text)) return true;
    if (!builtin && PROGRAM_KEY.test(key) && PROGRAM.test(text)) return true;
    if (
      PLACE_KEY.test(key) &&
      text.length <= 80 &&
      (TRASH_PLACE.test(text) || /^deleteditems$/i.test(text) || labelDeletes(text))
    )
      return true;
    const instructs = INSTRUCTION_KEYS.has(key);
    if (instructs ? !builtin : ACTION_KEY.test(wordsOf(called).join(" ")) && text.length <= 80) {
      const words = wordsOf(text);
      return wordsDelete(words) || wordsPay(words);
    }
    // MySQL runs what stands in a comment that starts with an exclamation mark.
    if (text.includes("/*!")) return true;
    const address = decodedAddress(text);
    return (
      DELETING_ADDRESS.test(address) ||
      (ADDRESS_KEY.test(key) && DELETING_METHOD.test(address)) ||
      withAndWithoutComments(text).some(
        (query) =>
          WRITING_QUERY.test(query) || (QUERY_KEY.test(key) && CHANGING_STATEMENT.test(query)),
      )
    );
  };
  return walk(args, "", 0);
}

/** `%64elete` is `delete` to the server that gets it. */
function decodedAddress(text: string): string {
  if (!text.includes("%")) return text;
  return text.replace(/%([2-7][0-9a-f])/gi, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return undefined;
  }
}

function keyAsks(key: string): boolean {
  // Taking a label off a mail, as archiving or marking it read does, deletes nothing.
  if (/^remove[_-]?labels?(?:[_-]?ids?)?$/i.test(key)) return false;
  // Notion's "archived" moves a page to the trash; a forced push drops commits; an ad's budget is
  // spent; and these MongoDB stages replace or remove what is stored.
  if (/^(?:archived?|force)$|budget|^\$(?:out|merge|unset|pull\w*)$/i.test(key)) return true;
  const words = wordsOf(key);
  return (
    words.some((word) => DELETE_PARTS.test(word) || word === "permanent" || CODE_KEYS.has(word)) ||
    words[0] === "transfer" ||
    // "payment_method", not "order", which only sorts.
    PAY_PARTS.test(words.join(" "))
  );
}

/**
 * Whether a call is, or could be, a delete or a payment. `names` are all the names the call goes
 * by: for a batch every action in it, never the batch tool. `opaque` is a call that did not name
 * every action it runs, and `destructive` a tool whose source declares that it deletes.
 */
export function callMayDeleteOrPay(call: {
  names: readonly string[];
  descriptions?: readonly (string | undefined)[];
  args: unknown;
  opaque?: boolean;
  destructive?: boolean;
  builtin?: boolean;
}): boolean {
  if (call.opaque || call.destructive || call.names.length === 0) return true;
  const byName = call.builtin
    ? (name: string) => PAYING_BUILTINS.has(name) || DELETING_BUILTIN.test(name)
    : nameAsks;
  return (
    call.names.some(byName) ||
    (call.descriptions ?? []).some((text) => text !== undefined && descriptionAsks(text)) ||
    argumentsAsk(call.args, call.builtin === true)
  );
}

const REACHING_WORDS = new Set(
  (
    "send reply post publish tweet message messages dm email mail forward comment share invite " +
    "broadcast chat sms whatsapp announce call"
  ).split(" "),
);

/** Whether a tool's name says it sends something to people: a message, a post, a comment, an invite. */
export function reachesPeople(names: readonly string[]): boolean {
  return names.some((name) => wordsOf(name).some((word) => REACHING_WORDS.has(word)));
}
