/**
 * What a screen tells Camp Setup of its own saves (c/savingNow, CORE-6.39): each one's work,
 * done(result), failed(error) and refused(result), in the order sent.
 */
export function savesTold(element) {
  const told = [];
  element.addEventListener("saving", ({ detail }) => told.push(detail));
  return told;
}

/** Whether a save told by a screen inside element (inside) is passed on, once, as it was sent. */
export function passesOn(element, inside) {
  const told = savesTold(element);
  const detail = { work: "inside" };
  inside.dispatchEvent(new CustomEvent("saving", { bubbles: true, detail }));
  return told.length === 1 && told[0] === detail;
}
