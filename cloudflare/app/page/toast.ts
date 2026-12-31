import { focusedNow, nowhere } from "c/errors";

/**
 * A screen's passing word (`ShowToastEvent`), shown as Salesforce shows it: at the top, read out,
 * with its own Close, gone by itself after a while unless it is a problem or is asked to stay.
 */
interface Said {
  readonly title?: string;
  readonly message?: string;
  readonly variant?: string;
  readonly mode?: string;
}
const SHOWN_MS = 5_000;

export function showToasts(page: Document): void {
  const all = page.createElement("div");
  all.className = "toasts";
  // Read out when the reader is free; a problem (role="alert" below) breaks in.
  all.setAttribute("aria-live", "polite");
  page.body.append(all);
  // Where the cursor was before it came to a message: Close puts it back there.
  let from: HTMLElement | null = null;
  page.addEventListener(
    "focusin",
    () => {
      const now = focusedNow();
      if (now !== null && !nowhere(now) && !all.contains(now)) {
        from = now;
      }
    },
    true
  );
  page.addEventListener("lightning__showtoast", (event) => {
    const { title, message, variant, mode } = (event as CustomEvent<Said>)
      .detail;
    const isProblem = variant === "error";
    const one = page.createElement("div");
    one.className = `toast toast_${isProblem ? "error" : (variant ?? "info")}`;
    if (isProblem) {
      one.setAttribute("role", "alert");
    }
    const words = page.createElement("p");
    const strong = page.createElement("strong");
    strong.textContent = title ?? "";
    words.append(strong, message ? ` ${message}` : "");
    const close = page.createElement("button");
    close.type = "button";
    close.className = "slds-button";
    close.textContent = "Close";
    close.addEventListener("click", () => {
      const here = one.contains(page.activeElement);
      one.remove();
      if (here && from?.isConnected === true) {
        from.focus();
      }
    });
    one.append(words, close);
    all.append(one);
    // Where messages scroll, in the room above an open question, the newest is the one in sight.
    one.scrollIntoView({ block: "nearest" });

    if (mode === "sticky" || (isProblem && mode === undefined)) {
      return;
    }
    // Not while it is being read: a pointer over it, or the cursor in it.
    const leave = (): void => {
      if (one.matches(":hover, :focus-within")) {
        setTimeout(leave, SHOWN_MS);
      } else {
        one.remove();
      }
    };
    setTimeout(leave, SHOWN_MS);
  });
}
