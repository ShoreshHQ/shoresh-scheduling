/** A request's bytes, or null once they pass `most` (whatever its headers claimed). */
export async function bytesOf(
  request: Request,
  most: number
): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  if (request.body !== null) {
    // Cloudflare's types leave a body's chunks open; they are always bytes.
    for await (const part of request.body) {
      const chunk: unknown = part;
      if (!(chunk instanceof Uint8Array)) {
        throw new TypeError("a request's body came as something but bytes");
      }
      length += chunk.length;
      if (length > most) {
        return null;
      }
      chunks.push(chunk);
    }
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}
