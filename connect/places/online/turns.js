/**
 * One at a time, across every copy of the connector on this computer. A turn is an empty file whose
 * name says all there is to know: what it is for, when it ends, and which program holds it. Each
 * copy makes its own file and then looks for anyone else's, so of two that start together at least
 * one sees the other and steps back. A turn whose time is up, or whose program has gone, is nobody's.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const NO_TURN = Symbol("no turn");
// No turn is given for longer: one that ends later was named before the clock was set back.
const LONGEST = 15 * 60 * 1000;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function running(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

/** The files of others whose turn it still is; the ones that are nobody's any more are cleared. */
function others(folder, name, mine) {
  return fs.readdirSync(folder).filter((file) => {
    const [, of, until, pid] =
      /^(.+)\.(\d+)\.(\d+)\.\w+\.turn$/.exec(file) || [];
    if (of !== name || file === mine) return false;
    const left = Number(until) - Date.now();
    if (left > 0 && left <= LONGEST && running(Number(pid))) return true;
    fs.rmSync(path.join(folder, file), { force: true });
    return false;
  });
}

/**
 * Does the work in its turn; NO_TURN when none came within `wait`. `hold` must be longer than the
 * work can take. Where the folder can't be used there are no turns, and the work is done anyway:
 * the worst that follows is one more sign-in.
 */
async function inTurn(folder, name, { hold, wait }, work) {
  const giveUp = Date.now() + wait;
  let mine = null;
  try {
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    while (!mine) {
      if (others(folder, name).length === 0) {
        const file = `${name}.${Date.now() + hold}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.turn`;
        fs.writeFileSync(path.join(folder, file), "", {
          flag: "wx",
          mode: 0o600
        });
        if (others(folder, name, file).length === 0) mine = file;
        else fs.rmSync(path.join(folder, file), { force: true });
      }
      if (!mine) {
        if (Date.now() >= giveUp) return NO_TURN;
        await pause(20 + crypto.randomInt(100));
      }
    }
  } catch {
    mine = null;
  }
  try {
    return await work();
  } finally {
    if (mine) {
      try {
        fs.rmSync(path.join(folder, mine), { force: true });
      } catch {
        // its time runs out by itself
      }
    }
  }
}

module.exports = { inTurn, NO_TURN };
