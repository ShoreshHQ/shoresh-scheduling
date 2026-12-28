const fs = require("node:fs");
const path = require("node:path");
const { walk } = require("../check-kit");

const LWC = path.resolve(__dirname, "../../force-app/main/default/lwc");
const TAG = /<[a-z][^>]*>/g;
const heard = (tag, kind) =>
  new RegExp(`\\son${kind}=\\{(\\w+)\\}`).exec(tag)?.[1];

// CORE-6.41. Coming onto something, a browser asks it only "dragenter"; let go before the next move, an
// unanswered one loses the drop, about one in five by hand. No test with Playwright's own mouse sees it.
it("every place that answers a drag moving over it answers one coming onto it the same way", () => {
  const places = walk(LWC)
    .filter((file) => file.endsWith(".html"))
    .flatMap((file) =>
      (fs.readFileSync(file, "utf8").match(TAG) || [])
        .filter((tag) => heard(tag, "dragover") || heard(tag, "drop"))
        .map((tag) => ({
          file: path.basename(file),
          enter: heard(tag, "dragenter"),
          over: heard(tag, "dragover")
        }))
    );
  expect(places.length).toBeGreaterThanOrEqual(7);
  expect(places.filter(({ enter, over }) => !enter || enter !== over)).toEqual(
    []
  );
});
