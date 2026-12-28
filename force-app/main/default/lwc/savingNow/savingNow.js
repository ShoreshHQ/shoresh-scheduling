/**
 * A save under way on a screen inside Camp Setup, told to the page (CORE-6.39): its camp and season
 * pickers are held until the save is answered, done or failed. If the screen has gone by then (a
 * link opened another season, or the screen was cancelled), the page says what happened, and the
 * screen, which no one can see, hears nothing: the promise given back is never settled.
 *
 * host: the screen; save: the save itself, a promise. words: what the page says for a screen that
 * has gone, done(result) and failed(error), each a sentence.
 * Fires saving { save, isShown, done, failed }.
 */
export function savingNow(host, save, { done, failed }) {
  const isShown = () => host.isConnected;
  host.dispatchEvent(
    new CustomEvent("saving", {
      bubbles: true,
      composed: true,
      detail: { save, isShown, done, failed }
    })
  );
  return new Promise((resolve, reject) => {
    save.then(
      (result) => isShown() && resolve(result),
      (e) => isShown() && reject(e)
    );
  });
}
