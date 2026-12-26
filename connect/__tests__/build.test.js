/**
 * The connector's copy (the Connector static resource) is built, not kept in git
 * (scripts/build-connect.js). What is committed is connect/extension/version.json: the version
 * the camp's copies carry and a hash of what ships. A copy a camp downloaded refuses every action
 * when its version differs from the camp's (API-1.156), so the version moves when, and only when,
 * what ships changes.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const {
  contentsHash,
  disagreements,
  manifestText,
  writeFolder,
  BUMP_COMMAND,
  TO
} = require("../../scripts/build-connect");

const ROOT = path.resolve(__dirname, "../..");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");

describe("the connector's version (API-1.156)", () => {
  // The folder Jest's global setup built (the compiler doesn't run in Jest's own page).
  const files = Object.fromEntries(
    fs.readdirSync(TO).map((f) => [f, fs.readFileSync(path.join(TO, f))])
  );
  const build = () =>
    execFileSync(
      process.execPath,
      [path.join(ROOT, "scripts/build-connect.js")],
      {
        cwd: ROOT,
        encoding: "utf8"
      }
    );

  it("versionFollowsWhatShips: connect/extension/version.json and the resource's description name what the connector now ships", () => {
    // Fails after a change to anything the connector ships (connect/, a screen module it runs,
    // the views, pdf.js, SheetJS, the licences): the message names the command.
    expect(disagreements(files)).toEqual([]);
  });

  it("aChangeToWhatShipsIsCaught: one more byte in any file, or a file more or less, changes the hash and names the command to run", () => {
    const hash = contentsHash(files);
    for (const name of ["connector.js", "week-view.html", "NOTICE.txt"]) {
      expect([
        name,
        contentsHash({ ...files, [name]: files[name] + " " })
      ]).not.toEqual([name, hash]);
    }
    expect(contentsHash({ ...files, "extra.js": "" })).not.toBe(hash);
    const { "yes.js": gone, ...without } = files;
    expect(gone).toBeDefined();
    expect(contentsHash(without)).not.toBe(hash);
    // The manifest's other words count too; its version does not (it follows the hash).
    expect(
      contentsHash({ ...files, "manifest.json": manifestText("9.9.9") })
    ).toBe(hash);
    const sources = require("../extension/manifest.json");
    expect(manifestText("1.2.3")).toBe(
      `${JSON.stringify({ ...sources, version: "1.2.3" }, null, 2)}\n`
    );
    const planted = disagreements({ ...files, "yes.js": "// changed" });
    expect(planted).toHaveLength(1);
    expect(planted[0]).toMatch(/version\.json .* doesn't match/);
    expect(BUMP_COMMAND).toBe("node scripts/build-connect.js --bump");
  });

  it("windowsLineEndingsAreTheSameFile: a copy checked out with them has the same version", () => {
    const crlf = Object.fromEntries(
      Object.entries(files).map(([f, text]) => [
        f,
        text.toString("utf8").replace(/\r?\n/g, "\r\n")
      ])
    );
    expect(contentsHash(crlf)).toBe(contentsHash(files));
  });

  it("theBuiltFolderIsTheSameEveryTime: building again, as a deploy does, writes nothing, says nothing is wrong, and leaves the folder as it was", () => {
    const before = fs.statSync(path.join(TO, "connector.js")).mtimeMs;
    expect(build()).toMatch(/^Built \d+ files into /);
    expect(fs.statSync(path.join(TO, "connector.js")).mtimeMs).toBe(before);
    expect(
      Object.fromEntries(
        fs.readdirSync(TO).map((f) => [f, fs.readFileSync(path.join(TO, f))])
      )
    ).toEqual(files);
  }, 60000);

  it("theFolderIsMadeToMatch: a file that no longer ships goes, one that changed is replaced whole, and the mode follows connect/", () => {
    const to = fs.mkdtempSync(path.join(os.tmpdir(), "connector-folder-"));
    try {
      fs.writeFileSync(path.join(to, "old.js"), "gone");
      fs.writeFileSync(path.join(to, "connector.js"), "stale");
      writeFolder(
        { "connector.js": read("connect/connector.js"), "a.md": "A" },
        to
      );
      expect(fs.readdirSync(to).sort()).toEqual(["a.md", "connector.js"]);
      expect(read("connect/connector.js")).toBe(
        fs.readFileSync(path.join(to, "connector.js"), "utf8")
      );
      // Windows has no execute bit to keep.
      if (process.platform !== "win32") {
        expect(
          fs.statSync(path.join(to, "connector.js")).mode & 0o111
        ).not.toBe(0);
      }
      expect(fs.existsSync(`${to}.building`)).toBe(false);
    } finally {
      fs.rmSync(to, { recursive: true, force: true });
    }
  });

  it("theDescriptionNamesTheVersion: the resource's meta file carries the version the manifest has", () => {
    const { version } = require("../extension/version.json");
    expect(
      read("force-app/main/default/staticresources/Connector.resource-meta.xml")
    ).toMatch(
      new RegExp(` Version ${version.replace(/\./g, "\\.")}\\.</description>`)
    );
    expect(JSON.parse(files["manifest.json"]).version).toBe(version);
  });
});
