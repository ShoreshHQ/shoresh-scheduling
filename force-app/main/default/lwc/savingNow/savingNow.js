/** Said where a pick waits for the person's own save, on every screen that holds one (CORE-6.39, 6.40). */
export const STILL_SAVING = "One moment: a change is still being saved.";

/**
 * A save under way on a screen inside Camp Setup, told to the page (CORE-6.39): its camp and season
 * pickers are held until the save is answered, done or failed. If the screen has gone by then (a
 * link opened another season, or the screen was cancelled), the page says what happened, and the
 * screen, which no one can see, hears nothing: the promise given back is never settled.
 *
 * host: the screen; save: the save itself, a promise. words, each a sentence the page says for a
 * screen that has gone:
 * - work: exactly which work it is (this version's rename, this file's import), one name or a
 *   list, so what is said of a failure goes once that is done again, and never with other work.
 * - done(result), failed(error), and, for a save the server can answer without making it (someone
 *   else's change came first), refused(result): why not, or nothing when it was made.
 * composed, because three of its screens sit inside another component and Camp Setup must hear them
 * too: Week Checks (in the week editor), Apply to Other Weeks (in both schedule screens) and
 * Import a List (in Roots). Camp Setup stops it there (stopPropagation).
 * Fires saving { save, isShown, work, done, failed, refused }.
 */
export function savingNow(
  host,
  save,
  { work, done, failed, refused = () => null }
) {
  const isShown = () => host.isConnected;
  host.dispatchEvent(
    new CustomEvent("saving", {
      bubbles: true,
      composed: true,
      detail: { save, isShown, work, done, failed, refused }
    })
  );
  return new Promise((resolve, reject) => {
    Promise.resolve(save).then(
      (result) => isShown() && resolve(result),
      (e) => isShown() && reject(e)
    );
  });
}
