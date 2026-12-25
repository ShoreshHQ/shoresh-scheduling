// What is true of the two programs the instant whoever left them has ended. N runs, in parallel lots.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os"; import path from "node:path"; import { pathToFileURL } from "node:url";
const [cf, n] = [process.argv[2], Number(process.argv[3])];
const at = JSON.stringify(pathToFileURL(path.join(cf, "local/program.ts")).href);
const runs = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const tally = {};
for (let i = 0; i < n; i++) {
  const folder = mkdtempSync(path.join(tmpdir(), "ended-loop-")); const file = path.join(folder, "two.mjs");
  writeFileSync(file, `import { mkdirSync, chmodSync, writeFileSync } from "node:fs"; import { startProgram, temporaryFolder } from ${at};
  const started = ["kept","goes"].map((name) => { const own = temporaryFolder(name); mkdirSync(own + "/in"); writeFileSync(own + "/in/file", ""); if (name === "kept") chmodSync(own + "/in", 0o500);
  const { child } = startProgram(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }, "SIGTERM", own); return { own, pid: child.pid }; });
  writeFileSync(${JSON.stringify(path.join(folder, "s.json"))}, JSON.stringify(started)); process.exit(0);`);
  spawnSync(process.execPath, [file], { env: { ...process.env, TMPDIR: folder }, timeout: 60000 });
  const s = JSON.parse(readFileSync(path.join(folder, "s.json"), "utf8"));
  const there = s.map(({ pid }) => pid).filter(runs);
  let what = "ended";
  if (there.length) { const state = spawnSync("ps", ["-o", "stat=", "-p", there.join()], { encoding: "utf8" }).stdout.trim().replace(/\s+/g, ","); const t = Date.now(); while (there.some(runs) && Date.now() - t < 5000); what = `still there: state ${state || "already gone"}, gone within ${Date.now() - t < 100 ? "100 ms" : Date.now() - t < 5000 ? "5 s" : "NEVER"}`; }
  what += ` | kept ${existsSync(s[0].own)} goes ${existsSync(s[1].own)}`;
  tally[what] = (tally[what] ?? 0) + 1; chmodSync(s[0].own + "/in", 0o700); rmSync(folder, { recursive: true, force: true });
}
console.log(JSON.stringify(tally, null, 1));
