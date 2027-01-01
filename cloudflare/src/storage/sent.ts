/** A save as the page sends it: its text, or that text packed (gzip), which a slow line carries sooner. */
import { MOST_SAVE_BYTES } from "../../../screens/records/kept-camp.ts";

/** How every gzip file begins, and no JSON text does. */
const isPacked = (sent: Uint8Array): boolean =>
  sent[0] === 0x1f && sent[1] === 0x8b;

/**
 * The text that was sent; null when it is over the most a save may be, which is counted as it unpacks, so
 * that a little packed can't become more than the camp's object can hold. Throws when it can't be unpacked.
 */
export async function textSent(sent: Uint8Array): Promise<string | null> {
  if (!isPacked(sent)) {
    return new TextDecoder().decode(sent);
  }
  const decoder = new TextDecoder();
  const unpacked = new Response(Uint8Array.from(sent)).body?.pipeThrough(
    new DecompressionStream("gzip")
  );
  let text = "";
  let length = 0;
  for await (const part of unpacked ?? []) {
    length += part.length;
    if (length > MOST_SAVE_BYTES) {
      return null;
    }
    text += decoder.decode(part, { stream: true });
  }
  return text + decoder.decode();
}
