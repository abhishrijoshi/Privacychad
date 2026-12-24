import { describe, expect, it } from "vitest";
import { callMayDeleteOrPay } from "./allow-all.js";

const asks = (name: string, args: unknown, description?: string) =>
  callMayDeleteOrPay({ names: [name], descriptions: [description], args });

describe("deletes and payments that do not name themselves", () => {
  it.each<[string, unknown, string?]>([
    // Moves to the trash.
    ["NOTION_UPDATE_PAGE", { page_id: "1", archived: true }],
    ["NOTION_ARCHIVE_NOTION_PAGE", { page_id: "1" }],
    ["OUTLOOK_MOVE_MESSAGE", { message_id: "1", destination_id: "deleteditems" }],
    ["mail_move", { id: "1", mailbox: "[Gmail]/Trash" }],
    ["mail_move", { id: "1", folder: "Papierkorb" }],
    // One tool that runs another.
    ["call_tool", { name: "gmail_delete_thread", arguments: { id: 1 } }],
    ["gateway", { tool_name: "delete_page", params: {} }],
    ["gateway", { name: "delete_page", params: {} }],
    ["gateway", { function: { name: "drop_all", arguments: "{}" } }],
    // Requests the caller writes.
    ["gateway", { METHOD: "POST", url: "https://example.com/y" }],
    ["gateway", { request_method: "PUT", route: "/v1/x" }],
    ["make_request", { url: "https://example.com/y", body: { a: 1 } }],
    ["messages_modify", { body: '{"action":"delete"}' }],
    // Queries.
    ["query", { query: "DELETE users WHERE id=1" }],
    ["query", { q: "DELETE/**/FROM x" }],
    ["query", { q: "SELECT 1; drop view x" }],
    ["query", { q: "SELECT 1 /*! ; DROP TABLE x */" }],
    ["query", { query: "alter table x drop column y" }],
    ["graph", { query: "# c\nmutation { deleteUser(id: 1) { id } }" }],
    ["aggregate", { pipeline: [{ $out: "users" }] }],
    // Payments and closed accounts.
    ["send_usdc", { to: "0x1", value: "5" }],
    ["create_campaign", { daily_budget: 5000 }],
    ["send_gift_card", { to: "x" }],
    ["account_close", { id: 1 }],
    ["github_update_ref", { ref: "heads/main", sha: "1", force: true }],
    ["git_push", { args: ["origin", "--force"] }],
    ["git_push", { refspec: "+main:main" }],
    ["send", { token: "USDT", amount: "1" }],
    ["gmail_\uff44\uff45lete_thread", { id: 1 }],
    ["gmail_d\u0435lete_thread", { id: 1 }],
    ["pages_update", { payload: JSON.stringify(JSON.stringify({ archived: true })) }],
    ["git_push", { args: ["origin", "-f"] }],
    ["git_push", { args: ["origin", "--delete", "main"] }],
    ["git_push", { refspec: ":main" }],
    ["gateway", { call: "gmail_delete_thread" }],
    ["gateway", { tools: ["GMAIL_DELETE_THREAD"] }],
    ["gateway", { url: "https://example.com/items/1/%64elete" }],
    ["gateway", { url: "https://example.com/api/chat.delete?ts=1" }],
    ["gateway", { endpoint: "deleteMessage" }],
    ["records", { where: { deleteMany: {} } }],
    ["records", { input: "UPDATE users SET a = null" }],
    ["send", { iban: "DE00", amount: 50 }],
    ["send", { to: `0x${"a".repeat(40)}`, value: "0x1" }],
    ["drive_share", { transferOwnership: true }],
    ["runner", { code: "files.delete('x')" }],
    ["tidy", {}, "[Beta] Deleting records"],
    ["tidy", {}, "Sends money to a contact"],
    ["tidy", {}, "Use this tool to clear a table"],
  ])("%s %j asks", (name, args, description) => {
    expect(asks(name, args, description)).toBe(true);
  });

  it.each<[string, unknown]>([
    ["slack_send_message", { channel: "C1", text: "please delete it and pay me" }],
    ["gmail_send_email", { to: "a@example.com", subject: "Refund", body: "I will pay" }],
    ["GMAIL_MODIFY_THREAD_LABELS", { thread_id: "1", removeLabelIds: ["INBOX", "UNREAD"] }],
    ["create_document", { title: "x", content: "[1] delete from x" }],
    ["linear_create_issue", { title: "Delete", type: "Bug", labels: ["bug"], target: "v2" }],
    ["create_event", { reminders: { overrides: [{ method: "email", minutes: 10 }] } }],
    ["create_pull_request", { title: "x", base: "main", head: "y" }],
    ["git_push", { ref: "main", args: ["origin", "main"] }],
    ["sheets_append_row", { values: [["paid", "5"]] }],
    ["fetch_page", { url: "https://example.com/blog/how-to-delete-files" }],
    ["fetch_page", { url: "https://example.com/a%20b?q=50%25" }],
    ["join_event", { code: "SAVE-10", destination: "Pune" }],
    ["\u043d\u0430\u0439\u0442\u0438", { path: "notes/today.md", args: ["-n", "5"] }],
  ])("%s %j goes ahead", (name, args) => {
    expect(asks(name, args)).toBe(false);
  });
});
