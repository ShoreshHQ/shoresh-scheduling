/**
 * The one way Chrome and the Worker are started here (browser.ts, server.ts), so that neither can be
 * left running, nor hold up whoever started it: a program and all it started are ended before its
 * files are deleted, for they may still be writing them, and each wait has an end. The lint keeps it
 * the only way (eslint.config.mjs).
 */
import {
  spawn,
  type ChildProcess,
  type SpawnOptions
} from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { startedBy, stillRunning } from "./processes.ts";

// A test that starts a program takes a turn on the Mac, however Node was asked to run it (a bare
// `node --test <file>` too). `npm run dev` and the like are not tests.
if (process.env["NODE_TEST_CONTEXT"] !== undefined) {
  createRequire(import.meta.url)("../../skills/helper-brief/in-turn.js");
}

/** How long a program gets to end when asked nicely, before it is made to. */
const NICELY = 10_000;

export interface Program {
  readonly child: ChildProcess;
  readonly ended: Promise<void>;
  /** Ends it, then deletes its files. `ask` asks it to end by itself first. */
  readonly stop: (ask?: () => Promise<unknown>) => Promise<void>;
}

/** The folders made here, each to go at the end if nobody deletes it sooner. */
const folders = new Set<string>();

/** A new folder for a program's files. */
export function temporaryFolder(name: string): string {
  const folder = mkdtempSync(path.join(tmpdir(), `${name}-`));
  folders.add(folder);
  return folder;
}

/** Deletes a folder once the programs writing in it have ended. */
export function deleteFolder(folder: string): void {
  rmSync(folder, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 200
  });
  folders.delete(folder);
}

/** Each program still running: tells it to end, and says which programs that ends. */
const running = new Set<() => readonly number[]>();

function force(pids: readonly number[]): void {
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // It ended meanwhile.
    }
  }
}

const asleep = new Int32Array(new SharedArrayBuffer(4));

// If this program ends first, everything is stopped, and only then is anything deleted. One that
// can't be stopped, or deleted, doesn't keep the rest from it. Nothing can be waited for here but by
// asking again.
process.on("exit", () => {
  const ending = [...running].flatMap((end) => {
    try {
      return end();
    } catch (error) {
      console.error(error);
      return [];
    }
  });
  const until = Date.now() + NICELY;
  let left = stillRunning(ending);
  while (left.length > 0 && Date.now() < until) {
    Atomics.wait(asleep, 0, 0, 50);
    left = stillRunning(left);
  }
  force(left);
  for (const folder of folders) {
    try {
      deleteFolder(folder);
    } catch (error) {
      console.error(error);
    }
  }
});
// Told to stop (a test file past its time limit is), Node would end without an "exit". Whoever
// listens too stops its own programs.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (process.listenerCount(signal) === 1) {
      process.exit(1);
    }
  });
}

/** `endedBy` is the signal that ends it; `folder`, a temporaryFolder of its own, goes when it has ended. */
export function startProgram(
  command: string,
  args: readonly string[],
  options: SpawnOptions,
  endedBy: "SIGTERM" | "SIGKILL",
  folder?: string
): Program {
  const child = spawn(command, args, options);
  const { pid } = child;
  /** It and all it started. Asked before it ends: after, nothing says which were its own. */
  const itsOwn = (): readonly number[] => {
    if (pid === undefined) {
      return [];
    }
    try {
      return [pid, ...startedBy(pid).map((one) => one.pid)];
    } catch (error) {
      // It is still to be ended, whatever can't be known of the rest.
      console.error(error);
      return [pid];
    }
  };
  const end = (): readonly number[] => {
    const all = itsOwn();
    child.kill(endedBy);
    return all;
  };
  running.add(end);
  const ended = new Promise<void>((resolve) => {
    child.once("exit", () => {
      resolve();
    });
    // It never started.
    child.once("error", () => {
      resolve();
    });
  });
  const waited = (): Promise<unknown> =>
    Promise.race([ended, wait(NICELY, undefined, { ref: false })]);
  return {
    child,
    ended,
    stop: async (ask) => {
      const before = ask === undefined ? [] : itsOwn();
      if (ask !== undefined) {
        void ask().catch(() => undefined);
        await waited();
      }
      const all = [...new Set([...before, ...end()])];
      await waited();
      child.kill("SIGKILL");
      await ended;
      const until = Date.now() + NICELY;
      let left = stillRunning(all);
      while (left.length > 0 && Date.now() < until) {
        await wait(50);
        left = stillRunning(left);
      }
      force(left);
      running.delete(end);
      if (folder !== undefined) {
        deleteFolder(folder);
      }
    }
  };
}
