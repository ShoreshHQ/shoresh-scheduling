/** The programs a local server started. */
import { execFileSync, spawnSync } from "node:child_process";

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

/** The memory these programs hold now, in bytes, as the system counts it. */
export function memoryOf(pids: readonly number[]): number {
  const { stdout } = spawnSync("ps", ["-o", "rss=", "-p", pids.join(",")], {
    encoding: "utf8"
  });
  return stdout
    .trim()
    .split("\n")
    .reduce((sum, kilobytes) => sum + Number(kilobytes) * 1024, 0);
}
