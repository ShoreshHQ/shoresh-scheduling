/** `npm run dev`: the Worker on this computer until Ctrl+C, or an hour at most. */
import { startLocal } from "./server.ts";

const MINUTES = 60;
const server = await startLocal({ minutes: MINUTES, port: 8787 });
console.log(
  `Ready: POST ${server.url}/week. Ctrl+C stops it (it stops by itself after ${String(MINUTES)} minutes).`
);
const stop = (): void => {
  void server.stop().then(() => process.exit(0));
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
