#!/usr/bin/env node
/**
 * Machine-made mistakes in the TypeScript that runs on Cloudflare (skills/engine-proof/SKILL.md).
 * Each one is a real edit to one changed line; then the types and the Cloudflare tests run, and
 * the edit is taken back. A mistake nothing notices SURVIVED: a gap in the tests, or harmless.
 *
 * Edits the files in <root>, so run it only on a throwaway checkout (.github/workflows/machine-mistakes.yml).
 * Not a mutation tool from npm: those switch a mistake on through an environment variable, which
 * the Worker's own runtime can't see, so every mistake would seem to survive.
 *
 * Usage: node scripts/machine-mistakes.mjs <root> <base> <shard> <shards> <most per shard>
 *   <shards> 0 only lists the mistakes. Needs `npm ci` in <root>/cloudflare and the built core.
 */
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  readdirSync,
  readFileSync,
  writeFileSync
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SWAPS = {
  "===": "!==",
  "!==": "===",
  "<": "<=",
  "<=": "<",
  ">": ">=",
  ">=": ">",
  "&&": "||",
  "||": "&&",
  "??": "&&",
  "+": "-",
  "-": "+"
};

/** The changed lines of each file, from `git diff --unified=0`. */
export function changedLines(diff) {
  const files = new Map();
  let lines;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) {
      lines = new Set();
      files.set(line.replace("+++ b/", ""), lines);
    }
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk) {
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      for (let i = 0; i < count; i += 1) lines.add(Number(hunk[1]) + i);
    }
  }
  return files;
}

/** Every mistake to try in one file: what to put in place of [start, end), and in words. */
export function mistakesIn(ts, text, lines) {
  const source = ts.createSourceFile(
    "x.ts",
    text,
    ts.ScriptTarget.Latest,
    true
  );
  const found = [];
  const add = (node, to, start = node.getStart(source), end = node.end) => {
    const line = source.getLineAndCharacterOfPosition(start).line + 1;
    if (!lines.has(line)) return;
    const from = text.slice(start, end).replace(/\s+/g, " ");
    const said = from.length > 70 ? `${from.slice(0, 70)}...` : from;
    found.push({
      start,
      end,
      to,
      line,
      what: `${said}  ->  ${to || "(gone)"}`
    });
  };
  const visit = (node) => {
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node)) return;
    if (ts.isImportDeclaration(node)) return;
    if (ts.isBinaryExpression(node)) {
      const sign = node.operatorToken;
      const to = SWAPS[sign.getText(source)];
      if (to) add(sign, to);
    } else if (ts.isPrefixUnaryExpression(node)) {
      if (node.operator === ts.SyntaxKind.ExclamationToken) {
        add(node, node.operand.getText(source));
      }
    } else if (node.kind === ts.SyntaxKind.TrueKeyword) {
      add(node, "false");
    } else if (node.kind === ts.SyntaxKind.FalseKeyword) {
      add(node, "true");
    } else if (ts.isNumericLiteral(node)) {
      add(node, `(${node.getText(source)} + 1)`);
    } else if (ts.isExpressionStatement(node)) {
      add(node, "");
    } else if (ts.isIfStatement(node)) {
      const asked = node.expression;
      add(asked, "false");
      add(asked, "true");
    } else if (ts.isConditionalExpression(node)) {
      add(node.condition, "true");
      add(node.condition, "false");
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** `most` of them for each of `shards` jobs, spread evenly; the same every time. */
export function share(all, shard, shards, most) {
  const wanted = Math.min(all.length, shards * most);
  const tried = Array.from(
    { length: wanted },
    (_, i) => all[Math.floor((i * all.length) / wanted)]
  );
  return tried.filter((_, i) => i % shards === shard);
}

function main([root, base, shard, shards, most]) {
  const cloudflare = path.resolve(root, "cloudflare");
  const ts = createRequire(path.join(cloudflare, "package.json"))("typescript");
  const git = (...args) => {
    const did = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    if (did.status !== 0) throw new Error(did.stderr);
    return did.stdout;
  };
  const diff = git(
    ...["diff", "--unified=0", "--no-renames", "--diff-filter=d"],
    ...[`${base}...HEAD`, "--", "cloudflare/src", "screens"]
  );
  const all = [...changedLines(diff)]
    .filter(([file]) => /\.ts$/.test(file) && !/\.d\.ts$|\/test\//.test(file))
    .flatMap(([file, lines]) =>
      mistakesIn(ts, readFileSync(path.join(root, file), "utf8"), lines).map(
        (mistake) => ({ file, ...mistake })
      )
    );
  const say = (text) => {
    console.log(text);
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
    }
  };
  if (Number(shards) === 0) {
    for (const m of all) console.log(`${m.file}:${m.line}  ${m.what}`);
    console.log(`${all.length} mistakes`);
    return;
  }
  const mine = share(all, Number(shard), Number(shards), Number(most));
  const run = (...args) =>
    spawnSync(args[0], args.slice(1), {
      cwd: cloudflare,
      encoding: "utf8",
      timeout: 15 * 60_000,
      killSignal: "SIGKILL"
    });
  const tests = readdirSync(path.join(cloudflare, "test"))
    .filter((file) => file.endsWith(".test.ts"))
    .sort()
    .map((file) => `test/${file}`);
  /** What notices the files as they are now: the types, a test file, or nothing. */
  const noticedBy = () => {
    if (run("npm", "run", "types").status !== 0) return "the types";
    return tests.find(
      (file) => run("node", "--test", "--test-concurrency=1", file).status !== 0
    );
  };
  if (all.length === 0) {
    say(
      "No TypeScript line that runs has changed, so there is no mistake to try."
    );
    return;
  }
  const before = noticedBy();
  if (before) {
    throw new Error(`${before} fails with no mistake in it: nothing to learn`);
  }
  say(`${mine.length} tried here, of ${all.length} mistakes possible.\n`);
  say("| Verdict | Where | Mistake |\n| --- | --- | --- |");
  let survived = 0;
  for (const { file, line, start, end, to, what } of mine) {
    const where = path.join(root, file);
    const text = readFileSync(where, "utf8");
    writeFileSync(where, text.slice(0, start) + to + text.slice(end));
    const by = noticedBy();
    writeFileSync(where, text);
    if (!by) survived += 1;
    const verdict = by ? `CAUGHT by ${by}` : "**SURVIVED**";
    say(
      `| ${verdict} | ${file}:${line} | \`${what.replaceAll("|", "\\|")}\` |`
    );
  }
  say(`\n${survived} of ${mine.length} survived.`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2));
}
