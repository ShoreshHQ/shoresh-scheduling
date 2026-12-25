/**
 * A file given to an import screen is measured before SheetJS unpacks it (app/page/file-bytes.ts):
 * small files that unpack to something enormous, whatever they say of themselves. All are made here.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import { deflateRawSync } from "node:zlib";
import { bytesOf, MOST_UNPACKED } from "../app/page/file-bytes.ts";
import { zip } from "./zips.ts";

const { utils, write } = createRequire(
  path.resolve(import.meta.dirname, "../../package.json")
)("xlsx") as typeof import("xlsx");
const MB = 1024 * 1024;

const blobOf = (...made: Parameters<typeof zip>): Blob =>
  new Blob([zip(...made)]);
const tooLarge = {
  message:
    "That file is too large to import (over 100 MB once it is opened). Nothing was imported.",
  ownWords: true,
  importRefused: true
};

describe("a workbook's bytes", () => {
  it("are given as they are, for a workbook, an old .xls and what is neither", async () => {
    const book = utils.book_new();
    utils.book_append_sheet(
      book,
      utils.aoa_to_sheet([["Activity"], ["Chess"]])
    );
    for (const bytes of [
      write(book, { type: "buffer", bookType: "xlsx", compression: true }),
      write(book, { type: "buffer", bookType: "xlsx" }),
      write(book, { type: "buffer", bookType: "biff8" }),
      Buffer.from("not a workbook at all, only words"),
      Buffer.alloc(0)
    ] as Buffer[]) {
      const given = Uint8Array.from(bytes);
      assert.deepEqual(await bytesOf(new Blob([given])), given);
    }
  });

  it("are refused when they unpack to too much, whatever the file says", async () => {
    const packed = deflateRawSync(Buffer.alloc(MOST_UNPACKED + 1));
    assert.ok(packed.length < MB);
    for (const says of [MOST_UNPACKED + 1, 10, 0]) {
      await assert.rejects(bytesOf(blobOf(packed, { says })), tooLarge);
    }
  });

  it("are refused when one part is listed until it comes to too much", async () => {
    const part = deflateRawSync(Buffer.alloc(50 * MB));
    const says = 50 * MB;
    await bytesOf(blobOf(part, { says, times: 2 }));
    await assert.rejects(bytesOf(blobOf(part, { says, times: 3 })), tooLarge);
    const plain = Buffer.alloc(MB);
    const kept = { says: MB, method: 0 };
    await bytesOf(blobOf(plain, { ...kept, times: 100 }));
    await assert.rejects(
      bytesOf(blobOf(plain, { ...kept, times: 101 })),
      tooLarge
    );
  });

  it("are refused when a part doesn't end where the file says", async () => {
    const packed = deflateRawSync(Buffer.alloc(MB));
    for (const length of [10, packed.length - 1, packed.length + 5]) {
      await assert.rejects(
        bytesOf(blobOf(packed, { says: MB, length })),
        TypeError
      );
    }
  });

  it("are left for SheetJS to refuse when the zip is broken", async () => {
    const packed = deflateRawSync(Buffer.from("some words"));
    const whole = zip(packed, { says: 10 });
    for (const cut of [1, 21, 30, 60]) {
      const part = Uint8Array.from(whole.subarray(cut));
      assert.equal((await bytesOf(new Blob([part]))).length, part.length);
    }
  });
});
