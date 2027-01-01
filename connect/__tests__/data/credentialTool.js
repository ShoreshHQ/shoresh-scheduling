/**
 * Stands in for a system's credential tool, never the real one: node credentialTool.js <system>
 * <folder> <the arguments the real tool would get>. What it keeps is in <folder>/kept.json; every
 * argument it was given is added to <folder>/arguments.txt. <folder>/mode makes it misbehave:
 * "locked" (every call fails), "forgets" (a write says it worked and keeps nothing), "stuck" (nor does a
 * removal remove) or "dismissed" (Linux: the person closed the question to unlock the store, and
 * secret-tool ends with 1 saying nothing, though its search still finds what is kept).
 */
const fs = require("fs");
const path = require("path");

const [system, folder, ...args] = process.argv.slice(2);
const file = path.join(folder, "kept.json");
const readFile = (f, otherwise) =>
  fs.existsSync(f) ? fs.readFileSync(f, "utf8") : otherwise;
const kept = JSON.parse(readFile(file, "{}"));
const mode = readFile(path.join(folder, "mode"), "");
fs.appendFileSync(path.join(folder, "arguments.txt"), `${args.join(" ")}\n`);

const input = () => fs.readFileSync(0, "utf8");
const after = (flag) => args[args.indexOf(flag) + 1];

function put(key, secret, code = 0) {
  if (!["forgets", "stuck"].includes(mode)) {
    kept[key] = secret;
    fs.writeFileSync(file, JSON.stringify(kept));
  }
  process.exit(code);
}
function get(key, nothing) {
  if (kept[key] === undefined) process.exit(nothing);
  process.stdout.write(kept[key]);
}
function drop(key, nothing) {
  if (kept[key] === undefined) process.exit(nothing);
  if (mode === "stuck") return;
  delete kept[key];
  fs.writeFileSync(file, JSON.stringify(kept));
}

const systems = {
  darwin() {
    if (args[0] === "-i") {
      const [, key, secret] =
        /^add-generic-password -U -s "camp-scheduling" -a "(\w+)" -l "Shoresh \([^"]+\)" -w "([^"]+)"\n$/.exec(
          input()
        );
      put(key, secret);
    } else if (args[0] === "find-generic-password") get(after("-a"), 44);
    else if (args[0] === "delete-generic-password") drop(after("-a"), 44);
    else process.exit(2);
  },
  win32() {
    const [, what, key] =
      /\[KeptSignIn\]::(Put|Get|Drop)\('camp-scheduling:(\w+)'/.exec(
        args[args.length - 1]
      );
    if (what === "Put") put(key, input());
    else if (what === "Get") get(key, 44);
    else drop(key, 44);
  },
  linux() {
    const key = after("camp");
    if (args[0] === "search") {
      if (kept[key] !== undefined) process.stdout.write("[/1]\nlabel = x\n");
      return;
    }
    if (mode === "dismissed") process.exit(1);
    if (args[0] === "store") {
      if (!args[1].startsWith("--label=Shoresh (")) process.exit(2);
      put(key, input());
    } else if (args[0] === "lookup") get(key, 1);
    else if (args[0] === "clear") drop(key, 1);
    else process.exit(2);
  }
};

if (mode === "locked") {
  process.stderr.write("the store is locked\n");
  process.exit(1);
}
systems[system]();
