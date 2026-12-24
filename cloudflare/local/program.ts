/**
 * The one way Chrome and the Worker are started here (browser.ts, server.ts), so that neither can be
 * left running, nor hold up whoever started it: a program is ended before its files are deleted, for
 * it may still be writing them, and each wait has an end. The lint keeps it the only way
 * (eslint.config.mjs).
 */
import {
  spawn,
  type ChildProcess,
  type SpawnOptions
} from "node:child_process";
import { rmSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";

/** How long a program gets to end when asked nicely, before it is made to. */
const NICELY = 10_000;

export interface Program {
  readonly child: ChildProcess;
  readonly ended: Promise<void>;
  /** Ends it, then deletes its files. `ask` asks it to end by itself first. */
  readonly stop: (ask?: () => Promise<unknown>) => Promise<void>;
}

/** Deletes a folder that a program just ended was writing in: its own programs may take a moment. */
export function deleteFolder(folder: string): void {
  rmSync(folder, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 200
  });
}

/** What to do for each program still running if this one ends first. */
const running = new Set<() => void>();

process.on("exit", () => {
  for (const end of running) {
    end();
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

/** `endedBy` is the signal that ends it; `folder`, one of its own, goes when it has ended. */
export function startProgram(
  command: string,
  args: readonly string[],
  options: SpawnOptions,
  endedBy: "SIGTERM" | "SIGKILL",
  folder?: string
): Program {
  const child = spawn(command, args, options);
  const kill = (): void => {
    child.kill(endedBy);
  };
  const atExit = (): void => {
    kill();
    if (folder !== undefined) {
      deleteFolder(folder);
    }
  };
  running.add(atExit);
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
      if (ask !== undefined) {
        void ask().catch(() => undefined);
        await waited();
      }
      kill();
      await waited();
      child.kill("SIGKILL");
      await ended;
      running.delete(atExit);
      if (folder !== undefined) {
        deleteFolder(folder);
      }
    }
  };
}
