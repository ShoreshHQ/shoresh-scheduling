/** The shared Mac's one-heavy-job lock (skills/helper-brief/heavy-lock.sh): only its taker lets it go. */
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SCRIPT = path.join(__dirname, "../../skills/helper-brief/heavy-lock.sh");
let at;
const env = () => ({
  PATH: process.env.PATH,
  HEAVY_LOCK: path.join(at, "heavy")
});
const lock = (...args) => {
  const { status, stderr } = spawnSync("bash", [SCRIPT, ...args], {
    encoding: "utf8",
    env: env()
  });
  return { status, stderr };
};
/** The exit code of a take that runs beside others. */
const takeBeside = (name) =>
  new Promise((done) => {
    spawn("bash", [SCRIPT, "take", name, "race"], { env: env() }).on(
      "close",
      done
    );
  });
const held = () => fs.existsSync(path.join(at, "heavy.lock"));

describe("heavy-lock.sh", () => {
  beforeEach(() => {
    at = fs.mkdtempSync(path.join(os.tmpdir(), "heavy-lock-"));
  });
  afterEach(() => fs.rmSync(at, { recursive: true, force: true }));

  it("is one helper's at a time, and says whose", () => {
    expect(lock("take", "app-room", "Chrome walk").status).toBe(0);
    const second = lock("take", "app-imports", "build");
    expect(second.status).toBe(1);
    expect(second.stderr).toContain("held by app-room (Chrome walk");
    // Whoever has to wait is told what needn't.
    expect(second.stderr).toContain("skills/walk-the-screens");
    expect(lock("release", "app-room").status).toBe(0);
    expect(lock("take", "app-imports", "build").status).toBe(0);
  });

  it("stays when someone still waiting lets go", () => {
    lock("take", "app-room", "Chrome walk");
    expect(lock("release", "app-imports").status).toBe(1);
    expect(lock("release", "app").status).toBe(1);
    expect(held()).toBe(true);
    expect(lock("release", "app-room").status).toBe(0);
    expect(held()).toBe(false);
  });

  it("stays when it holds no name yet", () => {
    fs.mkdirSync(path.join(at, "heavy.lock"));
    expect(lock("release", "app-room").status).toBe(1);
    expect(held()).toBe(true);
  });

  it("goes to one of several who take it at the same moment", async () => {
    const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
    for (let round = 0; round < 15; round += 1) {
      const codes = await Promise.all(names.map(takeBeside));
      const won = names.filter((_, i) => codes[i] === 0);
      expect(won).toHaveLength(1);
      expect(lock("release", won[0]).status).toBe(0);
    }
  }, 60000);

  it("takes only a one-word name, and changes nothing otherwise", () => {
    ["two words", 'quo"te', ""].forEach((name) => {
      expect(lock("take", name, "build").status).toBe(2);
    });
    expect(held()).toBe(false);
  });

  it("leaves no name behind when let go", () => {
    lock("take", "app-room", "Chrome walk");
    lock("release", "app-room");
    expect(fs.readdirSync(at)).toEqual([]);
  });

  it("is its taker's to let go when what it is for has two lines", () => {
    lock("take", "app-room", "line one\nline two");
    expect(lock("release", "app-room").status).toBe(0);
    expect(held()).toBe(false);
  });

  it("isn't left behind when the name can't be written", () => {
    fs.mkdirSync(path.join(at, "heavy.owner"));
    expect(lock("take", "app-room", "build").status).toBe(1);
    expect(held()).toBe(false);
  });
});
