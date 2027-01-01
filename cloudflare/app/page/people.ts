/**
 * Settings' People card on a camp's own site: who may use Shoresh, for an admin to change
 * (src/requests/people.ts). It stands first on the Settings screen, which is the app's own, and is
 * read again each time Settings is shown. Nobody else has it, and no other page does.
 */
import { focusedNow } from "c/errors";
import type { Role } from "../../src/access/roles.ts";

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
  const one = made("button", words, "slds-button people-link");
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

/** The camp's answer, or the sentence to show instead. */
async function asked(
  address: string,
  body?: object
): Promise<{ answer: unknown } | { words: string }> {
  try {
    const response = await fetch(
      address,
      body && {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      }
    );
    const reply = (await response.json()) as {
      answer?: unknown;
      failure?: { words?: string };
    };
    return response.ok
      ? { answer: reply.answer }
      : { words: reply.failure?.words ?? "Something went wrong. Try again." };
  } catch {
    return { words: NO_ANSWER };
  }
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
  const read = (): void => {
    const mine = ++reads;
    void asked("people").then((got) => {
      if (mine !== reads) {
        return;
      }
      if ("words" in got) {
        refused.textContent = got.words;
        return;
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

  /** Makes one change, then reads the list, so what is shown is what the camp keeps. */
  async function change(
    address: string,
    body: { email: string; role?: string },
    done: string
  ): Promise<boolean> {
    refused.textContent = "";
    words.textContent = "";
    undo.hidden = true;
    undo.onclick = null;
    const got = await asked(`people/${address}`, body);
    if ("words" in got) {
      refused.textContent = got.words;
    } else {
      words.textContent = done;
    }
    read();
    return !("words" in got);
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
    select.addEventListener("change", () => {
      void change(
        "role",
        { email: one.email, role: select.value },
        `Updated ${one.email}`
      );
    });
    const remove = button("Remove", "remove");
    remove.setAttribute("aria-describedby", who.id);
    remove.addEventListener("click", () => {
      remove.disabled = true;
      void change("remove", { email: one.email }, `Removed ${one.email}`).then(
        (removed) => {
          if (removed) {
            undo.hidden = false;
            undo.onclick = () => {
              void change("add", { ...one }, `Added ${one.email}`);
            };
            undo.focus();
          }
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
    ).then((wasAdded) => {
      add.disabled = false;
      // What was refused is kept, to be put right.
      if (wasAdded) {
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

/** Puts the card first on Settings whenever the app draws that screen, for an admin alone. */
export async function peopleInSettings(page: Document): Promise<void> {
  const got = await asked("me");
  if ("words" in got) {
    return;
  }
  const { email, may } = got.answer as {
    email: string;
    may: { choosePeople: boolean };
  };
  if (!may.choosePeople) {
    return;
  }
  const { card, read } = peopleCard(email);
  const shown = new IntersectionObserver((seen) => {
    if (seen.some((one) => one.isIntersecting)) {
      read();
    }
  });
  let settings: HTMLElement | null = null;
  const place = (): void => {
    if (settings?.isConnected === true) {
      return;
    }
    settings = deepFind(page, SETTINGS);
    if (settings !== null) {
      settings.prepend(card);
      shown.disconnect();
      shown.observe(card);
    }
  };
  // Looked for now and then: a MutationObserver is shown nothing inside a component here.
  setInterval(place, LOOK_MS);
  place();
}
