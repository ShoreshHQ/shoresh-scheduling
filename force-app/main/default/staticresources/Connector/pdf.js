/**
 * A PDF the person's AI names by its place on their computer, read as the file Import last year
 * reads (INGEST-1.11, ADR 0032). This file only finds and checks the file and runs pdf.js on it
 * (connect/pdfPages.js, in a process of its own); the import engine's own module, the one the
 * screen uses, turns each page into a sheet and says what the page doesn't make plain.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

const READ_FOR = 120000;

// The reading process may use this much memory, at most (the computer may be busy with more).
const MEMORY_MB = 768;

/**
 * What connect/pdfPages.js gives for a PDF's bytes (handed over on its standard input, so the file
 * is opened once, here): { drawn }, or { why } it couldn't ("slow": it took too long; "password":
 * the PDF is locked; "unread": anything else).
 */
function drawnPages(bytes, most) {
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [
        `--max-old-space-size=${MEMORY_MB}`,
        path.join(__dirname, "pdfPages.js"),
        "-",
        String(most)
      ],
      { maxBuffer: 256 * 1024 * 1024, timeout: READ_FOR, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          if (error.killed) return resolve({ why: "slow" });
          if (/password/i.test(String(stderr)))
            return resolve({ why: "password" });
          return resolve({ why: "unread" });
        }
        try {
          return resolve({ drawn: JSON.parse(stdout) });
        } catch {
          return resolve({ why: "unread" });
        }
      }
    );
    child.stdin.on("error", () => {}); // it stopped early: answered by the callback
    child.stdin.end(bytes);
  });
}

/**
 * A place another computer serves (a Windows share, \\host\share, or //host/share; macOS's
 * /net and /Network automounts): looking at it at all connects to that computer, which can hand
 * it the person's sign-in, so it is never looked at (API-1.160).
 */
function networkPlace(place) {
  return (
    /^(\\\\|\/\/|\\\/|\/\\)/.test(place) || /^\/(net|Network)(\/|$)/.test(place)
  );
}

/**
 * Where a place really leads, a link at a time (fs.realpathSync would follow every link, a link to
 * a Windows share or a network mount included, and connect to it): each link's target is checked
 * with networkPlace before anything at it is looked at. Null when it can't be followed (not
 * there, a loop, too many links) or leads to a network place.
 */
function followLinks(place, most = 40) {
  let done = path.parse(place).root;
  let todo = place
    .slice(done.length)
    .split(/[\\/]+/)
    .filter(Boolean);
  let hops = 0;
  while (todo.length) {
    const part = todo.shift();
    if (part === ".") continue;
    if (part === "..") {
      done = path.dirname(done);
      continue;
    }
    const next = path.join(done, part);
    let stat;
    try {
      stat = fs.lstatSync(next);
    } catch {
      return null;
    }
    if (!stat.isSymbolicLink()) {
      done = next;
      continue;
    }
    if (++hops > most) return null;
    let target;
    try {
      target = fs.readlinkSync(next);
    } catch {
      return null;
    }
    const resolved = path.resolve(done, target);
    if (networkPlace(target) || networkPlace(resolved)) return null;
    const root = path.parse(resolved).root;
    done = root;
    todo = [
      ...resolved
        .slice(root.length)
        .split(/[\\/]+/)
        .filter(Boolean),
      ...todo
    ];
  }
  return done;
}

/** The file as it is: where it really is, and what it is, by its open handle. */
function identityOf(real, stat) {
  return `${real}|${stat.size}|${stat.mtimeMs}|${stat.dev}|${stat.ino}`;
}

// Why a file wasn't read when the person didn't say yes to it (API-1.160), then the file.
const NOT_ALLOWED = {
  no: "Nothing was imported: the person said no on their screen to Shoresh reading",
  "no answer":
    "Nothing was imported: the person didn't answer on their screen in time about Shoresh reading",
  late: "Nothing was imported: there wasn't time left to ask the person on their screen about Shoresh reading",
  unshown:
    "Nothing was imported: Shoresh couldn't ask the person on their screen, so it didn't read",
  unasked:
    "Nothing was imported: Shoresh can't ask the person on this computer, so it didn't read",
  script:
    "Nothing was imported: Shoresh reads a file from this computer only on the person's yes on their screen, which a script can't ask. Call import_last_year on its own to read"
};

/**
 * { file: { file_name, sheets }, unclear } or { problem } in the screens' words. m is the import
 * engine: its size limit (INGEST-1.1) before any of the file is read, its sheet limit (INGEST-1.2)
 * on the page count, and its reading of the pages. mayRead(place, what): over MCP, the person's
 * own Yes to reading the file ("yes", or why not; API-1.160), with mayRead.approved(place) (the
 * file as it was at a yes before) and mayRead.remember(place, file); none on the command line,
 * where whoever types the path is the person.
 *
 * Nothing on disk is touched before the Yes: the person is asked about the place as written (the
 * home folder and a relative place spelled out). After it, where it really leads is looked up; a
 * different place is asked about again by name. The file is then opened once, checked to be the
 * one at that place, and its bytes read from that handle are what is parsed, so a file swapped in
 * meanwhile is never read.
 */
async function pdfFile(given, m, mayRead) {
  const raw = String(given.pdf_path || "")
    .trim()
    .replace(/^~(?=$|[\\/])/, os.homedir());
  const file = path.resolve(raw);
  const name = String(given.file_name || "").trim() || path.basename(file);
  // Not there, a folder, a network place, or not a PDF: one sentence, so the answer can't be used
  // to find out which files this computer has (API-1.160).
  const notRead = `Shoresh couldn't read ${name} as a PDF. Nothing was imported.`;
  if (networkPlace(raw) || networkPlace(file)) return { problem: notRead };
  const refused = (answer) => ({
    problem: `${NOT_ALLOWED[answer] || NOT_ALLOWED.unshown} ${file}.`
  });
  const what = "Import last year";
  let earlier = mayRead?.approved?.(file);
  if (mayRead && !earlier) {
    const answer = await mayRead(file, what);
    if (answer !== "yes") return refused(answer);
  }
  // After the Yes: where a link or shortcut leads, asked about again when it isn't what was shown.
  // Followed a link at a time, each target checked before it is looked at (API-1.160).
  const real = followLinks(file);
  if (!real) return { problem: notRead };
  if (networkPlace(real)) return { problem: notRead };
  if (mayRead && real !== file) {
    earlier = mayRead.approved?.(real);
    if (!earlier) {
      const answer = await mayRead(real, what);
      if (answer !== "yes") return refused(answer);
    }
  }
  let bytes;
  try {
    const fd = fs.openSync(real, "r");
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile()) return { problem: notRead };
      // The handle is the file at that place now (not one swapped in after the place was looked up).
      const there = fs.lstatSync(real);
      if (there.dev !== stat.dev || there.ino !== stat.ino) {
        return { problem: notRead };
      }
      const now = identityOf(real, stat);
      // Changed since the person's yes: asked again, naming it.
      if (mayRead && earlier && earlier !== now) {
        const answer = await mayRead(real, what);
        if (answer !== "yes") return refused(answer);
      }
      mayRead?.remember?.(file, now);
      if (real !== file) mayRead?.remember?.(real, now);
      try {
        m.checkFileSize(stat.size);
      } catch (e) {
        return { problem: m.refusedFile(e) || e.message };
      }
      bytes = Buffer.alloc(stat.size);
      let at = 0;
      while (at < bytes.length) {
        const got = fs.readSync(fd, bytes, at, bytes.length - at, at);
        if (!got) break;
        at += got;
      }
      bytes = bytes.subarray(0, at);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return { problem: notRead };
  }
  const head = bytes.subarray(0, 5);
  if (head.toString("latin1") !== "%PDF-") return { problem: notRead };
  const { drawn, why } = await drawnPages(bytes, m.IMPORT_LIMITS.maxSheets);
  if (why === "slow") {
    return {
      problem: `Reading ${name} took too long (over 2 minutes), so Shoresh stopped. Nothing was imported.`
    };
  }
  if (why === "password") {
    return {
      problem: `${name} is locked with a password, so Shoresh can't read it. Nothing was imported.`
    };
  }
  if (!drawn) return { problem: notRead };
  try {
    m.checkSheets(Array(drawn.pageCount).fill(0));
  } catch (e) {
    return { problem: m.refusedFile(e) || e.message };
  }
  const read = m.sheetsFromPdf(drawn.pages, drawn.OPS, name);
  if (read.problem) return { problem: read.problem };
  return {
    file: { file_name: name, sheets: read.sheets },
    unclear: read.unclear
  };
}

module.exports = { pdfFile };
