/**
 * Asked when the camp's sign-in ended while something was being saved (door/web-shelf.ts): the change
 * waits on this page while the person signs in again in another tab.
 */
const made = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  words = "",
  className = ""
): HTMLElementTagNameMap[K] => {
  const one = document.createElement(tag);
  one.textContent = words;
  one.className = className;
  return one;
};

/** Leaving the page now would lose the change. */
const stay = (event: BeforeUnloadEvent): void => {
  event.preventDefault();
};

export function askToSignIn(isStillOut: boolean): Promise<boolean> {
  const box = made("dialog", "", "slds-modal__container sign-in-again");
  const title = made("h2", "Sign In Again", "slds-modal__title");
  title.id = "sign-in-again";
  box.setAttribute("aria-labelledby", title.id);
  const words = made(
    "p",
    isStillOut
      ? "You're not signed in yet. Your change isn't saved."
      : "Your sign-in ended. Your change is still here, not saved yet."
  );
  const link = made("a", "Sign In", "slds-button slds-button_brand");
  link.href = location.href;
  link.target = "_blank";
  link.rel = "noopener";
  const finish = made(
    "button",
    "Finish Saving",
    "slds-button slds-button_neutral"
  );
  const leave = made(
    "button",
    "Don't Save",
    "slds-button slds-button_destructive-text"
  );
  finish.type = "button";
  leave.type = "button";
  const head = made("div", "", "slds-modal__header");
  head.append(title, words);
  const buttons = made("div", "", "slds-modal__footer");
  buttons.append(leave, link, finish);
  box.append(head, buttons);
  // Inside the app, where its colours and sizes are (c/tokens).
  (document.querySelector("c-app") ?? document.body).append(box);
  addEventListener("beforeunload", stay);
  return new Promise((resolve) => {
    let isAnswered = false;
    const answer = (again: boolean): void => {
      isAnswered = true;
      removeEventListener("beforeunload", stay);
      box.close();
      box.remove();
      resolve(again);
    };
    finish.addEventListener("click", () => {
      answer(true);
    });
    leave.addEventListener("click", () => {
      answer(false);
    });
    // Escape would drop the change unasked. A browser closes it all the same on a second press.
    box.addEventListener("cancel", (event) => {
      event.preventDefault();
    });
    box.addEventListener("close", () => {
      if (!isAnswered) {
        box.showModal();
      }
    });
    box.showModal();
  });
}
