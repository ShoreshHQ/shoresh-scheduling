/**
 * Everyone's work the page hands out, each with its licence in full (licences.txt), and the short list
 * of the same that Settings shows. Read from what is really in the built files: a notice or a library
 * found there with no licence here stops the build.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "../..");
const text = (file: string): string => readFileSync(file, "utf8");

export interface Part {
  readonly name: string;
  /** Which licence, in a few words. */
  readonly under: string;
  /** Which of the page's files has it. */
  readonly where: string;
  /** Its licence and notices, in full. */
  readonly terms: string;
}

/** Whose work a file is: the folder of its package, or null for one of ours. */
function packageOf(file: string): string | null {
  const [, folder] =
    /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file) ?? [];
  return folder ?? null;
}

/** The licence a package came with, in full. One without stops the build. */
function licenceIn(folder: string): string {
  const files = readdirSync(folder);
  const name =
    files.find((file) => file === "LICENSE-MIT") ??
    files.find((file) => /^licen[cs]e/i.test(file));
  if (name === undefined) {
    throw new Error(`${folder} has no licence file`);
  }
  return text(path.join(folder, name)).trim();
}

const plain = (words: string): string => words.replace(/\s+/g, " ").trim();

/** What makes a comment someone's notice, not a comment of ours that mentions copyright. */
const NOTICE =
  /^\/\*!|@licen[cs]e|@preserve|SPDX-|(?:copyright|©|\(c\))\s*(?:©|\(c\)|\d{4})/i;

/** Every notice in a script's comments. */
export const noticesIn = (code: string): string[] => [
  ...new Set(
    [...code.matchAll(/\/\*[\s\S]*?\*\//g)]
      .map(([comment]) => comment)
      .filter((comment) => NOTICE.test(comment))
      .map((comment) =>
        comment
          .replace(/^\/\*[*!]?|\*\/$/g, "")
          .replace(/^[ \t]*\* ?/gm, "")
          .trim()
      )
  )
];

/** The notices in `code` that `licences` doesn't have. */
export const missingFrom = (licences: string, code: string): string[] => {
  const all = plain(licences);
  return noticesIn(code).filter((notice) => !all.includes(plain(notice)));
};

/** Others' work inside a package, told by its notice, and a licence that gives only its address. */
const EMBEDDED = [
  {
    says: "The Polymer Project Authors",
    name: "Polymer",
    under: "BSD-3-Clause",
    licence: "polymer.txt"
  },
  { says: "Microsoft Corporation", name: "tslib", under: "0BSD" }
] as const;
const PACKAGES_OWN = /salesforce/i;

/** The packages in the page's script, each with the notices inside the files used. */
function packages(files: readonly string[]): Part[] {
  const used = Map.groupBy(
    files.map((file) => file.replace(/^\0/, "").replace(/\?.*$/, "")),
    packageOf
  );
  return [...used].flatMap(([folder, own]) => {
    if (folder === null) {
      return [];
    }
    const { name, version, license } = JSON.parse(
      text(path.join(folder, "package.json"))
    ) as { name: string; version: string; license: string };
    const notices = [
      ...new Set(
        own
          .filter((file) => existsSync(file))
          .flatMap((f) => noticesIn(text(f)))
      )
    ];
    const others = notices.filter((notice) => !PACKAGES_OWN.test(notice));
    const unknown = others.find(
      (notice) => !EMBEDDED.some(({ says }) => notice.includes(says))
    );
    if (unknown !== undefined) {
      throw new Error(`${name} has work inside we don't know: ${unknown}`);
    }
    return [
      {
        name: `${name} ${version}`,
        under: license,
        where: "app.js",
        terms: [
          licenceIn(folder),
          ...notices.filter((notice) => !others.includes(notice))
        ].join("\n\n")
      },
      ...EMBEDDED.flatMap((one) => {
        const its = others.filter((notice) => notice.includes(one.says));
        return its.length === 0
          ? []
          : [
              {
                name: one.name,
                under: one.under,
                where: `app.js, inside ${name}`,
                terms: [
                  ...its,
                  ...("licence" in one
                    ? [
                        text(
                          path.join(
                            import.meta.dirname,
                            "licences",
                            one.licence
                          )
                        ).trim()
                      ]
                    : [])
                ].join("\n\n")
              }
            ];
      })
    ];
  });
}

/** The crates in the core: those locked, and fetched to build it (the rest are never compiled). */
function crates(): Part[] {
  const registry = path.join(
    process.env["CARGO_HOME"] ?? path.join(homedir(), ".cargo"),
    "registry/src"
  );
  const fetched = readdirSync(registry).map((one) => path.join(registry, one));
  const locked = [
    ...text(path.join(REPO, "core/Cargo.lock")).matchAll(
      /name = "(.+)"\nversion = "(.+)"\nsource/g
    )
  ];
  return locked.flatMap(([, name = "", version = ""]) =>
    fetched
      .map((folder) => path.join(folder, `${name}-${version}`))
      .filter((folder) => existsSync(folder))
      .slice(0, 1)
      .map((folder) => ({
        name: `${name} ${version}`,
        under:
          /^license = "(.+)"/m.exec(
            text(path.join(folder, "Cargo.toml"))
          )?.[1] ?? "",
        where: "engine.wasm",
        terms: licenceIn(folder)
      }))
  );
}

/** A page of the Rust release's own notices, as text. */
const words = (html: string): string =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number(code))
    )
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/**
 * Rust's standard library and the libraries it brings into the core, whose names the core has inside
 * (its messages say where in the source they come from). Each one's notices come with that Rust.
 */
function rust(core: string, known: readonly Part[]): Part[] {
  const [, version = ""] =
    /^channel = "(.+)"/m.exec(
      text(path.join(REPO, "core/rust-toolchain.toml"))
    ) ?? [];
  const toolchains = path.join(
    process.env["RUSTUP_HOME"] ?? path.join(homedir(), ".rustup"),
    "toolchains"
  );
  const ours = readdirSync(toolchains).find((name) =>
    name.startsWith(`${version}-`)
  );
  const from = path.join(toolchains, ours ?? version, "share/doc/rust");
  const page = text(path.join(from, "COPYRIGHT-library.html"));
  const [, inTree = ""] =
    /<h2 id="in-tree-files">([\s\S]*?)<h2 id="out-of-tree/.exec(page) ?? [];
  const licence = (name: string): string =>
    text(path.join(from, "licenses", `${name}.txt`)).trim();
  if (inTree === "") {
    throw new Error("The Rust library's notices don't read as they did.");
  }
  const inside = new Set(
    [...core.matchAll(/([a-z][\w-]*)-(\d+\.\d+\.\d+)\/src\//g)]
      .map(([, name = "", its = ""]) => `${name} ${its}`)
      .filter((name) => !known.some((part) => part.name === name))
  );
  if (inside.size === 0) {
    throw new Error("The core no longer names the libraries inside it.");
  }
  return [
    {
      name: `Rust's standard library ${version}`,
      under: "MIT OR Apache-2.0",
      where: "engine.wasm",
      terms: [
        words(inTree.replace(/^[^<]*<\/h2>/, "")),
        ...["MIT", "Unicode-3.0", "LLVM-exception"].map(licence)
      ].join("\n\n")
    },
    ...[...inside].sort().map((name) => {
      const heading = `${name.replace(" ", "-")}</h3>`;
      const [, its = ""] = page.split(heading);
      const notices = its.split("<h3>")[0] ?? "";
      const under = /<b>License:<\/b> ([^<]+)/.exec(notices)?.[1];
      if (under === undefined || !notices.includes("<pre>")) {
        throw new Error(`${name} is in the core, and its licence isn't known.`);
      }
      return { name, under, where: "engine.wasm", terms: words(notices) };
    })
  ];
}

export interface Inside {
  /** Every file the page's script is made from. */
  readonly files: readonly string[];
  /** The page's script, its comments still in it. */
  readonly script: string;
  readonly core: Uint8Array;
  /** Where the app's own files that it asks Salesforce for are. */
  readonly resource: (name: string) => string;
}

export function partsOf({ files, script, core, resource }: Inside): Part[] {
  const apache = text(resource("License")).trim();
  const [ours = "", rest] = text(path.join(REPO, "NOTICE")).split(
    "This product includes SheetJS"
  );
  if (rest === undefined) {
    throw new Error("NOTICE no longer reads as it did.");
  }
  const locked = crates();
  const parts: Part[] = [
    {
      name: "Shoresh desktop",
      under: "Apache-2.0",
      where: "app.js, with Shoresh itself",
      terms: `${ours.trim()}\n\n${apache}`
    },
    ...packages(files),
    ...locked,
    ...rust(Buffer.from(core).toString("latin1"), locked),
    ...(
      [
        ["Inter", "Inter"],
        ["JetBrains Mono", "JetBrainsMono"]
      ] as const
    ).map(([name, file]) => ({
      name,
      under: "OFL-1.1",
      where: "fonts/",
      terms: text(path.join(resource("Fonts"), `OFL-${file}.txt`)).trim()
    })),
    {
      name: `SheetJS Community Edition ${/version\s*=\s*"([\d.]+)"/.exec(text(resource("SheetJS")))?.[1] ?? ""}`.trim(),
      under: "Apache-2.0",
      where: "sheetjs.js",
      terms: `(C) 2013-present SheetJS -- http://sheetjs.com\n\nIts licence is the Apache License 2.0, in full above.`
    }
  ];
  const lost = missingFrom(asText(parts), script);
  if (lost.length > 0) {
    throw new Error(`licences.txt lacks a notice: ${lost.join("\n\n")}`);
  }
  return parts;
}

export const asText = (parts: readonly Part[]): string =>
  parts
    .map(({ name, where, terms }) => `${name}, in ${where}\n\n${terms}\n`)
    .join(`\n${"-".repeat(72)}\n\n`);
