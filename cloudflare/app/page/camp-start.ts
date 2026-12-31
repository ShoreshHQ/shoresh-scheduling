/**
 * Opens the app on a camp's own site: its one camp, which nothing here ever takes away (no day
 * limit, no start again). Its records are still kept in this tab.
 */
import { openShelf } from "../door/shared/shelf.ts";
import { nameOf } from "../door/shared/tab.ts";
import { openApp } from "./open-app.ts";

void openApp({ kind: "own" }, openShelf(nameOf("own")));
