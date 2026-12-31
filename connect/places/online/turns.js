/**
 * One at a time, across every copy of the connector on this computer. A turn is an empty file whose
 * name says all there is to know: what it is for, when it ends, how long it was given, and which
 * program holds it. Each copy makes its own file and then looks for anyone else's, so of two that
 * start together at least one sees the other and steps back. A turn whose time is up, or whose
 * program has gone, is nobody's, whether or not its file can be cleared away.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// Another program had the turn all the time we could wait.
const NO_TURN = Symbol("no turn");
// The folder couldn't be used, so nobody can tell whose turn it is.
const NO_FOLDER = Symbol("no folder");
// A folder that is refused for a moment (a virus scan, say) is tried again for this long.
const PATIENCE = 2000;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function running(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

// Our own files whose turn is over and that couldn't be cleared: no turn of ours any more.
const over = new Set();

/** Clears a turn's file away, trying for a moment; false when it won't go. */
async function clear(folder, file) {
  for (let tries = 0; tries < 5; tries++) {
    try {
      fs.rmSync(path.join(folder, file), { force: true });
      over.delete(file);
      return true;
    } catch {
      await pause(20);
    }
  }
  return false;
}

/** Is it somebody else's turn at `name`? What is nobody's any more is cleared where it can be. */
function taken(folder, name, mine) {
  let live = false;
  for (const file of fs.readdirSync(folder)) {
    const [, of, until, given, pid] =
      /^(.+)\.(\d+)\.(\d+)\.(\d+)\.\w+\.turn$/.exec(file) || [];
    if (of !== name || file === mine) continue;
    const left = Number(until) - Date.now();
    // More left than it was given: the clock was set back since.
    if (
      left > 0 &&
      left <= Number(given) &&
      running(Number(pid)) &&
      !over.has(file)
    ) {
      live = true;
      continue;
    }
    try {
      fs.rmSync(path.join(folder, file), { force: true });
    } catch {
      // it stays, and is still nobody's
    }
  }
  return live;
}

/**
 * Does the work in its turn, and only then: NO_TURN or NO_FOLDER when it never came, with nothing
 * done. `hold` must be longer than the work can take, and `wait` longer than `hold`.
 */
async function inTurn(folder, name, { hold, wait }, work) {
  const giveUp = Date.now() + wait;
  let refusedSince = null;
  let mine = null;
  while (!mine) {
    const file = `${name}.${Date.now() + hold}.${hold}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.turn`;
    let made = false;
    try {
      fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
      if (!taken(folder, name)) {
        made = true;
        fs.writeFileSync(path.join(folder, file), "", {
          flag: "wx",
          mode: 0o600
        });
        if (!taken(folder, name, file)) mine = file;
      }
      refusedSince = null;
    } catch {
      refusedSince ??= Date.now();
    }
    if (mine) break;
    if (made && !(await clear(folder, file))) over.add(file);
    if (refusedSince !== null && Date.now() - refusedSince >= PATIENCE)
      return NO_FOLDER;
    if (Date.now() >= giveUp) return refusedSince ? NO_FOLDER : NO_TURN;
    await pause(20 + crypto.randomInt(100));
  }
  try {
    return await work();
  } finally {
    if (!(await clear(folder, mine))) over.add(mine);
  }
}

module.exports = { inTurn, NO_TURN, NO_FOLDER };
