import {
  closeRefusal,
  errorMessage,
  floatRefusal,
  failed,
  outcomeKnown,
  refusedBecause,
  reasonOf,
  refusal,
  doneButUnshown,
  isDoneUnshown,
  saidWithCode,
  saveFailed,
  saveRefusedBecause,
  SUPPORT_EMAIL
} from "c/errors";
import keepFromScreen from "@salesforce/apex/ErrorCodes.keepFromScreen";
import { flush } from "test-support/flush";

jest.mock(
  "@salesforce/apex/ErrorCodes.keepFromScreen",
  () => ({ default: jest.fn(() => Promise.resolve()) }),
  { virtual: true }
);

// CORE-6.15: a support code, letters that can't be read as another, as ErrorCodes.cls makes them.
const CODE =
  / For support: ([ACDEFGHJKMNPQRTUVWXY34679]{3}-[ACDEFGHJKMNPQRTUVWXY34679]{3})\.$/;
/** The words without their support code; fails when there is none. */
function withoutCode(text) {
  expect(text).toMatch(CODE);
  return text.replace(CODE, "");
}

// Shapes as Lightning delivers them to a screen: an AuraHandledException (our own words), an
// exception our Apex didn't catch, and the platform's or the browser's own failures.
const ours = (message) => ({
  status: 500,
  body: { message, exceptionType: "System.AuraHandledException" }
});
const uncaught = {
  status: 500,
  body: {
    exceptionType: "System.DmlException",
    isUserDefinedException: false,
    message:
      "Insert failed. First exception on row 0; first error: FIELD_CUSTOM_VALIDATION_EXCEPTION, Ends before it starts: []",
    stackTrace: "Class.SetupSaves.save: line 41, column 1"
  }
};

let consoleError;
beforeEach(() => {
  consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  consoleError.mockRestore();
  keepFromScreen.mockClear();
});

describe("reasonOf", () => {
  it("shows Shoresh's own words as they are, wherever Salesforce puts them", () => {
    expect(
      reasonOf(ours('"Bunk 3": That name is already used. Pick another.'))
    ).toBe('"Bunk 3": That name is already used. Pick another.');
    expect(reasonOf({ body: { message: "Group A isn't at camp." } })).toBe(
      "Group A isn't at camp."
    );
    expect(reasonOf({ body: [{ message: "One." }, { message: "Two." }] })).toBe(
      "One. Two."
    );
    expect(reasonOf(refusal("Notes for “Swim” is too long."))).toBe(
      "Notes for “Swim” is too long."
    );
    expect(reasonOf("Not allowed.")).toBe("Not allowed.");
    // A camp's file name in an import's refusal (ImportRemovals) is its own words.
    expect(
      reasonOf(
        ours(
          "Swim is on Imported from MapleGrove.xlsx, so it can't be removed."
        )
      )
    ).toBe("Swim is on Imported from MapleGrove.xlsx, so it can't be removed.");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("never shows Salesforce or code text: the why is 'Try again.' and the detail goes to the console", () => {
    const raw = [
      uncaught,
      // An uncaught type, even with plain-looking text.
      {
        body: {
          exceptionType: "System.NullPointerException",
          message: "Attempt to de-reference a null object"
        }
      },
      // Platform words that arrive without a type.
      { body: { message: "FIELD_CUSTOM_VALIDATION_EXCEPTION, Ends early" } },
      { body: { message: "Week__c: bad value" } },
      { body: { message: "Script-thrown exception" } },
      { body: { message: "An internal server error has occurred" } },
      { body: { message: "Disconnected or Canceled" } },
      // Seen in the test org: an Apex method the page asked for that isn't there.
      {
        body: {
          message:
            "No apex action available for GeneratedScheduleController.getInputs"
        }
      },
      { body: [{ message: "One." }, { message: "UNKNOWN_EXCEPTION" }] },
      // The browser's own errors.
      new TypeError("Cannot read properties of undefined (reading 'id')"),
      new Error("Plain"),
      // Nothing to read.
      null,
      {},
      { body: [{}] },
      { body: [] },
      ""
    ];
    raw.forEach((error) => {
      expect(withoutCode(reasonOf(error))).toBe("Try again.");
    });
    expect(consoleError).toHaveBeenCalledTimes(raw.length);
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), uncaught);
  });

  it("a camp too big for one request says so, and that trying again won't help", () => {
    const tooBig = [
      {
        body: {
          exceptionType: "System.LimitException",
          message: "Too many SOQL queries: 101"
        }
      },
      { body: { message: "Apex CPU time limit exceeded" } },
      { body: [{ message: "Too many DML rows: 10001" }] }
    ];
    tooBig.forEach((error) => {
      expect(
        withoutCode(failed("That import could not be undone.", error))
      ).toBe(
        `That import could not be undone. This camp is bigger than Salesforce lets Shoresh handle in one go, so trying again won't help. Open Help in Settings, or write to ${SUPPORT_EMAIL}.`
      );
    });
    expect(consoleError).toHaveBeenCalledTimes(tooBig.length);
  });

  it("names in quotes are the camp's own words, whatever they hold", () => {
    expect(reasonOf(ours('"BUNK_A" isn\'t at camp then.'))).toBe(
      '"BUNK_A" isn\'t at camp then.'
    );
  });
});

// Word walk W4: one clause naming what failed, never "Not saved. Nothing was saved. Your
// changes are still here."
describe("failed", () => {
  it("says what didn't happen, then why", () => {
    expect(
      failed(
        "Bunks not saved.",
        ours('"Bunk 3": That name is already used. Pick another.')
      )
    ).toBe(
      'Bunks not saved. "Bunk 3": That name is already used. Pick another.'
    );
  });

  // CORE-6.18: a camp's names may hold a full stop; the subject is never cut at one.
  it("CORE-6.18: says what didn't happen whole, a name with a full stop in it included", () => {
    expect(
      withoutCode(failed("Dr. Seuss Day wasn't put on a day.", uncaught))
    ).toBe("Dr. Seuss Day wasn't put on a day. Try again.");
    expect(
      withoutCode(failed("Week 1. Rainy plan wasn't saved.", uncaught))
    ).toBe("Week 1. Rainy plan wasn't saved. Try again.");
    expect(
      withoutCode(refusedBecause("St. Louis trip wasn't saved.", uncaught))
    ).toBe("St. Louis trip wasn't saved. Try again.");
  });

  it("when the reason isn't ours, says what didn't happen and to try again", () => {
    expect(withoutCode(failed("Swim wasn't saved.", uncaught))).toBe(
      "Swim wasn't saved. Try again."
    );
    expect(withoutCode(failed("Week 1 couldn't be opened.", null))).toBe(
      "Week 1 couldn't be opened. Try again."
    );
    // A name in quotes may hold a full stop.
    expect(withoutCode(failed('"Week 1." not deleted.', uncaught))).toBe(
      '"Week 1." not deleted. Try again.'
    );
  });

  it("a change made but not shown yet keeps saying it was done", () => {
    expect(
      failed(
        "Done, but the screen couldn't show it yet. Reload the page.",
        ours("That is no longer there.")
      )
    ).toBe(
      "Done, but the screen couldn't show it yet. Reload the page. That is no longer there."
    );
  });

  it("a fallback passed along from errorMessage isn't said twice", () => {
    const said = errorMessage(uncaught);
    const shown = failed("Swim wasn't saved.", refusal(said));
    expect(withoutCode(shown)).toBe("Swim wasn't saved. Try again.");
    expect(shown.match(CODE)[1]).toBe(said.match(CODE)[1]);
  });
});

describe("refusedBecause", () => {
  it("Shoresh's own reason is said alone, where its place names what failed", () => {
    expect(
      refusedBecause(
        "Bunks not saved.",
        ours('"Bunk 3": That name is already used. Pick another.')
      )
    ).toBe('"Bunk 3": That name is already used. Pick another.');
  });

  it("otherwise says what didn't happen, as failed() does", () => {
    expect(withoutCode(refusedBecause("Bunks not saved.", uncaught))).toBe(
      "Bunks not saved. Try again."
    );
    expect(
      withoutCode(
        refusedBecause("Bunks not saved.", refusal(errorMessage(uncaught)))
      )
    ).toBe("Bunks not saved. Try again.");
    const limit = { body: { message: "Apex CPU time limit exceeded" } };
    expect(
      refusedBecause("Bunks not saved.", refusal(errorMessage(limit)))
    ).toMatch(/^Bunks not saved\. This camp is bigger than Salesforce/);
    expect(
      refusedBecause(
        "Done, but the screen couldn't show it yet. Reload the page.",
        ours("No.")
      )
    ).toBe("Done, but the screen couldn't show it yet. Reload the page. No.");
  });
});

describe("errorMessage", () => {
  it("with no subject to put in front, the fallback says nothing happened", () => {
    expect(withoutCode(errorMessage(uncaught))).toBe(
      "That didn't work. Try again."
    );
    expect(errorMessage(ours("That option can't be built."))).toBe(
      "That option can't be built."
    );
  });
});

describe("outcomeKnown (INGEST-1.9)", () => {
  it("is known for Shoresh's own words, its server's coded answer and Salesforce's limit; not for no answer", () => {
    expect(outcomeKnown(ours("Two things at Lunch for Bunk 1."))).toBe(true);
    expect(
      outcomeKnown(
        ours("Shoresh couldn't tell why. Try again. For support: K7Q-4MX.")
      )
    ).toBe(true);
    expect(outcomeKnown(refusal("That cell can't hold it."))).toBe(true);
    expect(
      outcomeKnown({
        body: {
          exceptionType: "System.LimitException",
          message: "Apex CPU time limit exceeded"
        }
      })
    ).toBe(true);
    expect(outcomeKnown(new Error("timed out"))).toBe(false);
    expect(
      outcomeKnown({ body: { message: "Disconnected or Canceled" } })
    ).toBe(false);
  });

  it("CORE-6.25: any exception Apex answered with is known: it threw, so all of it was undone", () => {
    expect(outcomeKnown(uncaught)).toBe(true);
    for (const exceptionType of [
      "System.DmlException",
      "System.NullPointerException",
      "System.QueryException",
      "System.ListException",
      "System.JSONException",
      "MyNamespace.CustomException"
    ]) {
      expect(
        outcomeKnown({
          status: 500,
          body: { exceptionType, message: "Script-thrown exception" }
        })
      ).toBe(true);
    }
    expect(
      outcomeKnown({
        body: [
          { exceptionType: "System.DmlException", message: "x" },
          { exceptionType: "System.QueryException", message: "y" }
        ]
      })
    ).toBe(true);
  });

  it("CORE-6.25: an Apex method the server doesn't have is known: nothing ran", () => {
    expect(
      outcomeKnown({
        body: {
          message:
            "No apex action available for ElectiveSeatsController.clearElectives"
        }
      })
    ).toBe(true);
  });

  it("CORE-6.25: no answer, a script error, or a sign-in that ended is unknown", () => {
    expect(outcomeKnown(new Error("timed out"))).toBe(false);
    expect(outcomeKnown(new TypeError("x is not a function"))).toBe(false);
    expect(
      outcomeKnown({ body: { message: "Disconnected or Canceled" } })
    ).toBe(false);
    expect(outcomeKnown({ status: 0, body: { message: "" } })).toBe(false);
    expect(outcomeKnown({ body: { exceptionType: "" } })).toBe(false);
    expect(
      outcomeKnown({
        status: 401,
        body: {
          exceptionType: "System.SecurityException",
          message: "Session expired or invalid"
        }
      })
    ).toBe(false);
    expect(
      outcomeKnown({ body: { message: "INVALID_SESSION_ID: Session expired" } })
    ).toBe(false);
  });
});

describe("saveFailed (CORE-6.25)", () => {
  const dropped = () => ({ body: { message: "Disconnected or Canceled" } });

  it("CORE-6.25: with no answer a save may have been done, so it says it can't tell, never that it wasn't", () => {
    for (const error of [dropped(), new Error("timed out")]) {
      const said = saveFailed("Seats weren't assigned.", error);
      expect(withoutCode(said)).toBe(
        "Shoresh can't tell whether Seats were assigned. Reload the page to see whether it went through before trying again."
      );
      expect(said).not.toMatch(/weren't assigned|Try again\./);
    }
    expect(
      withoutCode(
        saveFailed("Seats weren't assigned.", dropped(), {
          whether: "Assign seats for Chugim · Week 1 was done"
        })
      )
    ).toBe(
      "Shoresh can't tell whether Assign seats for Chugim · Week 1 was done. Reload the page to see whether it went through before trying again."
    );
    expect(
      withoutCode(
        saveFailed("Nothing was saved.", dropped(), {
          look: "Look at Roots before adding these files again."
        })
      )
    ).toBe(
      "Shoresh can't tell whether this was done. Look at Roots before adding these files again."
    );
  });

  it("CORE-6.25: it names what may have been done, from what didn't happen when that says it plainly", () => {
    const named = (notDone) =>
      withoutCode(saveFailed(notDone, dropped())).replace(
        / Reload the page.*$/,
        ""
      );
    expect(named("Week 1 wasn't rebuilt.")).toBe(
      "Shoresh can't tell whether Week 1 was rebuilt."
    );
    expect(named("Week 1 was not published.")).toBe(
      "Shoresh can't tell whether Week 1 was published."
    );
    expect(named("The open cells weren't filled.")).toBe(
      "Shoresh can't tell whether the open cells were filled."
    );
    expect(named('"Dr. Seuss Day" wasn\'t put on a day.')).toBe(
      'Shoresh can\'t tell whether "Dr. Seuss Day" was put on a day.'
    );
    // A generic phrase's opening word goes to lower case; a name keeps its own (review of #641).
    expect(named("That version wasn't deleted.")).toBe(
      "Shoresh can't tell whether that version was deleted."
    );
    expect(named("This change wasn't kept.")).toBe(
      "Shoresh can't tell whether this change was kept."
    );
    expect(named("The Big Hike wasn't put on a day.")).toBe(
      "Shoresh can't tell whether The Big Hike was put on a day."
    );
    expect(named('"The camp fair" wasn\'t set up.')).toBe(
      'Shoresh can\'t tell whether "The camp fair" was set up.'
    );
    expect(named("Not finalized.")).toBe(
      "Shoresh can't tell whether this was done."
    );
  });

  it("CORE-6.25: a refusal, Salesforce's limit, or a save never sent says what didn't happen, then why", () => {
    expect(saveFailed("Not finalized.", ours("Assign Again first."))).toBe(
      "Not finalized. Assign Again first."
    );
    expect(
      saveFailed("Not finalized.", refusal("That cell can't hold it."))
    ).toBe("Not finalized. That cell can't hold it.");
    expect(withoutCode(saveFailed("Not finalized.", uncaught))).toBe(
      "Not finalized. Try again."
    );
    expect(
      saveFailed("Nothing was saved.", {
        body: {
          exceptionType: "System.LimitException",
          message: "Apex CPU time limit exceeded"
        }
      })
    ).toMatch(/^Nothing was saved\. This camp is bigger than Salesforce/);
    expect(
      withoutCode(saveFailed("Nothing was saved.", dropped(), { sent: false }))
    ).toBe("Nothing was saved. Try again.");
  });

  it("CORE-6.25: a save the server took to go on in the background can't be told, whatever stopped the following", () => {
    expect(
      saveFailed("Nothing was cleared.", ours("You can't open this."), {
        accepted: true
      })
    ).toBe(
      "Shoresh can't tell whether this was done. Reload the page to see whether it went through before trying again."
    );
  });

  it("CORE-6.25: one error keeps one support code, and the in-place why follows the same rule", () => {
    const error = dropped();
    const first = saveFailed("Bunks not saved.", error);
    expect(saveRefusedBecause("Bunks not saved.", error)).toBe(first);
    expect(keepFromScreen).toHaveBeenCalledTimes(0);
    expect(
      saveRefusedBecause(
        "Bunks not saved.",
        ours('"Bunk 3": That name is already used. Pick another.')
      )
    ).toBe('"Bunk 3": That name is already used. Pick another.');
  });
});

describe("done but not shown is never said as not done (CORE-6.44)", () => {
  const DONE = {
    body: {
      message: "Done, but the screen couldn't show it yet. Reload the page.",
      exceptionType: "System.AuraHandledException"
    }
  };
  it("CORE-6.44: saveFailed and saveRefusedBecause say only the Done line", () => {
    expect(saveFailed("Week 1 wasn't rebuilt.", DONE)).toBe(
      "Done, but the screen couldn't show it yet. Reload the page."
    );
    expect(saveRefusedBecause("Week 1 wasn't rebuilt.", DONE)).toBe(
      "Done, but the screen couldn't show it yet. Reload the page."
    );
  });
  it("CORE-6.44: a refusal that only starts with Done, a camp's name, is a refusal", () => {
    const named = {
      body: {
        message: "Done Day is already used. Pick another.",
        exceptionType: "System.AuraHandledException"
      }
    };
    expect(isDoneUnshown(named)).toBe(false);
    expect(isDoneUnshown(DONE)).toBe(true);
  });
});

describe("the online door's done-but-unshown answer (CORE-6.44)", () => {
  // door/shared/errors.ts shownAfter: kept, then the read back failed.
  const DOOR = { doneUnshown: true };
  const DONE_LINE =
    "Done, but the screen couldn't show it yet. Reload the page.";
  it("CORE-6.44: the door's flag alone is done but not shown, said as done everywhere", () => {
    expect(isDoneUnshown(DOOR)).toBe(true);
    expect(reasonOf(DOOR)).toBe(DONE_LINE);
    expect(errorMessage(DOOR)).toBe(DONE_LINE);
    expect(failed("Week 1 wasn't rebuilt.", DOOR)).toBe(DONE_LINE);
    expect(saveFailed("Week 1 wasn't rebuilt.", DOOR)).toBe(DONE_LINE);
    expect(saveRefusedBecause("Week 1 wasn't rebuilt.", DOOR)).toBe(DONE_LINE);
  });
  it("CORE-6.44: the door's done answer keeps the support code of what stopped the read", () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const door = { doneUnshown: true, cause: new Error("read back broke") };
    const withCode =
      /^Done, but the screen couldn't show it yet\. Reload the page\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\.$/;
    [
      reasonOf(door),
      errorMessage(door),
      failed("Week 1 wasn't rebuilt.", door),
      saveFailed("Week 1 wasn't rebuilt.", door),
      saveRefusedBecause("Week 1 wasn't rebuilt.", door),
      doneButUnshown(door)
    ].forEach((said) => expect(said).toMatch(withCode));
    console.error.mockRestore();
  });
});

describe("doneButUnshown and saidWithCode (CORE-6.25)", () => {
  it("CORE-6.25: a save done whose screen couldn't be read again says it was done, with only the support code", () => {
    const said = doneButUnshown({
      body: { message: "Disconnected or Canceled" }
    });
    expect(withoutCode(said)).toBe(
      "Done, but the screen couldn't show it yet. Reload the page."
    );
    expect(said).not.toMatch(/Try again/);
    expect(doneButUnshown(ours("Offline."))).toBe(
      "Done, but the screen couldn't show it yet. Reload the page."
    );
    expect(
      withoutCode(
        doneButUnshown(
          new Error("x"),
          "Week 1 was updated, but couldn't be shown just now."
        )
      )
    ).toBe("Week 1 was updated, but couldn't be shown just now.");
  });

  it("a plain statement keeps only the support code, never Try again", () => {
    expect(withoutCode(saidWithCode("Those couldn't be read.", uncaught))).toBe(
      "Those couldn't be read."
    );
  });
});

describe("support codes (CORE-6.15)", () => {
  it("Shoresh's own words carry no code, and nothing is kept for them", async () => {
    expect(reasonOf(ours("Group A isn't at camp."))).toBe(
      "Group A isn't at camp."
    );
    await flush();
    expect(keepFromScreen).not.toHaveBeenCalled();
  });

  it("a code the server already gave is shown as it came, not given a second one", async () => {
    const fromServer = ours(
      "Shoresh couldn't tell why. Try again. For support: K7Q-4MX."
    );
    expect(failed("Swim wasn't saved.", fromServer)).toBe(
      "Swim wasn't saved. Shoresh couldn't tell why. Try again. For support: K7Q-4MX."
    );
    await flush();
    expect(keepFromScreen).not.toHaveBeenCalled();
  });

  it("CORE-6.15: a screen's code Salesforce couldn't keep is said so in the console", async () => {
    keepFromScreen.mockImplementationOnce(() => Promise.resolve(false));
    const code = reasonOf({
      body: { message: "Disconnected or Canceled" }
    }).match(CODE)[1];
    await flush();
    expect(consoleError).toHaveBeenCalledWith(
      `Shoresh ${code}: not kept in this camp's Salesforce.`
    );
  });

  it("a problem the screen met on its own is kept under the code it shows", async () => {
    const dropped = { body: { message: "Disconnected or Canceled" } };
    const code = reasonOf(dropped).match(CODE)[1];
    await flush();
    expect(keepFromScreen).toHaveBeenCalledTimes(1);
    const sent = keepFromScreen.mock.calls[0][0];
    expect(sent.code).toBe(code);
    expect(sent.detail).toContain("Disconnected or Canceled");
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining(code),
      dropped
    );
  });

  it("one error shown twice keeps one code; two errors get two", async () => {
    const one = new Error("Plain");
    const first = reasonOf(one).match(CODE)[1];
    expect(failed("Swim wasn't saved.", one).match(CODE)[1]).toBe(first);
    expect(reasonOf(new Error("Plain")).match(CODE)[1]).not.toBe(first);
    await flush();
    expect(keepFromScreen).toHaveBeenCalledTimes(2);
  });

  it("the code is still shown when it can't be kept (no connection)", async () => {
    keepFromScreen.mockImplementationOnce(() =>
      Promise.reject(new Error("offline"))
    );
    expect(withoutCode(reasonOf(new Error("Plain")))).toBe("Try again.");
    await flush();
  });
});

// Word walk W4 review: one floating refusal at a time, and Close never loses the cursor.
describe("the floating refusal", () => {
  /** A screen with a floating refusal, as the components keep one. */
  function screen() {
    return {
      shown: null,
      get error() {
        return this.shown;
      },
      set error(message) {
        floatRefusal(this, message, this.shown);
        this.shown = message || null;
      }
    };
  }
  function button(id) {
    const el = document.createElement("button");
    el.dataset.id = id;
    document.body.appendChild(el);
    return el;
  }
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("a newer one puts the older away, so two never sit on top of each other", () => {
    const page = screen();
    const importScreen = screen();
    page.error = "Weeks not added. No dates.";
    importScreen.error = "Nothing was saved. Locked.";
    expect(page.error).toBeNull();
    expect(importScreen.error).toBe("Nothing was saved. Locked.");
    page.error = "Couldn't open the camp setup. Try again.";
    expect(importScreen.error).toBeNull();
  });

  it("Close goes back to the control that caused it", () => {
    const save = button("save");
    const owner = screen();
    save.focus();
    owner.error = "Nothing was saved. Locked.";
    button("error-close").focus();
    closeRefusal(owner, () => button("heading"));
    expect(owner.error).toBeNull();
    expect(document.activeElement).toBe(save);
  });

  it("Close goes to the heading when that control is gone", () => {
    const save = button("save");
    const owner = screen();
    save.focus();
    owner.error = "Nothing was saved. Locked.";
    button("error-close").focus();
    save.remove();
    const heading = button("heading");
    closeRefusal(owner, () => heading);
    expect(document.activeElement).toBe(heading);
  });
});
