/**
 * Asked when the camp's sign-in has ended (door/web-shelf.ts), while the person signs in again in
 * another tab. It says no more of their change than the page knows.
 */
import type { SignInFor } from "../door/web-shelf.ts";

/** `still`: asked, and not signed in yet. `leave`: drops a change only where there is one to drop. */
const WORDS: Record<
  SignInFor,
  { first: string; still: string; go: string; leave: string }
> = {
  unsaved: {
    first: "Your sign-in ended. Your change is still here, not saved yet.",
    still: "You're not signed in yet. Your change isn't saved.",
    go: "Finish Saving",
    leave: "Don't Save"
  },
  unsure: {
    first:
      "Your sign-in ended. Your change is still here, but Shoresh can't tell yet whether it was saved.",
    still:
      "You're not signed in yet. Shoresh can't tell yet whether it was saved.",
    go: "Finish Saving",
    leave: "Cancel"
  },
  read: {
    first: "Your sign-in ended. Sign in again to go on.",
    still: "You're not signed in yet. Sign in again to go on.",
    go: "Continue",
    leave: "Cancel"
  }
};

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

export function askToSignIn(
  isStillOut: boolean,
  of: SignInFor
): Promise<boolean> {
  const says = WORDS[of];
  const box = made("dialog", "", "slds-modal__container sign-in-again");
  const title = made("h2", "Sign In Again", "slds-modal__title");
  title.id = "sign-in-again";
  box.setAttribute("aria-labelledby", title.id);
  const words = made("p", isStillOut ? says.still : says.first);
  const link = made("a", "Sign In", "slds-button slds-button_brand");
  link.href = location.href;
  link.target = "_blank";
  link.rel = "noopener";
  const finish = made("button", says.go, "slds-button slds-button_neutral");
  const leave = made(
    "button",
    says.leave,
    of === "unsaved"
      ? "slds-button slds-button_destructive-text"
      : "slds-button slds-button_neutral"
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
  return new Promise((resolve) => {
    let isAnswered = false;
    const answer = (again: boolean): void => {
      isAnswered = true;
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
    // Escape would answer for them, unasked. A browser closes it all the same on a second press.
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
