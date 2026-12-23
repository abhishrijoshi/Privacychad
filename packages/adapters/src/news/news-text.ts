import { decodeHtmlEntities } from "@rakazo/contracts";

/** A link a person can safely open, or null. */
export function httpsUrl(value: string): URL | null {
  const url = URL.parse(value);
  return url?.protocol === "https:" && !url.username && !url.password ? url : null;
}

/** A headline as plain text, whatever markup its source left in it. */
export function plainTitle(value: string): string {
  return (
    decodeHtmlEntities(value)
      .replace(/<\/?[a-z!][^>]*>/gi, " ")
      // Control characters, and the marks that reorder the text around them.
      .replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, " ")
      .replace(/\s+/g, " ")
      // Some sources put a space around every mark.
      .replace(/ ([,.:;])(?= |$)/g, "$1")
      .trim()
  );
}
