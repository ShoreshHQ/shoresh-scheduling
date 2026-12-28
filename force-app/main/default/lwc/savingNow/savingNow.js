/**
 * A save under way on a screen inside Camp Setup, told to the page: its camp and season pickers
 * are held until it is answered, so what it leaves never lands on a season picked meanwhile
 * (CORE-6.39). Fires saving { saving }, the save itself: the page lets go when it ends, done or
 * failed, even if the screen that sent it has gone by then. Gives the save back, to wait for.
 */
export function savingNow(host, saving) {
  host.dispatchEvent(
    new CustomEvent("saving", {
      bubbles: true,
      composed: true,
      detail: { saving }
    })
  );
  return saving;
}
