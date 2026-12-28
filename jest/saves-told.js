/**
 * What a screen tells Camp Setup of its own saves (c/savingNow, CORE-6.39): each one's work,
 * done(result), failed(error) and refused(result), in the order sent.
 */
export function savesTold(element) {
  const told = [];
  element.addEventListener("saving", ({ detail }) => told.push(detail));
  return told;
}
