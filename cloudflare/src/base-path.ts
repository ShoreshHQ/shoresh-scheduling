/**
 * Where on its site the Worker lives: `/`, or a path under it such as `/try` when something else
 * serves the rest. The Worker answers only inside it. Anything it ever sends that names an address
 * (a link, an asset, a cookie's Path) must stay inside it too.
 */
const BASE_PATH = /^(?:\/|(?:\/[a-z0-9-]+)+)$/;

/**
 * An address as seen from the base path: inside `/try`, `/try` and `/try/` are `/` and `/try/week`
 * is `/week`. Null when it is outside, as `/tryout` is.
 */
export function insideBase(base: string, address: string): string | null {
  if (!BASE_PATH.test(base)) {
    throw new Error("BASE_PATH must be / or like /try, with no / at the end");
  }
  if (base === "/") {
    return address;
  }
  if (address === base) {
    return "/";
  }
  return address.startsWith(`${base}/`) ? address.slice(base.length) : null;
}
