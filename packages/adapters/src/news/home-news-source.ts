import { createGdeltNews } from "../providers/news/gdelt/gdelt-news.js";
import { createGoogleNews } from "../providers/news/google/google-news.js";
import type { HomeNews } from "./home-news.js";
import { createHomeNews } from "./home-news.js";

const sources = { gdelt: createGdeltNews, google: createGoogleNews };

/** Headlines for Today from the source the operator chose. */
export function homeNewsFrom(source: keyof typeof sources): HomeNews {
  return createHomeNews(sources[source]());
}
