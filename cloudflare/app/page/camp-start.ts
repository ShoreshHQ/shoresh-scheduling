/**
 * Opens the app on a camp's own site: its one camp, which nothing here ever takes away (no day
 * limit, no start again). Its records are still kept in this tab.
 */
import { openShelf, type Shelf } from "../door/shared/shelf.ts";
import { nameOf } from "../door/shared/tab.ts";
import { openApp } from "./open-app.ts";

const name = nameOf("own");

/** What this tab says of its camp: whose its records are, and their key (shelf.ts). */
function said(): string | null {
  try {
    return sessionStorage.getItem(name);
  } catch {
    // A tab that keeps nothing says nothing.
    return null;
  }
}

/**
 * The shelf of the camp. When what it kept can't be read, `openShelf` gives the tab a new, empty
 * record for it, which the next reload would open as a camp not begun. So the tab is told the old one
 * again, and the camp goes on saying its records can't be read.
 */
async function shelving(): Promise<Shelf> {
  const before = said();
  const shelf = await openShelf(name);
  if (shelf.isLost && before !== null) {
    sessionStorage.setItem(name, before);
  }
  return shelf;
}

void openApp({ kind: "own" }, shelving());
