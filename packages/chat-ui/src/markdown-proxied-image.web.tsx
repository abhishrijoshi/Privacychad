import { useProxiedImage } from "./markdown";

/**
 * A web image from a reply. Through the app's image proxy it loads as a data URL, so the image's
 * host never hears from the reader; until the proxy answers, and when it has no image, the alt text
 * or host stands in.
 */
export function ProxiedImage({
  href,
  host,
  alt,
  title,
}: {
  href: string;
  host: string;
  alt?: string;
  title?: string;
}) {
  const src = useProxiedImage(href);
  if (!src) return <>{alt || host}</>;
  return (
    <img src={src} alt={alt ?? ""} title={title} loading="lazy" referrerPolicy="no-referrer" />
  );
}
