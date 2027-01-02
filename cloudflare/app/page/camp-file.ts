/**
 * Save Camp File on a camp's own site, on the Settings screen: the whole camp as one file, to this
 * computer (door/camp-file.ts). Everyone has it, for they can read all of the camp already. Its
 * sentence is the desktop app's (ADR 2026-10-13, whole-camp file).
 */
import { reasonOf } from "c/errors";
import { campFile } from "../door/camp-file.ts";
import { askToSignIn } from "./sign-in-again.ts";
import { deepFind } from "./signed-in.ts";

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

function saveCard(): HTMLElement {
  // In the People card's own looks (page/people.css).
  const card = document.createElement("section");
  card.className = "people";
  card.dataset["id"] = "camp-file";
  const row = document.createElement("p");
  row.className = "people-said people-rows";
  const note = document.createElement("span");
  note.className = "people-who";
  note.textContent = "This file isn't protected — keep it somewhere private.";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "slds-button slds-button_neutral";
  button.textContent = "Save Camp File";
  row.append(note, button);
  const said = document.createElement("p");
  said.className = "people-said";
  said.setAttribute("role", "status");
  const refused = document.createElement("p");
  refused.className = "people-refused";
  refused.setAttribute("role", "alert");
  card.append(row, said, refused);

  const save = async (): Promise<void> => {
    said.textContent = "Saving…";
    refused.textContent = "";
    try {
      const { campName, text } = await campFile(".", undefined, askToSignIn);
      const name = fileName(campName);
      toThisComputer(text, name);
      said.textContent = `Look for ${name} in your downloads.`;
    } catch (error) {
      said.textContent = "";
      refused.textContent = reasonOf(error);
    }
  };
  let isSaving = false;
  // Not disabled while it saves: that would drop a keyboard's place.
  button.addEventListener("click", () => {
    if (!isSaving) {
      isSaving = true;
      void save().finally(() => {
        isSaving = false;
      });
    }
  });
  return card;
}

/** Puts the card below who is signed in, and below the People card for those who have it. */
export function campFileInSettings(page: Document): void {
  const card = saveCard();
  let settings: HTMLElement | null = null;
  // Looked for now and then: a MutationObserver is shown nothing inside a component here.
  setInterval(() => {
    if (settings?.isConnected !== true) {
      settings = deepFind(page, SETTINGS);
    }
    const above =
      settings?.querySelector(':scope > [data-id="people"]') ??
      settings?.querySelector(':scope > [data-id="signed-in"]');
    if (above && above.nextElementSibling !== card) {
      above.after(card);
    }
  }, LOOK_MS);
}
