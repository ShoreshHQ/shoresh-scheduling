// Where a menu row's pop-over goes. Its keys and what it holds are tested through the real menus
// that use it (c-publish-menu; the week editor's Build).
import { placeFor } from "c/railSub";

const PAGE = { width: 1440, height: 900 };
const rowAt = (left, top) => ({ left, right: left + 216, top });
const menuAt = (row) => ({ left: row.left - 4, right: row.right + 4 });
const place = (row, pop, page = PAGE) =>
  placeFor({ row, menu: menuAt(row), pop, page });

describe("where a pop-over goes", () => {
  it("beside the menu on the right, level with its row, when it fits there", () => {
    expect(place(rowAt(764, 112), { width: 296, height: 360 })).toBe(
      "left: 228px; right: auto; top: -4px; --sub-room: 784px"
    );
  });

  it("on the left when the menu is at the page's right end (Publish)", () => {
    expect(place(rowAt(1184, 154), { width: 296, height: 200 })).toBe(
      "left: auto; right: 228px; top: -4px; --sub-room: 742px"
    );
  });

  it("moves up only as far as it must to stay on the page, never above its top", () => {
    expect(place(rowAt(764, 700), { width: 296, height: 360 })).toMatch(
      /top: -168px; --sub-room: \d+px$/
    );
    expect(place(rowAt(764, 700), { width: 296, height: 2000 })).toMatch(
      /top: -692px; --sub-room: \d+px$/
    );
  });
});
