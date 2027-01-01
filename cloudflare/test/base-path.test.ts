/** The Worker answers only inside its base path, so it can share a site with something else. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { startLocal } from "../local/server.ts";
import { insideBase } from "../src/requests/base-path.ts";

describe("the base path", () => {
  const cases: [string, string, string | null][] = [
    ["/", "/", "/"],
    ["/", "/week", "/week"],
    ["/try", "/try", "/"],
    ["/try", "/try/", "/"],
    ["/try", "/try/week", "/week"],
    ["/try", "/tryout", null],
    ["/try", "/tryout/week", null],
    ["/try", "/try-week", null],
    ["/try", "/week", null],
    ["/try", "/", null],
    ["/try", "/Try/week", null],
    ["/try", "//try/week", null],
    ["/a/try", "/a/try/week", "/week"],
    ["/a/try", "/a/week", null]
  ];
  for (const [base, address, want] of cases) {
    it(`inside ${base}, ${address} is ${want ?? "outside"}`, () => {
      assert.equal(insideBase(base, address), want);
    });
  }

  for (const base of ["", "try", "/try/", "/try/*", "//", "/try week"]) {
    it(`"${base}" is not a base path`, () => {
      assert.throws(() => insideBase(base, "/week"), /BASE_PATH/);
    });
  }

  it("under /try, the Worker answers there and nowhere else", async () => {
    const server = await startLocal({ minutes: 2, basePath: "/try" });
    try {
      const statusAt = async (address: string): Promise<number> => {
        const response = await fetch(`${server.url}${address}`, {
          method: "POST",
          headers: server.headers,
          body: '{"what":"camp"}'
        });
        await response.arrayBuffer();
        return response.status;
      };
      assert.equal(await statusAt("/try/camp/read"), 200);
      assert.equal(await statusAt("/try/camp/read?a=1"), 200);
      const outside = [
        "/camp/read",
        "/tryout",
        "/tryout/camp/read",
        "/try/../camp/read"
      ];
      for (const address of ["/", ...outside]) {
        assert.equal(await statusAt(address), 404, address);
      }
      // Shoresh's page is there, which nothing can be sent to.
      for (const address of ["/try", "/try/"]) {
        assert.equal(await statusAt(address), 405, address);
      }
    } finally {
      await server.stop();
    }
  });

  it("a wrong setting answers nothing, and says nothing about it", async () => {
    const server = await startLocal({ minutes: 2, basePath: "/try/" });
    try {
      const response = await fetch(`${server.url}/try/camp/read`, {
        method: "POST",
        headers: server.headers,
        body: '{"what":"camp"}'
      });
      assert.equal(response.status, 500);
      assert.equal(await response.text(), '{"failure":{"kind":"unexplained"}}');
    } finally {
      await server.stop();
    }
  });
});
