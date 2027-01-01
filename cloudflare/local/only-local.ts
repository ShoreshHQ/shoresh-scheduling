/**
 * Wrangler runs this before each build of the Worker, and says which command asked
 * (WRANGLER_COMMAND). Two builds go on, each only when its own starter says so in STARTED_BY:
 * local/server.ts's `wrangler dev`, which runs the Worker on this computer, and the upload made by
 * skills/install-cloudflare/deploy-camp.sh, which it starts only when told `go` with its code. Every other build
 * stops here, `wrangler deploy` and `wrangler dev` typed by hand included (wrangler doesn't tell
 * this whether `--remote`, which uploads, came with `dev`). README.md, "It can't go online by
 * accident".
 */
const command = process.env["WRANGLER_COMMAND"];
const by = process.env["STARTED_BY"];
const local = command === "dev" && by === "local/server.ts";
const upload =
  command === "deploy" && by === "skills/install-cloudflare/deploy-camp.sh";
if (!local && !upload) {
  console.error(
    `Stopped: "wrangler ${command ?? "(unknown)"}" is not allowed. On this computer use npm run dev; the one way online is skills/install-cloudflare/deploy-camp.sh.`
  );
  process.exit(1);
}
