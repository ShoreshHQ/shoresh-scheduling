/**
 * Leaves a failure in the Worker's own log: what was being done and what kind of failure it was,
 * never its text, which can quote a camp's records or a person's email. The caller hears only that it failed.
 */
export function logFailure(doing: string, error: unknown): void {
  const kind = error instanceof Error ? error.name : "unknown";
  console.error(`${doing} (${kind}).`);
}

/**
 * Whether Cloudflare refused because the free account's allowance for the day is used up (rows written
 * or read): it works again at the next midnight UTC. Cloudflare documents no error for it; these are the
 * words reported of it, still to be seen in the rehearsal.
 */
export function isPastTheDay(error: unknown): boolean {
  return (
    error instanceof Error &&
    /exceeded allowed .+ in Durable Objects free tier/i.test(error.message)
  );
}
