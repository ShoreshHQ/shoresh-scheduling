/**
 * Whether Shoresh's own page sent this. A browser names the site a request comes from (Origin), and
 * a page can't change that. The whole of it must match, `https` included. A plain form, even one on
 * the same site outside the base path, can't send JSON. A script running on the same site can do
 * both (README.md, "Not defended").
 */
export function fromOwnPage({ url, headers }: Request): boolean {
  return (
    headers.get("origin") === new URL(url).origin &&
    /^application\/json(?:;|$)/i.test(headers.get("content-type") ?? "")
  );
}
