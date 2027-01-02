/**
 * Opens the app on a camp's own site: its one camp, kept by the camp's own object on Cloudflare
 * (door/web-shelf.ts). No day limit, and nothing here ever takes it away.
 */
import { openWebShelf } from "../door/web-shelf.ts";
import { campFileInSettings } from "./camp-file.ts";
import { openApp } from "./open-app.ts";
import { came, heard, named } from "./opening-words.ts";
import { peopleInSettings } from "./people.ts";
import { savingOn } from "./saving.ts";
import { askToSignIn } from "./sign-in-again.ts";
import { signedInSettings } from "./signed-in.ts";

// The camp's addresses are beside this page, wherever its site lives.
const shelving = openWebShelf(".", undefined, askToSignIn, {
  arrived: heard,
  part: (share) => {
    came("camp", share);
  },
  named,
  saving: savingOn(document)
}).then((shelf) => {
  came("camp");
  return shelf;
});
void openApp({ kind: "own" }, shelving).then(() => {
  peopleInSettings(document);
  signedInSettings(document);
  campFileInSettings(document);
});
