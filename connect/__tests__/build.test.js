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

  it("theBuiltFolderIsTheSameEveryTime: building again, as a deploy does, writes nothing, says nothing is wrong, and leaves every file as it was", () => {
    const times = () =>
      Object.fromEntries(
        fs
          .readdirSync(TO)
          .map((f) => [f, fs.statSync(path.join(TO, f)).mtimeMs])
      );
    const before = times();
    expect(build()).toMatch(/^Built \d+ files into /);
    expect(times()).toEqual(before);
    const after = Object.fromEntries(
      fs.readdirSync(TO).map((f) => [f, fs.readFileSync(path.join(TO, f))])
    );
    // Compared by hash: Jest's own comparison walks every byte of 80,000 lines.
    expect(Object.keys(after)).toEqual(Object.keys(files));
    expect(contentsHash(after)).toBe(contentsHash(files));
  }, 60000);

  // A build killed at each point, by a stand-in for fs that kills its own process (a real stop: no
  // `finally` runs). Then a build that goes on from what it left.
  describe("aStoppedBuildLeavesTheOldFolder", () => {
    const { spawnSync } = require("child_process");
    const lib = path.join(ROOT, "scripts/build-connect.js");
    const kill = (to, at) =>
      spawnSync(
        process.execPath,
        [
          "-e",
          `const fs = require("fs");
const { writeFolder } = require(${JSON.stringify(lib)});
const [call, nth, after] = process.env.KILL_AT.split(":");
let n = 0;
const real = fs[call];
fs[call] = (...a) => {
  if (++n === Number(nth) && !after) process.kill(process.pid, "SIGKILL");
  const r = real(...a);
  if (n === Number(nth) && after) process.kill(process.pid, "SIGKILL");
  return r;
};
writeFolder({ "a.md": "new", "b.md": "new" }, process.argv[1]);`,
          to
        ],
        { env: { ...process.env, KILL_AT: at } }
      );
    // [where it stopped, the call that kills it, an old folder before, what sf would then find]
    const cases = [
      ["writing the new folder", "writeFileSync:3", true, ["a.md"]],
      ["between the two renames", "renameSync:3", true, null],
      [
        "after the swap, before the old folder goes",
        "renameSync:3:after",
        true,
        ["a.md", "b.md"]
      ],
      ["the first build ever, while writing", "writeFileSync:2", false, null]
    ];
    it.each(cases)(
      "killed %s: the next build leaves the new folder and nothing named Connector.* but the meta file",
      (name, at, hadOld, found) => {
        const parent = fs.mkdtempSync(
          path.join(os.tmpdir(), "connector-kill-")
        );
        try {
          const dir = path.join(parent, "Connector");
          fs.writeFileSync(
            path.join(parent, "Connector.resource-meta.xml"),
            "m"
          );
          if (hadOld) writeFolder({ "a.md": "old" }, dir);
          // What an older build left inside the resources folder.
          fs.mkdirSync(path.join(parent, "Connector.old"));
          const stopped = kill(dir, at);
          // Windows has no signals: a killed program ends with 1 and, unlike a crash, says nothing.
          if (process.platform === "win32") {
            expect([stopped.status, String(stopped.stderr)]).toEqual([1, ""]);
          } else {
            expect(stopped.signal).toBe("SIGKILL");
          }
          // Stopped: sf finds the old folder whole, the new one whole, or none (and then stops).
          expect(
            fs.existsSync(dir) ? fs.readdirSync(dir).sort() : null
          ).toEqual(found);
          // The folder sf reads holds only the resource: no Connector.<something> beside it.
          writeFolder({ "a.md": "new", "b.md": "new" }, dir);
          expect(fs.readdirSync(dir).sort()).toEqual(["a.md", "b.md"]);
          expect(fs.readFileSync(path.join(dir, "a.md"), "utf8")).toBe("new");
          // Beside the resource only the meta file (and the work folder, which stays and is empty).
          expect(fs.readdirSync(parent).sort()).toEqual([
            ".connector-build",
            "Connector",
            "Connector.resource-meta.xml"
          ]);
          expect(fs.readdirSync(path.join(parent, ".connector-build"))).toEqual(
            []
          );
        } finally {
          fs.rmSync(parent, { recursive: true, force: true });
        }
      }
    );

    it("aFailedSwapPutsTheOldFolderBack", () => {
      const parent = fs.mkdtempSync(path.join(os.tmpdir(), "connector-swap-"));
      try {
        const dir = path.join(parent, "Connector");
        writeFolder({ "a.md": "old" }, dir);
        const real = fs.renameSync;
        let n = 0;
        const spy = jest.spyOn(fs, "renameSync").mockImplementation((...a) => {
          if (++n === 2) throw new Error("disk said no");
          return real(...a);
        });
        expect(() => writeFolder({ "a.md": "new" }, dir)).toThrow(
          "disk said no"
        );
        spy.mockRestore();
        expect(fs.readFileSync(path.join(dir, "a.md"), "utf8")).toBe("old");
      } finally {
        jest.restoreAllMocks();
        fs.rmSync(parent, { recursive: true, force: true });
      }
    });

    it("theWorkFolderIsOutsideTheResources: a build never makes a sibling of the resource", () => {
      const src = fs.readFileSync(lib, "utf8");
      expect(src).not.toMatch(/\$\{to\}\.(new|old|building)/);
      expect(src).toMatch(/\.connector-build/);
    });
  });

  describe("theLock", () => {
    const { spawn, spawnSync } = require("child_process");
    const lib = path.join(ROOT, "scripts/build-connect.js");
    const parentOf = () =>
      fs.mkdtempSync(path.join(os.tmpdir(), "connector-lock-"));
    const lockOf = (parent) => path.join(parent, ".connector-build", "lock");
    const note = (parent, pid, started) => {
      fs.mkdirSync(lockOf(parent), { recursive: true });
      fs.writeFileSync(
        path.join(lockOf(parent), "note.json"),
        JSON.stringify({ pid, started })
      );
    };
    const deadPid = () =>
      spawnSync(process.execPath, [
        "-e",
        "process.stdout.write(String(process.pid))"
      ]).stdout.toString();
    // What is left: the folder's files, and whether a lock is.
    const left = (parent) => ({
      files: fs.readdirSync(path.join(parent, "Connector")),
      locked: fs.existsSync(lockOf(parent))
    });
    const done = { files: ["a.md"], locked: false };

    it("aLockThatWentIsFree: a lock that is taken over or removed while it is being looked at doesn't stop the build", () => {
      const parent = parentOf();
      try {
        note(parent, Number(deadPid()), Date.now());
        const real = fs.renameSync;
        const spy = jest
          .spyOn(fs, "renameSync")
          .mockImplementation((from, ...rest) => {
            if (String(from).endsWith("lock") && !spy.gone) {
              spy.gone = true;
              fs.rmSync(from, { recursive: true });
              const e = new Error("gone");
              e.code = "ENOENT";
              throw e;
            }
            return real(from, ...rest);
          });
        writeFolder({ "a.md": "A" }, path.join(parent, "Connector"));
        expect(left(parent)).toEqual(done);
      } finally {
        jest.restoreAllMocks();
        fs.rmSync(parent, { recursive: true, force: true });
      }
    });

    it("aStrangersProcessNumberDoesNotBlock: a lock whose number now belongs to a running program, with an old date, blank, or with no note, is dead", () => {
      for (const make of [
        (parent) => note(parent, process.pid, Date.now() - 11 * 60 * 1000),
        (parent) => {
          fs.mkdirSync(lockOf(parent), { recursive: true });
          fs.writeFileSync(path.join(lockOf(parent), "note.json"), "");
          fs.utimesSync(lockOf(parent), new Date(0), new Date(0));
        },
        (parent) => {
          fs.mkdirSync(lockOf(parent), { recursive: true });
          fs.utimesSync(lockOf(parent), new Date(0), new Date(0));
        }
      ]) {
        const parent = parentOf();
        try {
          make(parent);
          writeFolder({ "a.md": "A" }, path.join(parent, "Connector"));
          expect(left(parent)).toEqual(done);
        } finally {
          fs.rmSync(parent, { recursive: true, force: true });
        }
      }
    });

    it("aLiveLockIsWaitedForAndNamed: a recent lock of a running build is not taken, and the refusal names the folder to delete", () => {
      const parent = parentOf();
      try {
        note(parent, process.pid, Date.now());
        expect(() =>
          writeFolder({ "a.md": "A" }, path.join(parent, "Connector"), {
            patience: 150
          })
        ).toThrow(
          new RegExp(
            `delete the folder ${lockOf(parent).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`
          )
        );
        expect(fs.existsSync(lockOf(parent))).toBe(true);
      } finally {
        fs.rmSync(parent, { recursive: true, force: true });
      }
    });

    it("twoBuildsAtOnce: one waiting on the other, both finish with exit 0, the folder right and the work folder still there", async () => {
      const script = `const fs = require("fs");
const { writeFolder } = require(${JSON.stringify(lib)});
// The first build to hold the lock keeps it a while, so the other is waiting when it ends.
const real = fs.renameSync;
fs.renameSync = (...a) => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env.HOLD));
  return real(...a);
};
writeFolder({ "a.md": "A" }, process.argv[1]);`;
      const parent = parentOf();
      try {
        const dir = path.join(parent, "Connector");
        const run = (hold) =>
          new Promise((resolve) => {
            const child = spawn(process.execPath, ["-e", script, dir], {
              env: { ...process.env, HOLD: String(hold) }
            });
            let err = "";
            child.stderr.on("data", (d) => (err += d));
            child.on("close", (code) => resolve({ code, err }));
          });
        const first = run(600);
        await new Promise((r) => setTimeout(r, 150));
        const second = run(1);
        expect([await first, await second]).toEqual([
          { code: 0, err: "" },
          { code: 0, err: "" }
        ]);
        expect(left(parent)).toEqual(done);
        expect(fs.existsSync(path.join(parent, ".connector-build"))).toBe(true);
      } finally {
        fs.rmSync(parent, { recursive: true, force: true });
      }
    }, 30000);
  });

  it("windowsModesAreNotCompared: on Windows, which has no modes, a folder with the right bytes is left alone; elsewhere a wrong mode is put right", () => {
    const to = fs.mkdtempSync(path.join(os.tmpdir(), "connector-mode-"));
    const platform = Object.getOwnPropertyDescriptor(process, "platform");
    try {
      const dir = path.join(to, "Connector");
      const connector = read("connect/connector.js");
      writeFolder({ "connector.js": connector }, dir);
      const file = path.join(dir, "connector.js");
      fs.chmodSync(file, 0o600);
      const touched = () => fs.statSync(file).ino;
      const before = touched();
      Object.defineProperty(process, "platform", { value: "win32" });
      writeFolder({ "connector.js": connector }, dir);
      expect(touched()).toBe(before);
      Object.defineProperty(process, "platform", platform);
      writeFolder({ "connector.js": connector }, dir);
      // A real Windows has no execute bit to put right.
      if (process.platform !== "win32") {
        expect(fs.statSync(file).mode & 0o111).not.toBe(0);
      }
    } finally {
      Object.defineProperty(process, "platform", platform);
      fs.rmSync(to, { recursive: true, force: true });
    }
  });

  it("theFolderIsMadeToMatch: a file that no longer ships goes, one that changed is replaced whole, and the mode follows connect/", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "connector-folder-"));
    const to = path.join(root, "Connector");
    try {
      fs.mkdirSync(to);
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
      expect(
        fs.readdirSync(path.join(path.dirname(to), ".connector-build"))
      ).toEqual([]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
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
