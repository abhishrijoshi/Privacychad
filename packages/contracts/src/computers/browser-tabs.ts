import * as z from "zod";
import { Id } from "../ids.js";

/** Chromium's own id for an open tab. */
export const BrowserTabIdSchema = z.string().regex(/^[0-9A-Fa-f]{8,64}$/);

/**
 * One tab in a bot's browser. A tab carries its site but never its address, which can hold a sign-in
 * code or a private link. Both come from the page, so clients show them as plain text.
 */
const BotBrowserTabSchema = z.object({
  /** Only an open tab has one; a tab its bot last left open cannot be pictured or opened. */
  id: BrowserTabIdSchema.nullable(),
  title: z.string().max(160),
  site: z.string().max(253),
});
export type BotBrowserTab = z.infer<typeof BotBrowserTabSchema>;

/** A bot's browser as the All browsers page lists it. */
export const BotBrowserSchema = z.object({
  botId: Id,
  /** The browser is running now. Otherwise `tabs` are the ones its bot last left open. */
  open: z.boolean(),
  /**
   * Its tabs could not be read, which is not the same as having none: `busy` may pass, and
   * `old_computer` needs the computer to start again on the newer image.
   */
  unread: z.enum(["busy", "old_computer"]).optional(),
  /** The tab in front first. */
  tabs: z.array(BotBrowserTabSchema).max(40),
});
export type BotBrowser = z.infer<typeof BotBrowserSchema>;
