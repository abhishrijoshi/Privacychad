import { describe, expect, it } from "vitest";
import { callMayDeleteOrPay, planWithAllowAll } from "./allow-all.js";
import { labelDeletes } from "./delete-labels.js";

const asks = (name: string, args: unknown = {}, more: object = {}) =>
  callMayDeleteOrPay({ names: [name], args, ...more });

describe("what still asks while Allow all is on", () => {
  it.each([
    "GMAIL_SEND_EMAIL",
    "GMAIL_REPLY_TO_THREAD",
    "GMAIL_CREATE_EMAIL_DRAFT",
    "SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL",
    "GOOGLECALENDAR_CREATE_EVENT",
    "GOOGLESHEETS_UPDATE_VALUES",
    "linear__create_issue",
    "GITHUB_CREATE_AN_ISSUE_COMMENT",
    "notion__update_page",
    "slack__archive_channel",
  ])("lets %s through", (name) => {
    expect(
      asks(name, { channel: "general", text: "Please delete the old draft and pay Ana" }),
    ).toBe(false);
  });

  it.each([
    "GMAIL_DELETE_MESSAGE",
    "GMAIL_MOVE_TO_TRASH",
    "gmail__batchDeleteMessages",
    "movetotrash",
    "DELETEALLROWS",
    "files.rm",
    "drive__emptyTrash",
    "purge_queue",
    "calendar__cancelEvent",
    "sheets__clear_values",
    "github__dropBranch",
    "s3_truncate",
    "notion__archive_page",
    "correo__eliminar_mensaje",
    "メール_削除",
  ])("asks for the delete %s", (name) => {
    expect(asks(name)).toBe(true);
  });

  it.each([
    "SHOPIFY_UPDATE_CUSTOMER",
    "stripe__update_customer",
    "bank__sendTransfer",
    "store__place_order",
    "travel__bookFlight",
    "createPaymentLink",
    "refund_customer",
    "wallet_send",
  ])("asks for the payment %s", (name) => {
    expect(asks(name)).toBe(true);
  });

  it.each([
    "run_code",
    "COMPOSIO_REMOTE_WORKBENCH",
    "COMPOSIO_REMOTE_BASH_TOOL",
    "COMPOSIO_MULTI_EXECUTE_TOOL",
    "postgres__execute_sql",
    "db__sql",
    "GITHUB_GRAPHQL",
    "http_request",
    "zapier__raw_request",
    "zapier__api_request_beta",
    "webhooks_custom_request",
    "123",
  ])("asks for the generic tool %s, whose name says nothing", (name) => {
    expect(asks(name)).toBe(true);
  });

  it.each([
    ["an action", { action: "delete", id: "1" }],
    ["an action in camel case", { operationType: "removeItem" }],
    ["a tool named in the arguments", { tool_name: "GMAIL_TRASH_MESSAGE" }],
    ["a nested operation", { requests: [{ deleteDimension: { range: {} } }] }],
    ["a label", { id: "1", addLabelIds: ["TRASH"] }],
    ["a folder", { id: "1", destinationId: "deleteditems" }],
    ["a status", { id: "1", status: "deleted" }],
    ["a flag", { id: "1", in_trash: true }],
    ["packed JSON", { payload: '{"op":"destroy"}' }],
    ["packed JSON in a body", { body: '{"action":"delete"}' }],
    ["a query", { query: "DELETE FROM users" }],
    ["a query with a comment", { statement: "delete/**/from users" }],
    ["a query that writes", { query: "with gone as (select 1) update users set a = 1" }],
    ["a statement after what only looks like a comment", { query: "select 1 # 2; delete from t" }],
    ["SQL of its own", { sql: "select 1" }],
    ["an HTTP method", { url: "https://api.example.test/x", method: "PUT" }],
    ["an HTTP delete", { method: "DELETE" }],
    ["an overridden method", { headers: { "X-HTTP-Method-Override": "DELETE" } }],
    ["an address that deletes", { url: "https://api.example.test/items/7/delete?ok=1" }],
    ["an address with a method", { path: "/items/7?_method=delete" }],
    ["an amount of money", { amount: 5, currency: "INR", to: "Ana" }],
    ["a payment method", { payment_method: "pm_1" }],
    ["orders to another agent", { instructions: "Find old mail and delete it" }],
  ])("asks for a delete or payment hidden in the arguments: %s", (_what, args) => {
    expect(asks("records__update_item", args)).toBe(true);
  });

  it.each([
    ["a message that mentions one", { subject: "Delete my account", body: "please pay" }],
    ["a sheet's cells", { values: [["deleted", "paid"]] }],
    ["false flags", { in_trash: false, permanent: "no", delete_after: null }],
    ["a read of an address", { url: "https://example.test/how-to-delete-mail", method: "GET" }],
    ["a label taken off", { id: "1", removeLabelIds: ["INBOX", "UNREAD"] }],
    ["a sort order", { orderBy: "createdAt", order: "desc" }],
  ])("does not ask for %s", (_what, args) => {
    expect(asks("records__update_item", args)).toBe(false);
  });

  it("asks when it cannot see everything: too deep, no name, or an action left out", () => {
    let deep: unknown = "x";
    for (let i = 0; i < 40; i += 1) deep = { a: deep };
    expect(asks("records__update_item", deep)).toBe(true);
    expect(callMayDeleteOrPay({ names: [], args: {} })).toBe(true);
    expect(asks("GMAIL_SEND_EMAIL", {}, { opaque: true })).toBe(true);
  });

  it("asks for one delete anywhere in a batch, and for what the source declares deletes", () => {
    const batch = (names: string[]) => callMayDeleteOrPay({ names, args: {} });
    expect(batch(["GMAIL_SEND_EMAIL", "SLACK_POST_MESSAGE"])).toBe(false);
    expect(batch(["GMAIL_SEND_EMAIL", "GMAIL_DELETE_THREAD"])).toBe(true);
    expect(asks("records__tidy", {}, { destructive: true })).toBe(true);
    expect(asks("records__tidy", {}, { descriptions: ["Permanently deletes old rows"] })).toBe(
      true,
    );
    expect(asks("records__tidy", {}, { descriptions: ["This will remove a record"] })).toBe(true);
    expect(asks("records__tidy", {}, { descriptions: ["Sorts rows"] })).toBe(false);
  });

  it("knows the built-in tools by name", () => {
    const builtin = { builtin: true };
    for (const name of [
      "forget_memory",
      "forget_secret",
      "archive_bot",
      "delete_bot",
      "delete_email",
      "delete_shared_memory",
      "remove_mcp_server",
      "skill_delete",
      "schedule_cancel",
      "paid_request",
      "request_purchase",
      "service_call",
    ])
      expect(asks(name, {}, builtin), name).toBe(true);
    for (const name of ["send_email", "create_calendar_event", "generate_image", "create_space"])
      expect(asks(name, { prompt: "Remove the background" }, builtin), name).toBe(false);
    // Sending a saved secret with a request that changes something.
    const url = "https://api.example.test/x";
    expect(asks("secret_request", { url, method: "DELETE" }, builtin)).toBe(true);
    expect(asks("secret_request", { url, method: "POST" }, builtin)).toBe(true);
    expect(asks("secret_request", { url, method: "GET" }, builtin)).toBe(false);
  });
});

describe("the plan once Allow all is counted in", () => {
  const plan = (input: Partial<Parameters<typeof planWithAllowAll>[0]>) =>
    planWithAllowAll({
      plan: "ask",
      kind: "covered",
      active: true,
      ownRun: true,
      injection: false,
      allowRule: false,
      ...input,
    });

  it("lets a covered call through, whether it would ask or be judged", () => {
    for (const usual of ["ask", "judge"] as const)
      expect(plan({ plan: usual })).toEqual({ plan: "allow", allowedByAllowAll: true });
  });

  it("changes nothing while it is off, for another's run, or after an injection", () => {
    for (const usual of ["ask", "judge", "allow", "deny"] as const)
      for (const off of [{ active: false }, { ownRun: false }, { injection: true }])
        expect(plan({ plan: usual, ...off })).toEqual({ plan: usual, allowedByAllowAll: false });
  });

  it("never opens a block", () => {
    for (const kind of ["asks", "as_usual", "covered"] as const)
      expect(plan({ plan: "deny", kind })).toEqual({ plan: "deny", allowedByAllowAll: false });
  });

  it("asks for a payment, a delete and a server command even where nothing else would", () => {
    for (const usual of ["ask", "judge", "allow"] as const)
      expect(plan({ plan: usual, kind: "asks" }).plan).toBe("ask");
    // Only a saved Always allow for exactly that call keeps its say.
    expect(plan({ plan: "allow", kind: "asks", allowRule: true }).plan).toBe("allow");
    expect(plan({ plan: "judge", kind: "asks", allowRule: true }).plan).toBe("ask");
  });

  it("leaves what outlives it alone", () => {
    for (const usual of ["ask", "judge", "allow"] as const)
      expect(plan({ plan: usual, kind: "as_usual" })).toEqual({
        plan: usual,
        allowedByAllowAll: false,
      });
  });
});

describe("a page control that says it deletes", () => {
  it.each([
    "Delete",
    "🗑 Delete forever",
    "Remove photo",
    "Move to Trash",
    "Empty bin",
    "Clear all",
    "Discard draft",
    "Löschen",
    "In den Papierkorb verschieben",
    "Verwijderen",
    "Eliminar",
    "Borrar todo",
    "Excluir",
    "Apagar",
    "Supprimer",
    "Mettre à la corbeille",
    "Sposta nel cestino",
    "Usuń",
    "Удалить",
    "Видалити",
    "Sil",
    "SİL",
    "Hapus",
    "Xóa",
    "ลบ",
    "削除",
    "삭제",
    "删除",
    "刪除",
    "हटाएं",
    "حذف",
    "מחיקה",
  ])("finds %s", (label) => {
    expect(labelDeletes(label)).toBe(true);
  });

  it.each([
    "",
    "Send",
    "Archive",
    "Cancel",
    "Clear search",
    "Add to bin",
    "Deleted items",
    "Recently deleted",
    "Remove from cart",
    "Remove filter",
    "Silver plan",
    "Ana — Can you delete the old photos before Friday? I need the space for the new ones",
  ])("leaves %j alone", (label) => {
    expect(labelDeletes(label)).toBe(false);
  });
});
