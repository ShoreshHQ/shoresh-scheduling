/**
 * The computer's own credential store, through the system's own tool: macOS Keychain (security),
 * Windows Credential Manager (its CredWrite, CredRead and CredDelete, through PowerShell), Linux
 * Secret Service (secret-tool). A secret goes to the tool on standard input and comes back on
 * standard output, never as an argument, which every program on the computer can read.
 */
const { execFile } = require("child_process");
const fs = require("fs");

const SERVICE = "camp-scheduling";
// Before each secret, so none starts with "-", and one kept by something else isn't taken for ours.
const OURS = "camp1.";
// Long enough for a person to unlock their store when the computer asks them to.
const WAIT = 30 * 1000;
// The most any one of read, write and remove can take: its own call, then two to read it back.
const LONGEST = 3 * (WAIT + 1000);

const KEY = /^[0-9a-f]+$/; // sign-in.js's name for a camp: safe in any tool's words

// "~" stands for a double quote, so none is on the command line. C# 5, which every Windows has.
const WINDOWS_CODE = [
  "using System; using System.Text; using System.Runtime.InteropServices;",
  "public static class KeptSignIn {",
  "[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Item {",
  "public int Flags; public int Type; public string Target; public string Comment;",
  "public System.Runtime.InteropServices.ComTypes.FILETIME Written; public int Size; public IntPtr Secret;",
  "public int Persist; public int Count; public IntPtr Attributes; public string Alias; public string User; }",
  "[DllImport(~advapi32.dll~, CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredWriteW(ref Item item, int flags);",
  "[DllImport(~advapi32.dll~, CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredReadW(string target, int type, int flags, out IntPtr found);",
  "[DllImport(~advapi32.dll~, CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredDeleteW(string target, int type, int flags);",
  "[DllImport(~advapi32.dll~)] static extern void CredFree(IntPtr found);",
  "static int Failed() { return Marshal.GetLastWin32Error() == 1168 ? 44 : 1; }",
  "public static int Put(string target, string user) {",
  "byte[] secret = Encoding.ASCII.GetBytes(Console.In.ReadToEnd().Trim()); Item item = new Item();",
  "item.Type = 1; item.Persist = 2; item.Target = target; item.User = user; item.Size = secret.Length;",
  "item.Secret = Marshal.AllocHGlobal(secret.Length);",
  "try { Marshal.Copy(secret, 0, item.Secret, secret.Length); return CredWriteW(ref item, 0) ? 0 : Failed(); }",
  "finally { Marshal.FreeHGlobal(item.Secret); } }",
  "public static int Get(string target) { IntPtr found; if (!CredReadW(target, 1, 0, out found)) return Failed();",
  "try { Item item = (Item)Marshal.PtrToStructure(found, typeof(Item)); byte[] secret = new byte[item.Size];",
  "Marshal.Copy(item.Secret, secret, 0, item.Size); Console.Out.Write(Encoding.ASCII.GetString(secret)); return 0; }",
  "finally { CredFree(found); } }",
  "public static int Drop(string target) { return CredDeleteW(target, 1, 0) ? 0 : Failed(); } }"
].join(" ");

const onWindows = (call) => [
  "-NoProfile",
  "-NonInteractive",
  "-Command",
  `$ErrorActionPreference = 'Stop'; Add-Type -TypeDefinition ('${WINDOWS_CODE}'.Replace('~', [string][char]34)); exit [KeptSignIn]::${call}`
];

/**
 * Each system's tool: where it is (its own folder, never the PATH, where another program could
 * stand in for it), what it is told, the longest secret it takes, and how it says "nothing kept".
 * `lookAgain` asks once more where that answer can also mean the person wouldn't unlock the store.
 */
const SYSTEMS = {
  darwin: {
    tool: () => ["/usr/bin/security"],
    // Its own commands are read on standard input too (-i), a line of at most 4,096 characters.
    longest: 3800,
    write: (key, secret, label) => ({
      args: ["-i"],
      input: `add-generic-password -U -s "${SERVICE}" -a "${key}" -l "Shoresh (${label})" -w "${secret}"\n`
    }),
    read: (key) => ({
      args: ["find-generic-password", "-s", SERVICE, "-a", key, "-w"]
    }),
    remove: (key) => ({
      args: ["delete-generic-password", "-s", SERVICE, "-a", key]
    }),
    nothing: ({ code }) => code === 44
  },
  win32: {
    tool: (env) => [
      `${env.SystemRoot || env.SYSTEMROOT || "C:\\Windows"}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
    ],
    longest: 2560, // CRED_MAX_CREDENTIAL_BLOB_SIZE
    // Windows shows a person this name and no label, and sign-in.js tells them to look for Shoresh.
    write: (key, secret, label) => ({
      args: onWindows(`Put('Shoresh:${key}', '${label}')`),
      input: secret
    }),
    read: (key) => ({ args: onWindows(`Get('Shoresh:${key}')`) }),
    remove: (key) => ({ args: onWindows(`Drop('Shoresh:${key}')`) }),
    nothing: ({ code }) => code === 44
  },
  linux: {
    tool: () => [
      [
        "/usr/bin/secret-tool",
        "/usr/local/bin/secret-tool",
        "/run/current-system/sw/bin/secret-tool"
      ].find((file) => fs.existsSync(file)) || "/usr/bin/secret-tool"
    ],
    longest: 8000,
    write: (key, secret, label) => ({
      args: [
        ...["store", `--label=Shoresh (${label})`],
        ...["service", SERVICE, "camp", key]
      ],
      input: secret
    }),
    read: (key) => ({ args: ["lookup", "service", SERVICE, "camp", key] }),
    remove: (key) => ({ args: ["clear", "service", SERVICE, "camp", key] }),
    // It ends with 1 when nothing is kept, when there is no store (but then it says so), and,
    // saying nothing, when the person closed the question to unlock it: search then still finds it.
    nothing: ({ code, complained }) => code === 1 && !complained,
    lookAgain: (key) => ({
      args: ["search", "service", SERVICE, "camp", key]
    })
  }
};

/** Runs the tool. What it says went wrong goes no further: only that it did. */
function run([file, ...first], { args, input = "" }) {
  return new Promise((resolve) => {
    // Whatever the tool left running, the wait for it ends.
    const late = setTimeout(
      () => resolve({ code: "stopped", out: "" }),
      WAIT + 500
    );
    const child = execFile(
      file,
      [...first, ...args],
      {
        timeout: WAIT,
        killSignal: "SIGKILL",
        windowsHide: true,
        maxBuffer: 64 * 1024
      },
      (error, stdout, stderr) => {
        clearTimeout(late);
        resolve({
          code: error ? (error.code ?? "stopped") : 0,
          out: String(stdout).trim(),
          complained: String(stderr).trim() !== ""
        });
      }
    );
    child.stdin?.on("error", () => {}); // not there, or ended early: its code says so
    child.stdin?.end(input);
  });
}

/**
 * The store: `read` answers { state: "found", value }, or the state "none" (nothing kept), "absent"
 * (this computer has no such store) or "failed" (it wouldn't answer). `write` and `remove` answer
 * whether it was done, by reading the store afterwards: security -i ends with 0 whatever happened.
 * None takes longer than `longest`.
 * `tool`, a program and its first arguments, stands in for the system's own in tests.
 */
function credentialStore({
  platform = process.platform,
  env = process.env,
  tool = SYSTEMS[platform]?.tool(env)
} = {}) {
  const system = SYSTEMS[platform];

  async function read(key) {
    if (!system || !KEY.test(key)) return { state: "absent" };
    const said = await run(tool, system.read(key));
    if (said.code === "ENOENT") return { state: "absent" };
    if (system.nothing(said)) {
      if (!system.lookAgain) return { state: "none" };
      const again = await run(tool, system.lookAgain(key));
      return { state: again.code === 0 && !again.out ? "none" : "failed" };
    }
    if (said.code !== 0) return { state: "failed" };
    if (said.out === "") return { state: "none" };
    if (!said.out.startsWith(OURS)) return { state: "failed" };
    return {
      state: "found",
      value: Buffer.from(said.out.slice(OURS.length), "base64url").toString()
    };
  }

  async function write(key, value, label) {
    const secret = OURS + Buffer.from(value).toString("base64url");
    if (!system || !KEY.test(key) || secret.length > system.longest)
      return false;
    await run(tool, system.write(key, secret, label.replace(/[^\w.:-]/g, "")));
    return (await read(key)).value === value;
  }

  async function remove(key) {
    if (!system || !KEY.test(key)) return true;
    await run(tool, system.remove(key));
    return ["none", "absent"].includes((await read(key)).state);
  }

  return { read, write, remove, longest: LONGEST };
}

module.exports = { credentialStore };
