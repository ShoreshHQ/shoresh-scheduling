const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { createSeal, STAND_INS } = require("./data/sealed-run");

const sh = (seal, line, extra) =>
  spawnSync("bash", ["-c", line], { encoding: "utf8", env: seal.env(extra) });

describe("sealed-run: where tests start scripts", () => {
  let seal;
  afterEach(() => {
    try {
      seal.finish();
    } catch {
      // the test that wants the failure reads it itself
    }
  });

  it("finds the stand-ins for sf and gh, an empty HOME, and no sign-in variables", () => {
    process.env.SF_ACCESS_TOKEN = "x";
    process.env.GITHUB_TOKEN = "x";
    process.env.CLOUDFLARE_API_TOKEN = "x";
    try {
      seal = createSeal();
      const r = sh(
        seal,
        'command -v sf gh git wrangler npx curl; echo "HOME=$HOME"; ls -A "$HOME" | wc -l; env | cut -d= -f1 | sort | tr "\\n" " "'
      );
      const standIns = path.join(seal.root, "standins");
      for (const name of ["sf", "gh", "git", "wrangler", "npx", "curl"]) {
        expect(r.stdout).toContain(`${standIns}/${name}\n`);
      }
      expect(r.stdout).toMatch(new RegExp(`HOME=${seal.home}\\n\\s*0\\n`));
      expect(r.stdout).not.toMatch(/SF_|SFDX_|GH_|GITHUB_|CLOUDFLARE_/);
      expect(seal.calls()).toEqual([]);
    } finally {
      delete process.env.SF_ACCESS_TOKEN;
      delete process.env.GITHUB_TOKEN;
      delete process.env.CLOUDFLARE_API_TOKEN;
    }
  });

  it("refuses a sign-in variable passed by a test", () => {
    seal = createSeal();
    expect(() => seal.env({ SFDX_AUTH_URL: "x" })).toThrow(/must not pass/);
    expect(() => seal.env({ CLOUDFLARE_API_TOKEN: "x" })).toThrow();
  });

  it("fails an unexpected call, even when the script ignores the failure", () => {
    seal = createSeal();
    const r = sh(
      seal,
      "sf org list || true; gh pr list || true; npx wrangler deploy || true"
    );
    expect(r.status).toBe(0);
    expect(seal.unexpected()).toEqual([
      "sf org list",
      "gh pr list",
      "npx wrangler deploy"
    ]);
    expect(() => seal.finish()).toThrow(/nobody expected/);
  });

  it("lets an expected call through, and writes it down", () => {
    seal = createSeal();
    seal.expect("sf", "#!/bin/bash\necho fine\n");
    const r = sh(seal, "sf org display");
    expect(r.stdout).toBe("fine\n");
    expect(seal.calls()).toEqual(["sf org display"]);
    expect(() => seal.finish()).not.toThrow();
  });

  it("counts an expected stand-in that itself says 99 as unexpected", () => {
    seal = createSeal();
    seal.expect("gh", "#!/bin/bash\nexit 99\n");
    sh(seal, "gh run list");
    expect(() => seal.finish()).toThrow(/gh run list/);
  });

  it("lets git work on a local folder and refuses a push", () => {
    seal = createSeal();
    seal.expectLocalGit();
    const r = sh(
      seal,
      'cd "$HOME" && git init -q x && git -C x status --short && git -C x push origin main'
    );
    expect(r.status).toBe(99);
    expect(seal.unexpected()).toEqual(["git -C x push origin main"]);
  });

  it("finds no program of this Mac outside the two folders", () => {
    seal = createSeal();
    const r = sh(seal, "command -v wrangler sf || echo none");
    expect(r.stdout).not.toContain("/opt/homebrew");
  });
});

describe("sealed-run: scripts reach programs by name", () => {
  it("no script names a stand-in program by its full path", () => {
    const root = path.join(__dirname, "..", "..");
    const files = [
      ...fs
        .readdirSync(path.join(root, "scripts"))
        .filter((f) => /\.(sh|js|mjs)$/.test(f))
        .map((f) => path.join(root, "scripts", f)),
      ...fs
        .readdirSync(path.join(root, "skills/helper-brief"))
        .filter((f) => f.endsWith(".sh"))
        .map((f) => path.join(root, "skills/helper-brief", f))
    ];
    const full = new RegExp(
      `(^|[\\s"'=(])/(usr|opt|bin|sbin|Users|Applications)[\\w./-]*/(${STAND_INS.join("|")})([\\s"')]|$)`
    );
    const found = [];
    for (const file of files) {
      fs.readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (full.test(line))
            found.push(`${path.relative(root, file)}:${i + 1}`);
        });
    }
    expect(found).toEqual([]);
  });
});
