/**
 * Opens the app on a camp's own site: its one camp, kept by the camp's own object on Cloudflare
 * (door/web-shelf.ts). No day limit, and nothing here ever takes it away.
 */
import { openWebShelf } from "../door/web-shelf.ts";
import { openApp } from "./open-app.ts";
import { peopleInSettings } from "./people.ts";
import { askToSignIn } from "./sign-in-again.ts";
import { signedInSettings } from "./signed-in.ts";

// The camp's addresses are beside this page, wherever its site lives.
void openApp({ kind: "own" }, openWebShelf(".", undefined, askToSignIn)).then(
  () => {
    peopleInSettings(document);
    signedInSettings(document);
  }
);
