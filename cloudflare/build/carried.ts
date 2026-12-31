/**
 * All the Worker carries, packed into its one file: the one-week page (page/) at `/`, and the whole
 * app (../app, `campSite`) at `/app/`. `npm run page` runs it; `npm run dev`, the tests and the
 * measuring do it themselves.
 */
import { campSite } from "../app/build.ts";
import { buildPage } from "./page.ts";

/** The app is built once in a process: its build takes far longer than the rest. */
let app: ReturnType<typeof campSite> | undefined;

export async function buildCarried(): Promise<void> {
  app ??= campSite();
  await buildPage(await app);
}

if (process.argv[1] === import.meta.filename) {
  await buildCarried();
}
