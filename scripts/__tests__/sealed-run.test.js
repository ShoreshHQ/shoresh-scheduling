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

  it("passes on only the names it lists, so no sign-in and no new name gets through", () => {
    seal = createSeal();
    for (const name of [
      ...["SFDX_AUTH_URL", "SF_ACCESS_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"],
      ...["CLOUDFLARE_API_TOKEN", "CF_API_TOKEN", "NPM_TOKEN", "AWS_PROFILE"],
      ...["ANOTHER_NEW_NAME", "PATH", "HOME"]
    ]) {
      expect(() => seal.env({ [name]: "x" })).toThrow(/may not pass/);
    }
    expect(seal.env({ STATE: "a", WAIT_POLL_SECS: "1" })).toMatchObject({
      STATE: "a",
      WAIT_POLL_SECS: "1",
      HOME: seal.home
    });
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

  it("lets git run its short local list, and nothing else", () => {
    seal = createSeal();
    seal.expectLocalGit();
    const ok = sh(
      seal,
      'cd "$HOME" && git init -q x && git -C x -c user.name=t status --short && git -C x remote get-url origin; true'
    );
    expect(ok.status).toBe(0);
    expect(seal.unexpected()).toEqual([]);
    for (const refused of [
      "push origin main",
      "fetch",
      "pull",
      "clone https://example.invalid/x",
      "ls-remote origin",
      "remote update",
      "remote add -f o https://example.invalid/x",
      "submodule update --init",
      "-c core.sshCommand=x status",
      "-c alias.s=!true s",
      "config --global user.name x",
      "--exec-path status",
      "archive --remote=origin HEAD",
      ""
    ]) {
      sh(seal, `cd "$HOME/x" && git ${refused}`);
    }
    expect(seal.unexpected()).toHaveLength(14);
  });

  it("finds no program of this Mac outside the two folders", () => {
    seal = createSeal();
    const r = sh(seal, "command -v wrangler sf || echo none");
    expect(r.stdout).not.toContain("/opt/homebrew");
  });
});

describe("sealed-run: scripts reach programs by name, in a shell that keeps the seal", () => {
  const root = path.join(__dirname, "..", "..");
  // Every script a sealed test can start: all of scripts/ and skills/ (workflow steps run on
  // GitHub, never on this Mac), tests and their fixtures left out.
  const scripts = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!["__tests__", "node_modules"].includes(entry.name)) walk(file);
      } else if (
        /\.(sh|bash|js|cjs|mjs|py|rb)$/.test(entry.name) ||
        fs.readFileSync(file, "utf8").startsWith("#!")
      ) {
        scripts.push(file);
      }
    }
  };
  ["scripts", "skills"].forEach((dir) => walk(path.join(root, dir)));
  const where = (pattern) =>
    scripts.flatMap((file) =>
      fs
        .readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, i) =>
          pattern.test(line) ? [`${path.relative(root, file)}:${i + 1}`] : []
        )
    );

  it("reads the scripts it should", () => {
    expect(scripts.length).toBeGreaterThan(40);
    expect(scripts.map((f) => path.relative(root, f))).toEqual(
      expect.arrayContaining([
        "scripts/renew-test-org.sh",
        "skills/helper-brief/wait-for-run.sh"
      ])
    );
  });

  it("no script names a stand-in program by a full path (/, ~/, $HOME/), whatever comes before it", () => {
    const full = new RegExp(
      `(?<![\\w.\\-/:~$}])(/|~/|\\$HOME/|\\$\\{HOME\\}/)([^\\s"'\`;|&)\\]]*/)?(${STAND_INS.join("|")})(?![\\w.\\-/])`
    );
    expect(where(full)).toEqual([]);
    // The pattern itself: each way a path can follow a character, and a name that is no path.
    for (const line of [
      "/opt/homebrew/bin/sf org list",
      "x=$(/usr/bin/git push)",
      "a;/usr/local/bin/gh pr list",
      "a|/usr/bin/curl x",
      "`/opt/homebrew/bin/npx wrangler`",
      "[ -x /opt/homebrew/bin/sf ]",
      "$HOME/.local/bin/claude",
      "${HOME}/bin/gh",
      "~/bin/wrangler deploy",
      "/Library/Developer/CommandLineTools/usr/bin/git",
      '"/usr/bin/open"'
    ]) {
      expect([line, full.test(line)]).toEqual([line, true]);
    }
    for (const line of [
      "docs/gh and https://example.com/x/gh",
      "the sf command",
      "/usr/bin/env bash",
      "scripts/git-hooks/pre-push"
    ]) {
      expect([line, full.test(line)]).toEqual([line, false]);
    }
  });

  it("no script starts a login shell, which rebuilds PATH and undoes the seal", () => {
    const login =
      /\b(ba|z|da|k|c|tc|fi)?sh\b[^\n|;&]*\s(-[a-zA-Z]*l[a-zA-Z]*|--login)\b|^#!.*\s-[a-zA-Z]*l[a-zA-Z]*\b/;
    expect(where(login)).toEqual([]);
    for (const line of [
      "bash -l script",
      "sh -lc 'x'",
      "zsh -il -c x",
      "bash --login",
      "exec bash -c x --login",
      "#!/bin/bash -l"
    ]) {
      expect([line, login.test(line)]).toEqual([line, true]);
    }
    for (const line of [
      "bash script.sh",
      "ls -l",
      "sh -c 'a'",
      "bash -e -c x"
    ]) {
      expect([line, login.test(line)]).toEqual([line, false]);
    }
  });
});
