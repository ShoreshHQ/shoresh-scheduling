/**
 * `npm run trial`: the open trial on this computer until Ctrl+C, or an hour at most (README.md, "The
 * open trial"). Nothing is signed in and nothing is uploaded.
 */
import { startTrial } from "./server.ts";

const MINUTES = 60;
const BASE = "/try";

const server = await startTrial({ minutes: MINUTES, base: BASE, port: 8788 });
console.log(
  `Ready. The open trial, with its made-up camps:
  ${server.url}${BASE}
Ctrl+C stops it (it stops by itself after ${String(MINUTES)} minutes).`
);
const stop = (): void => {
  void server.stop().then(() => process.exit(0));
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
