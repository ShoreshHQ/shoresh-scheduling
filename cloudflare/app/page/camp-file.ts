/**
 * The camp file's card on a camp's own site, on the Settings screen, for an admin alone
 * (src/access/roles.ts, `useCampFile`; Greg, 2027-01-02: "only admins can save it, names included").
 *
 * For saving, the card is the whole rule, which asks again who is signed in before it hands over a file:
 * a scheduler's page already loads the whole camp to work with, so the server can't refuse that read
 * without breaking scheduling.
 *
 * Save Camp File: the whole camp as one file, to this computer (door/camp-file.ts). Its sentence is the
 * desktop app's (ADR 2026-10-13, whole-camp file), with the campers' names said too.
 *
 * Open Camp File: a file in place of all the camp keeps. The file is checked first. Over a
 * camp that has anything, it says what goes, and the camp as it is now is saved to this computer before
 * the button that replaces it is there to press. A browser never says whether a download arrived, so the
 * person is asked to look.
 */
import { reasonOf } from "c/errors";
import { WAIT_MS } from "../../../screens/records/web.ts";
import {
  adminsAlone,
  campFile,
  holds,
  openCampFile,
  readCampFile,
  type ToOpen
} from "../door/camp-file.ts";
import { askToSignIn } from "./sign-in-again.ts";
import { deepFind, lookAgain } from "./signed-in.ts";

/** The screen itself: the menu's Settings entry carries the same mark. */
const SETTINGS = 'div[data-screen="learned"]';
const LOOK_MS = 250;

/** The camp's name and this computer's day, without what a computer's file names refuse. */
function fileName(campName: string | null): string {
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
  const name = (campName ?? "").replace(/[\\/:*?"<>|.\p{Cc}]+/gu, " ").trim();
  return `${name || "Camp"} ${day}.camp`;
}

/** The last file's link is let go at the next save: at once, some browsers cancel it. */
let lastUrl = "";

function toThisComputer(text: string, name: string): void {
  URL.revokeObjectURL(lastUrl);
  lastUrl = URL.createObjectURL(
    new Blob([text], { type: "application/octet-stream" })
  );
  const link = document.createElement("a");
  link.href = lastUrl;
  link.download = name;
  link.click();
}

/** What was just opened, said once on the page that loads after. */
const OPENED = "camp-file-opened";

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

const button = (words: string, look: string): HTMLButtonElement => {
  const one = made("button", words, `slds-button ${look}`);
  one.type = "button";
  return one;
};

const counted = (n: number, one: string): string =>
  `${String(n)} ${one}${n === 1 ? "" : "s"}`;

/** A camp's name, and what of it a person would miss. */
function listed(
  {
    camp,
    rows
  }: {
    readonly camp: ToOpen["camp"] | null;
    readonly rows: ToOpen["rows"];
  },
  unnamed: string
): string {
  const { campName, seasons, weeks, campers } = holds(camp, rows);
  const what = [
    ...seasons,
    ...(weeks > 0 ? [`${counted(weeks, "week")} of schedules`] : []),
    ...(campers > 0 ? [counted(campers, "camper")] : [])
  ];
  const all = what.length > 0 ? `: ${what.join(", ")}` : "";
  return `${campName ?? unnamed}${all}`;
}

/** What goes, and what would come in its place: another camp's file, or an old one, is seen here. */
const whatGoes = (
  now: Awaited<ReturnType<typeof campFile>>,
  file: ToOpen,
  name: string
): string =>
  `Opening ${name} replaces everything in ${listed(now, "this camp")}. The file holds ${listed(file, "a camp with no name")}. Who can sign in stays as it is.`;

/** Null when it can't be told now. */
async function mayUse(): Promise<boolean | null> {
  try {
    const response = await fetch("me", {
      redirect: "manual",
      signal: AbortSignal.timeout(WAIT_MS)
    });
    if (!response.ok) {
      return null;
    }
    const { answer } = (await response.json()) as {
      answer: { may: { useCampFile: boolean } };
    };
    return answer.may.useCampFile;
  } catch {
    return null;
  }
}

function fileCard(): HTMLElement {
  // In the People card's own looks (page/people.css).
  const card = document.createElement("section");
  card.className = "people";
  card.dataset["id"] = "camp-file";
  const row = document.createElement("p");
  row.className = "people-said people-rows";
  const note = document.createElement("span");
  note.className = "people-who";
  note.textContent =
    "This file holds campers' names and isn't protected — keep it somewhere private.";
  const saving = button("Save Camp File", "slds-button_neutral");
  row.append(note, saving);
  const said = document.createElement("p");
  said.className = "people-said";
  said.setAttribute("role", "status");
  const refused = document.createElement("p");
  refused.className = "people-refused";
  refused.setAttribute("role", "alert");
  const openRow = made("p", "", "people-said people-rows");
  const opening = button("Open Camp File", "slds-button_neutral");
  const chosen = made("input");
  chosen.type = "file";
  chosen.accept = ".camp";
  chosen.hidden = true;
  openRow.append(made("span", "", "people-who"), opening, chosen);
  const question = made("div", "", "people-said people-rows");
  question.hidden = true;
  question.setAttribute("role", "group");
  question.setAttribute("aria-label", "Open Camp File");
  const asks = made("span", "", "people-who");
  const cancel = button("Cancel", "slds-button_neutral");
  const copy = button("Save a Copy First", "slds-button_brand");
  const replace = button("Replace the Camp", "slds-button_brand");
  question.append(asks, cancel, copy, replace);
  card.append(row, openRow, question, said, refused);
  saving.dataset["id"] = "save-file";
  opening.dataset["id"] = "open-file";
  cancel.dataset["id"] = "open-cancel";
  copy.dataset["id"] = "open-copy";
  replace.dataset["id"] = "open-replace";

  /** One thing at a time. Not disabled meanwhile: that would drop a keyboard's place. */
  let isBusy = false;
  const doing = (words: string, work: () => Promise<void>): void => {
    if (isBusy) {
      return;
    }
    isBusy = true;
    said.textContent = words;
    refused.textContent = "";
    work()
      .catch((error: unknown) => {
        said.textContent = "";
        refused.textContent = reasonOf(error);
      })
      .finally(() => {
        isBusy = false;
      });
  };
  /**
   * The camp as it is now, to this computer, if an admin is still who is signed in: what was read, and
   * the name it went under.
   */
  const copied = async () => {
    const now = await campFile(".", undefined, askToSignIn);
    // Asked after the read, which may have had someone sign in.
    adminsAlone(await mayUse());
    const name = fileName(now.campName);
    toThisComputer(now.text, name);
    return { now, name };
  };

  /** The file chosen, and the camp as it was when the question was asked. */
  let asked: {
    readonly file: ToOpen;
    readonly name: string;
    from: number;
  } | null = null;
  const close = (): void => {
    asked = null;
    question.hidden = true;
    opening.focus();
  };
  const open = async (
    file: ToOpen,
    name: string,
    from: number
  ): Promise<void> => {
    await openCampFile(".", file, from, undefined, askToSignIn);
    sessionStorage.setItem(OPENED, name);
    // All that is on the screen is the camp as it was.
    location.reload();
  };

  saving.addEventListener("click", () => {
    doing("Saving…", async () => {
      const { name } = await copied();
      said.textContent = `Look for ${name} in your downloads.`;
    });
  });
  opening.addEventListener("click", () => {
    chosen.click();
  });
  chosen.addEventListener("change", () => {
    const one = chosen.files?.[0];
    // So the same file chosen again is a change again.
    chosen.value = "";
    // While something is under way its question stays, and `doing` would do nothing with this one.
    if (one === undefined || isBusy) {
      return;
    }
    asked = null;
    question.hidden = true;
    doing("Checking the file…", async () => {
      const file = await readCampFile(await one.text());
      const now = await campFile(".", undefined, askToSignIn);
      if (now.camp === null && now.rows.length === 0) {
        said.textContent = "Opening…";
        await open(file, one.name, now.revision);
        return;
      }
      asked = { file, name: one.name, from: now.revision };
      asks.textContent = whatGoes(now, file, one.name);
      said.textContent = "";
      copy.hidden = false;
      replace.hidden = true;
      question.hidden = false;
      copy.focus();
    });
  });
  cancel.addEventListener("click", () => {
    if (!isBusy) {
      said.textContent = "";
      close();
    }
  });
  copy.addEventListener("click", () => {
    const its = asked;
    if (its === null) {
      return;
    }
    doing("Saving a copy…", async () => {
      const { now, name } = await copied();
      // The camp replaced is the one in this copy: anyone's save since, and it is refused.
      its.from = now.revision;
      asks.textContent = whatGoes(now, its.file, its.name);
      said.textContent = `Look for ${name} in your downloads. It is the camp as it is now.`;
      copy.hidden = true;
      replace.hidden = false;
      cancel.focus();
    });
  });
  replace.addEventListener("click", () => {
    const its = asked;
    if (its === null) {
      return;
    }
    doing("Opening…", async () => {
      try {
        await open(its.file, its.name, its.from);
      } catch (error) {
        // Asked again from the start: the copy may no longer be the camp.
        close();
        throw error;
      }
    });
  });

  const opened = sessionStorage.getItem(OPENED);
  if (opened !== null) {
    said.textContent = `Opened ${opened}.`;
    sessionStorage.removeItem(OPENED);
  }
  return card;
}

/**
 * Puts the card below who is signed in, and below the People card, for an admin alone. Who is looking is
 * asked each time Settings is shown, as someone else may have signed in since, in another tab. No answer
 * changes nothing, and it is asked again in a few seconds: a scheduler is shown no card meanwhile, and an
 * admin who has it keeps it.
 */
export function campFileInSettings(page: Document): void {
  const card = fileCard();
  let settings: HTMLElement | null = null;
  let isAdmin = false;
  let isAsking = false;
  const place = (): void => {
    if (settings?.isConnected !== true) {
      settings = deepFind(page, SETTINGS);
      if (settings !== null) {
        shown.disconnect();
        shown.observe(settings);
      }
    }
    const above =
      settings?.querySelector(':scope > [data-id="people"]') ??
      settings?.querySelector(':scope > [data-id="signed-in"]');
    if (isAdmin && above && above.nextElementSibling !== card) {
      above.after(card);
    }
  };
  const shown = new IntersectionObserver((seen) => {
    if (!isAsking && seen.some((one) => one.isIntersecting)) {
      isAsking = true;
      void mayUse().then((may) => {
        isAsking = false;
        if (may === null) {
          if (settings !== null) {
            lookAgain(shown, settings);
          }
          return;
        }
        isAdmin = may;
        if (may) {
          place();
        } else {
          card.remove();
        }
      });
    }
  });
  // Looked for now and then: a MutationObserver is shown nothing inside a component here.
  setInterval(place, LOOK_MS);
}
