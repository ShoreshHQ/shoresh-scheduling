/** The bar's place for messages: which of several shows. */
import { NotePlace } from "../notePlace";

function place() {
  const all = new NotePlace();
  const shown = [];
  const note = (words, alert = false, onlyWay = false) => {
    const one = {
      alert,
      onlyWay,
      show: (is) => {
        shown[words] = is;
      }
    };
    all.come({ detail: one, stopPropagation: () => {} });
    return one;
  };
  return {
    note,
    again: (one) => all.come({ detail: one, stopPropagation: () => {} }),
    shown: () => Object.keys(shown).filter((words) => shown[words])
  };
}

describe("the bar's place for messages", () => {
  it("shows the newest alone, and the one before it once that goes", () => {
    const { note, shown } = place();
    note("Rainy Monday");
    const copied = note("Copied Swim");
    expect(shown()).toEqual(["Copied Swim"]);
    copied.show(false);
    copied.left();
    expect(shown()).toEqual(["Rainy Monday"]);
  });

  it("one that says something new is the newest", () => {
    const { note, again, shown } = place();
    const first = note("Cleared");
    note("Copied");
    again(first);
    expect(shown()).toEqual(["Cleared"]);
  });

  it("a problem keeps the place from an ordinary message, not from a newer problem", () => {
    const { note, shown } = place();
    note("Someone else saved this week", true);
    note("Copied");
    expect(shown()).toEqual(["Someone else saved this week"]);
    note("Couldn't save", true);
    expect(shown()).toEqual(["Couldn't save"]);
  });

  it("one that has focus keeps the place, a problem or not, until focus leaves it", () => {
    const { note, shown } = place();
    const undo = note("Cleared Monday");
    undo.held = true;
    note("Copied");
    expect(shown()).toEqual(["Cleared Monday"]);
    note("Nothing was restored", true, true);
    expect(shown()).toEqual(["Cleared Monday"]);
    undo.held = false;
    undo.freed();
    expect(shown()).toEqual(["Nothing was restored"]);
  });

  it("one that goes while it has focus gives its place to the newest", () => {
    const { note, shown } = place();
    const undo = note("Cleared Monday");
    undo.held = true;
    note("Copied");
    undo.show(false);
    undo.left();
    expect(shown()).toEqual(["Copied"]);
  });

  it("one that holds the only way on keeps the place from an ordinary message, and comes back after a problem", () => {
    const { note, shown } = place();
    note("Rebuilt Week 1", false, true);
    note("Copied");
    expect(shown()).toEqual(["Rebuilt Week 1"]);
    const failed = note("Couldn't publish", true);
    expect(shown()).toEqual(["Couldn't publish"]);
    failed.show(false);
    failed.left();
    expect(shown()).toEqual(["Rebuilt Week 1"]);
  });

  it("a problem that holds the only way on keeps the place from a newer problem", () => {
    const { note, shown } = place();
    note("Nothing was restored", true, true);
    note("Couldn't download", true);
    note("Copied");
    expect(shown()).toEqual(["Nothing was restored"]);
  });
});
