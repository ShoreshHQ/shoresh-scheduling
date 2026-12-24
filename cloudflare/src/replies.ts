/** The Worker's own no, in the shape the core refuses in (core-shape.md, section 2). */
export function refusal(
  status: number,
  says: string,
  field?: string
): Response {
  return Response.json(
    {
      failure: {
        kind: "refused",
        problem: field === undefined ? { says } : { field, says }
      }
    },
    { status, headers: { "cache-control": "no-store" } }
  );
}
