/** The bar's place for messages: which of several shows. */
import { NotePlace } from "../notePlace";

function place() {
  const lost = jest.fn();
  const all = new NotePlace(lost);
  const shown = [];
  const note = (words, alert = false, button = false) => {
    const one = {
      alert,
      button,
      show: (is) => {
        shown[words] = is;
        return !is && !!one.hasKeys;
      }
    };
    all.come({ detail: one, stopPropagation: () => {} });
    return one;
  };
  return {
    lost,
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

  it("says when the one it puts behind had the keys, and only then", () => {
    const { note, lost } = place();
    const older = note("Cleared Monday");
    note("Copied");
    expect(lost).not.toHaveBeenCalled();
    older.left();
    const undo = note("Rainy Tuesday");
    undo.hasKeys = true;
    note("Copied again");
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it("a problem's Reload is not hidden by a newer problem without a button, which shows after it", () => {
    const { note, shown } = place();
    const conflict = note("Someone else saved this week", true, true);
    note("Couldn't save", true);
    expect(shown()).toEqual(["Someone else saved this week"]);
    conflict.show(false);
    conflict.left();
    expect(shown()).toEqual(["Couldn't save"]);
  });
});
