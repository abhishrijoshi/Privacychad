export interface NewsHeadline {
  /** Plain text. */
  title: string;
  /** Who published it, as their site's name. */
  source: string;
  url: string;
  /** When the source first saw it, as an ISO time; null when it did not say. */
  publishedAt: string | null;
}

/** A search over recent news. `place` is everything it is told about whoever asks. */
export interface NewsSource {
  headlines(place: string): Promise<NewsHeadline[]>;
}
