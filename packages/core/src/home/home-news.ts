/** How many lines Today shows. */
export const HOME_NEWS_LINES = 3;

/** The lines for this opening of the app: each opening moves on to the next three. */
export function homeNewsLines<T>(items: readonly T[], opening: number): T[] {
  if (items.length <= HOME_NEWS_LINES) return [...items];
  const start = (opening * HOME_NEWS_LINES) % items.length;
  return Array.from(
    { length: HOME_NEWS_LINES },
    (_, index) => items[(start + index) % items.length] as T,
  );
}
