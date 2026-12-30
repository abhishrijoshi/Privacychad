import { z } from "zod";

/** The server's own page that runs the human check, in a frame on web and a web view on phones. */
export const HUMAN_CHECK_PATH = "/api/human-check";

/** Carries the check's one-use token on the request that makes an account. */
export const HUMAN_CHECK_HEADER = "x-human-check";

/** What the page tells the app that embeds it. */
export const humanCheckMessageSchema = z.discriminatedUnion("state", [
  z.object({ source: z.literal("human-check"), state: z.literal("passed"), token: z.string() }),
  z.object({ source: z.literal("human-check"), state: z.enum(["failed", "shown", "hidden"]) }),
]);
export type HumanCheckMessage = z.infer<typeof humanCheckMessageSchema>;

/** The page's message out of a web view, which carries text; undefined for anything else. */
export function parseHumanCheckMessage(text: string): HumanCheckMessage | undefined {
  try {
    return humanCheckMessageSchema.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

/** The page's address with how it should look. */
export function humanCheckUrl(base: string, theme: "light" | "dark", locale: string): string {
  return `${base}${HUMAN_CHECK_PATH}?${new URLSearchParams({ theme, locale })}`;
}
