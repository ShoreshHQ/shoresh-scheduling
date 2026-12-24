/**
 * Leaves a failure in the Worker's own log: what was being done and what kind of failure it was,
 * never its text, which can quote a camp's records or a person's email. The caller hears only that it failed.
 */
export function logFailure(doing: string, error: unknown): void {
  const kind = error instanceof Error ? error.name : "unknown";
  console.error(`${doing} (${kind}).`);
}
