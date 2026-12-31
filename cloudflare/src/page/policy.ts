/**
 * What a browser lets the page do. Nothing unless named: its own scripts, styles, fonts and
 * addresses, and compiling the core's WebAssembly. No script or style written into the page runs,
 * no other site can show it in a frame, and it can send a form nowhere.
 */
export const NOTHING_ELSE =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
export const POLICY = `${NOTHING_ELSE}; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src data:`;

export const HEADERS = {
  "x-content-type-options": "nosniff",
  // Which week is open is in the address: no other site is told it.
  "referrer-policy": "same-origin",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy":
    "camera=(), geolocation=(), microphone=(), payment=(), usb=()"
};
