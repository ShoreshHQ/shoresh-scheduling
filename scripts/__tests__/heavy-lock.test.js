/** The shared Mac's one-heavy-job lock (skills/helper-brief/heavy-lock.sh): only its taker lets it go. */
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SCRIPT = path.join(__dirname, "../../skills/helper-brief/heavy-lock.sh");
let at;
const lock = (...args) => {
  const { status, stderr } = spawnSync("bash", [SCRIPT, ...args], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, HEAVY_LOCK: path.join(at, "heavy") }
  });
  return { status, stderr };
};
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
});
