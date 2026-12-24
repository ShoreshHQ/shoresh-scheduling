/** The Worker's own answers, in the shapes the core answers in (core-shape.md, section 2). */
export function answer(value: unknown): Response {
  return Response.json(
    { answer: value },
    { headers: { "cache-control": "no-store" } }
  );
}

/** A no about what was asked for. */
export function refusal(
  status: number,
  says: string,
  field?: string
): Response {
  return refused(status, field === undefined ? { says } : { field, says });
}

/** A no to a person, with the sentence they see: there may be no screen yet to word it. */
export function refusalInWords(
  status: number,
  says: string,
  words: string
): Response {
  return refused(status, { says }, words);
}

function refused(status: number, problem: object, words?: string): Response {
  return Response.json(
    { failure: { kind: "refused", problem, ...(words && { words }) } },
    { status, headers: { "cache-control": "no-store" } }
  );
}
