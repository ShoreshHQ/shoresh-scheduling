/**
 * Settings' People card on a camp's own site: who may use Shoresh, for an admin to change
 * (src/requests/people.ts). It stands first on the Settings screen, which is the app's own, and is
 * read again each time Settings is shown. Nobody else has it, and no other page does.
 */
import { focusedNow } from "c/errors";
import {
  dayLimitSays,
  isOutOfRequests,
  isSentToSignIn
} from "../../../screens/records/not-sent.ts";
import { WAIT_MS } from "../../../screens/records/web.ts";
import { ABOUT_THE_PERSON } from "../../../screens/week/failures.ts";
import type { Role } from "../../src/access/roles.ts";
import { askToSignIn } from "./sign-in-again.ts";
import { lookAgain } from "./signed-in.ts";

interface Listed {
  readonly email: string;
  readonly role: Role;
}

const ROLES: readonly (readonly [Role, string])[] = [
  ["scheduler", "Scheduler"],
  ["admin", "Admin"]
];
const NO_ANSWER = "No answer. Check your connection, then try again.";
/** The screen itself: the menu's Settings entry carries the same mark. */
const SETTINGS = 'div[data-screen="learned"]';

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

function button(words: string, id: string): HTMLButtonElement {
  const one = made("button", words, "slds-button");
  one.type = "button";
  one.dataset["id"] = id;
  return one;
}

function roles(now: Role, label: string): HTMLSelectElement {
  const select = made("select", "", "people-well");
  select.setAttribute("aria-label", label);
  select.append(
    ...ROLES.map(([value, words]) => new Option(words, value, false, false))
  );
  select.value = now;
  return select;
}

type Got =
  | { readonly answer: unknown }
  | { readonly words: string; readonly isSignedOut?: boolean };

const SIGNED_OUT: Got = {
  words: ABOUT_THE_PERSON["signInNeeded"] ?? NO_ANSWER,
  isSignedOut: true
};

/** Said once a day's limit of the free account is reached, which is no fault of the connection's. */
const pastTheDay = (isOnlyRead: boolean): Got => ({
  words: dayLimitSays(Date.now(), isOnlyRead)
});

/** Sent once: the camp's answer, or the sentence to show instead. */
async function once(address: string, body?: object): Promise<Got> {
  try {
    const response = await fetch(address, {
      ...(body && {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      }),
      // An ended sign-in sends the request to Cloudflare's own site (screens/records/web.ts).
      redirect: "manual",
      signal: AbortSignal.timeout(WAIT_MS)
    });
    if (isSentToSignIn(response)) {
      return SIGNED_OUT;
    }
    const said = await response.text();
    if (isOutOfRequests(said)) {
      return pastTheDay(body === undefined);
    }
    const reply = JSON.parse(said) as {
      answer?: unknown;
      failure?: { words?: string; problem?: { says?: string } };
    };
    if (response.ok) {
      return { answer: reply.answer };
    }
    const says = reply.failure?.problem?.says;
    if (says === "dayLimit") {
      return pastTheDay(body === undefined);
    }
    return says === "signInNeeded"
      ? SIGNED_OUT
      : { words: reply.failure?.words ?? "Something went wrong. Try again." };
  } catch {
    return { words: NO_ANSWER };
  }
}

/** Sent again for as long as the sign-in has ended and they go on to sign in. */
async function asked(address: string, body?: object): Promise<Got> {
  const of = body === undefined ? "read" : "unsaved";
  let got = await once(address, body);
  let isStillOut = false;
  while (got === SIGNED_OUT && (await askToSignIn(isStillOut, of))) {
    isStillOut = true;
    got = await once(address, body);
  }
  return got;
}

/** The card, and what reads the list into it again. `me`: the admin looking. */
function peopleCard(me: string): { card: HTMLElement; read: () => void } {
  const card = made("section", "", "people");
  card.dataset["id"] = "people";
  const title = made("h3", "People", "people-title");
  title.id = "people-title";
  card.setAttribute("aria-labelledby", title.id);

  const email = made("input", "", "people-well people-email");
  email.type = "email";
  email.placeholder = "Email";
  email.setAttribute("aria-label", "Email");
  email.autocomplete = "off";
  email.dataset["id"] = "email";
  const role = roles("scheduler", "Role");
  const add = made("button", "Add", "slds-button slds-button_neutral");
  add.type = "submit";
  add.dataset["id"] = "add";
  const form = made("form", "", "people-add");
  form.noValidate = true;
  form.append(email, role, add);

  const refused = made("p", "", "people-refused");
  refused.setAttribute("role", "alert");
  refused.dataset["id"] = "refused";
  const words = made("span");
  words.setAttribute("role", "status");
  words.dataset["id"] = "said";
  const undo = button("Undo", "undo");
  undo.hidden = true;
  const said = made("p", "", "people-said");
  said.append(words, undo);
  const list = made("ul", "", "people-rows");
  card.append(title, form, refused, said, list);

  /** Only the latest read is drawn: an earlier one may answer last. */
  let reads = 0;
  /** The sentence shown is a read's, so the next read that comes takes it down. */
  let isFromRead = false;
  const read = (): void => {
    const mine = ++reads;
    void asked("people").then((got) => {
      if (mine !== reads) {
        return;
      }
      if ("words" in got) {
        refused.textContent = got.words;
        isFromRead = true;
        return;
      }
      if (isFromRead) {
        refused.textContent = "";
        isFromRead = false;
      }
      const now = focusedNow();
      const held = now !== null && list.contains(now) ? now : null;
      // The owner is the first (access/people.ts, `withOwner`).
      list.replaceChildren(
        ...(got.answer as Listed[]).map((one, i) => row(one, i === 0))
      );
      // A keyboard on someone's role stays there as the list is drawn again.
      if (held !== null) {
        const email = held.closest("li")?.dataset["email"] ?? "";
        list
          .querySelector<HTMLElement>(
            `li[data-email="${CSS.escape(email)}"] ${held.localName}`
          )
          ?.focus();
      }
    });
  };

  /**
   * Makes one change, then reads the list, so what is shown is what the camp keeps. The camp's
   * answer, or null when it wasn't made: the caller puts its own control back, as the read may fail too.
   */
  async function change(
    address: string,
    body: { email: string; role?: string },
    done: string
  ): Promise<{ answer: unknown } | null> {
    refused.textContent = "";
    isFromRead = false;
    words.textContent = "";
    undo.hidden = true;
    undo.onclick = null;
    const got = await asked(`people/${address}`, body);
    if ("words" in got) {
      refused.textContent = got.words;
      // Not signed in, and they won't: a read would only ask again.
      if (got.isSignedOut === true) {
        return null;
      }
    } else {
      words.textContent = done;
    }
    read();
    return "words" in got ? null : got;
  }

  function row(one: Listed, isOwner: boolean): HTMLLIElement {
    const item = made("li", "", "people-row");
    item.dataset["email"] = one.email;
    const who = made("span", one.email, "people-who");
    item.append(who);
    // The owner stays, and nobody takes themself off by a slip.
    if (isOwner || one.email === me) {
      const as = ROLES.find(([value]) => value === one.role)?.[1] ?? "";
      item.append(made("span", isOwner ? "Owner" : as, "people-fixed"));
      return item;
    }
    // Read with each control, so it says whose it is.
    who.id = `people-who-${one.email}`;
    const select = roles(one.role, "Role");
    select.setAttribute("aria-describedby", who.id);
    // What the camp last said it keeps: the list may not be read again after a change.
    let kept = one.role;
    select.addEventListener("change", () => {
      void change(
        "role",
        { email: one.email, role: select.value },
        `Updated ${one.email}`
      ).then((changed) => {
        if (changed === null) {
          select.value = kept;
        } else {
          kept = (changed.answer as { role: Role }).role;
        }
      });
    });
    const remove = button("Remove", "remove");
    remove.setAttribute("aria-describedby", who.id);
    remove.addEventListener("click", () => {
      remove.disabled = true;
      void change("remove", { email: one.email }, `Removed ${one.email}`).then(
        (removed) => {
          if (removed === null) {
            remove.disabled = false;
            return;
          }
          item.remove();
          // The role the camp took off, which another admin may have changed since this was read.
          const { role } = removed.answer as { role: Role };
          const offerUndo = (): void => {
            undo.hidden = false;
            undo.onclick = () => {
              void change(
                "add",
                { email: one.email, role },
                `Added ${one.email}`
              ).then((added) => {
                if (added === null) {
                  offerUndo();
                }
              });
            };
            undo.focus();
          };
          offerUndo();
        }
      );
    });
    item.append(select, remove);
    return item;
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const typed = email.value.trim();
    if (typed === "") {
      email.focus();
      return;
    }
    add.disabled = true;
    void change(
      "add",
      { email: typed, role: role.value },
      `Added ${typed}`
    ).then((added) => {
      add.disabled = false;
      // What was refused is kept, to be put right.
      if (added !== null) {
        email.value = "";
        role.value = "scheduler";
      }
    });
  });

  return { card, read };
}

const LOOK_MS = 250;

/** Looks inside components (their shadow roots) for the first element that matches. */
function deepFind(root: ParentNode, selector: string): HTMLElement | null {
  const here = root.querySelector<HTMLElement>(selector);
  if (here !== null) {
    return here;
  }
  for (const one of root.querySelectorAll("*")) {
    const inside = one.shadowRoot && deepFind(one.shadowRoot, selector);
    if (inside) {
      return inside;
    }
  }
  return null;
}

/**
 * Puts the card first on Settings whenever the app draws that screen, for an admin alone. Who is
 * looking is asked when Settings is shown, and again in a few seconds, or the next time, if no answer
 * came.
 */
export function peopleInSettings(page: Document): void {
  let people: ReturnType<typeof peopleCard> | null = null;
  let isAsking = false;
  let settings: HTMLElement | null = null;

  const place = (): void => {
    if (settings?.isConnected === true) {
      return;
    }
    settings = deepFind(page, SETTINGS);
    if (settings !== null) {
      if (people !== null) {
        settings.prepend(people.card);
      }
      shown.disconnect();
      shown.observe(settings);
    }
  };
  // Looked for now and then: a MutationObserver is shown nothing inside a component here.
  const looking = setInterval(place, LOOK_MS);

  const show = async (): Promise<void> => {
    if (people !== null) {
      people.read();
      return;
    }
    if (isAsking) {
      return;
    }
    isAsking = true;
    const got = await once("me");
    isAsking = false;
    if ("words" in got) {
      if (settings !== null) {
        lookAgain(shown, settings);
      }
      return;
    }
    const { email, may } = got.answer as {
      email: string;
      may: { choosePeople: boolean };
    };
    if (!may.choosePeople) {
      clearInterval(looking);
      shown.disconnect();
      return;
    }
    people = peopleCard(email);
    settings?.prepend(people.card);
    people.read();
  };
  const shown = new IntersectionObserver((seen) => {
    if (seen.some((one) => one.isIntersecting)) {
      void show();
    }
  });
  place();
}
