/**
 * A script of its own, small and first: the app's script and styles may hang, and the browser says
 * nothing about it. The longest they are waited for before the page says so.
 */
const LONGEST_WAIT = 15_000;

setTimeout(() => {
  const words = document.querySelector("#opening [role=status]");
  if (words !== null) {
    words.textContent =
      "Shoresh didn't open. Check your connection, then reload.";
  }
}, LONGEST_WAIT);
