/** The programs a local server started, and the processor time they use. */
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { LocalServer } from "./server.ts";

interface Running {
  readonly pid: number;
  readonly name: string;
}

/** Every program running that one started, and those they started. */
export function startedBy(program: number): Running[] {
  const processes = execFileSync("ps", ["-axo", "pid=,ppid=,comm="], {
    encoding: "utf8"
  })
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .map(([pid, parent, ...name]) => ({
      pid: Number(pid),
      parent: Number(parent),
      name: name.join(" ")
    }));
  const under = (parent: number): Running[] =>
    processes
      .filter((p) => p.parent === parent)
      .flatMap((p) => [p, ...under(p.pid)]);
  return under(program);
}

/** Those of these programs that haven't ended. One that has, but nobody asked about yet, has. */
export function stillRunning(pids: readonly number[]): number[] {
  const { status, stdout } = spawnSync("ps", ["-axo", "pid=,stat="], {
    encoding: "utf8"
  });
  const states = new Map(
    (status === 0 ? stdout : "")
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/\s+/))
      .map(([pid, state]) => [Number(pid), state])
  );
  return pids.filter((pid) => {
    const state = states.get(pid);
    if (state !== undefined) {
      return !state.startsWith("Z");
    }
    // Not listed, or nothing could be: the system can still say whether it is there.
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  });
}

/** Every workerd this wrangler started (it runs one for the Worker and one in front of it). */
export function workerdsOf(wrangler: number): number[] {
  return startedBy(wrangler)
    .filter(({ name }) => name.endsWith("workerd"))
    .map(({ pid }) => pid);
}

/** The processor time a program has used, in ms, to the nearest 10 (as the system counts it). */
function cpuMs(pid: number): number {
  if (process.platform === "linux") {
    const stat = readFileSync(`/proc/${String(pid)}/stat`, "utf8");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return (Number(fields[11]) + Number(fields[12])) * 10;
  }
  const time = execFileSync("ps", ["-o", "time=", "-p", String(pid)], {
    encoding: "utf8"
  });
  return time
    .trim()
    .split(":")
    .reduce((total, part) => total * 60 + Number(part) * 1000, 0);
}

/** A Worker's first request, its processor time, and the workerd that did it: the Worker's own. */
export async function firstRequest(
  server: LocalServer,
  send: () => Promise<void>
): Promise<{ pid: number; first: number }> {
  const before = workerdsOf(server.pid).map((pid) => ({ pid, ms: cpuMs(pid) }));
  await send();
  const [most] = before
    .map(({ pid, ms }) => ({ pid, first: cpuMs(pid) - ms }))
    .sort((a, b) => b.first - a.first);
  if (most === undefined) {
    throw new Error("no workerd found");
  }
  return most;
}

/** A request's processor time: the mean over enough of them to outweigh the 10 ms steps. */
export async function meanCpuMs(
  pid: number,
  send: () => Promise<void>
): Promise<number> {
  const from = cpuMs(pid);
  let used = 0;
  let sent = 0;
  while (used < 200 && sent < 100) {
    for (let i = 0; i < 5; i++, sent++) {
      await send();
    }
    used = cpuMs(pid) - from;
  }
  return used / sent;
}
