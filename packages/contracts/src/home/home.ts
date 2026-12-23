import { oc } from "@orpc/contract";
import { z } from "zod";
import { RunsListOutputSchema } from "../runs/runs.js";

export const HOME_NEWS_PLACE_MAX_LENGTH = 80;
/** More than Today shows at once, so each opening can show the next three. */
export const HOME_NEWS_MAX_ITEMS = 24;

export const HomeNewsInput = z.object({
  /** A town, region or country the person typed. Nothing else about them is sent on. */
  place: z.string().trim().min(2).max(HOME_NEWS_PLACE_MAX_LENGTH),
});
export type HomeNewsInput = z.infer<typeof HomeNewsInput>;

export const HomeNewsItem = z.object({
  id: z.string().min(1).max(200),
  title: z.string().min(1).max(300),
  /** The publisher's own words, when `title` is a shorter rewrite of them. */
  fullTitle: z.string().min(1).max(300).optional(),
  /** Who published it, such as a newspaper's site name. */
  source: z.string().min(1).max(120),
  url: z.url({ protocol: /^https$/ }).max(2048),
  publishedAt: z.string().nullable(),
});
export type HomeNewsItem = z.infer<typeof HomeNewsItem>;

const HomeNewsOutput = z.object({ items: z.array(HomeNewsItem).max(HOME_NEWS_MAX_ITEMS) });

export const homeRpc = {
  home: {
    /**
     * Every run under way for Today. Unlike `runs/list` it holds task work too, and a question
     * stays until it is answered rather than until it was read. Older servers have no such call.
     */
    runs: oc.output(RunsListOutputSchema),
    /** Headlines about a typed place, fetched by this server. Older servers have no such call. */
    news: oc.input(HomeNewsInput).output(HomeNewsOutput),
  },
};
