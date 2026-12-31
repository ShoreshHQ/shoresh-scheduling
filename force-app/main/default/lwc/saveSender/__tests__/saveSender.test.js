import { mayHaveMade, sendSave, OUTCOMES } from "c/saveSender";

const shown = [];
const said = [];
/** sendSave with the screen's fallback: what it would show when its own handler breaks. */
const send = (options, on) =>
  sendSave(
    {
      fallback: { notDone: "Drama wasn't added.", show: (w) => shown.push(w) },
      onceShown: {
        say: () => said.push("say"),
        focus: () => said.push("focus")
      },
      ...options
    },
    on
  );

jest.mock(
  "@salesforce/apex/ErrorCodes.keepFromScreen",
  () => ({ default: jest.fn(() => Promise.resolve(true)) }),
  { virtual: true }
);

const NO_ANSWER = { body: { message: "Disconnected or Canceled" } };
const REFUSED = {
  body: {
    message: "That name is already used. Pick another.",
    exceptionType: "System.AuraHandledException"
  }
};
const DONE_UNSHOWN = {
  body: {
    message: "Done, but the screen couldn't show it yet. Reload the page.",
    exceptionType: "System.AuraHandledException"
  }
};

function handlers() {
  return {
    saved: jest.fn(),
    doneUnshown: jest.fn(),
    cantTell: jest.fn(),
    refused: jest.fn()
  };
}

/** Exactly this one outcome was heard, once. */
function onlyHeard(on, name) {
  OUTCOMES.forEach((other) =>
    expect(on[other]).toHaveBeenCalledTimes(other === name ? 1 : 0)
  );
}

describe("sendSave (CORE-6.44)", () => {
  beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => console.error.mockRestore());

  it("CORE-6.44: refuses, before sending, a screen that leaves out an outcome or names one that isn't", async () => {
    const save = jest.fn(() => Promise.resolve(1));
    await Promise.all(
      OUTCOMES.map((name) => {
        const on = handlers();
        delete on[name];
        return expect(send({ save }, on)).rejects.toThrow(
          new RegExp(`missing ${name}`)
        );
      })
    );
    await expect(
      send({ save }, { ...handlers(), failed: jest.fn() })
    ).rejects.toThrow(/not an outcome: failed/);
    await expect(send({ save })).rejects.toThrow(TypeError);
    expect(save).not.toHaveBeenCalled();
  });

  it("CORE-6.44: saved: answered, then read again, then saved is heard with the answer", async () => {
    const order = [];
    const on = handlers();
    on.saved.mockImplementation(() => order.push("saved"));
    const kind = await send(
      {
        save: () => Promise.resolve("answer"),
        answered: (r) => order.push(`answered ${r}`),
        readAgain: () => order.push("read")
      },
      on
    );
    expect(kind).toBe("saved");
    expect(order).toEqual(["answered answer", "read", "saved"]);
    expect(on.saved).toHaveBeenCalledWith("answer");
    onlyHeard(on, "saved");
  });

  it("CORE-6.44: a save whose own answer is what the screen shows is not read again once answered", async () => {
    const on = handlers();
    const readAgain = jest.fn();
    await send(
      { save: () => Promise.resolve("week"), readAgain, answerShows: true },
      on
    );
    expect(readAgain).not.toHaveBeenCalled();
    expect(on.saved).toHaveBeenCalledWith("week");
    onlyHeard(on, "saved");
  });

  it("CORE-6.44: a save answered done whose read fails is done but not shown, never refused, and not read again", async () => {
    const on = handlers();
    const readAgain = jest.fn(() => Promise.reject(NO_ANSWER));
    const kind = await send(
      { save: () => Promise.resolve("answer"), readAgain },
      on
    );
    expect(kind).toBe("doneUnshown");
    expect(readAgain).toHaveBeenCalledTimes(1);
    const heard = on.doneUnshown.mock.calls[0][0];
    expect(heard.error).toBe(NO_ANSWER);
    expect(heard.result).toBe("answer");
    expect(await heard.read).toEqual({ ok: false, error: NO_ANSWER });
    onlyHeard(on, "doneUnshown");
  });

  it("CORE-6.44: the door's done-but-unshown answer is done: heard first, then read again once", async () => {
    const order = [];
    const on = handlers();
    on.doneUnshown.mockImplementation(({ read }) => {
      order.push("heard");
      return read.then((r) => order.push(`read ${r.ok}`));
    });
    const readAgain = jest.fn(() => {
      order.push("reading");
    });
    await send({ save: () => Promise.reject(DONE_UNSHOWN), readAgain }, on);
    expect(readAgain).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["heard", "reading", "read true"]);
    expect(on.doneUnshown.mock.calls[0][0].error).toBe(DONE_UNSHOWN);
    onlyHeard(on, "doneUnshown");

    const again = handlers();
    const failing = jest.fn(() => Promise.reject(NO_ANSWER));
    await send(
      { save: () => Promise.reject(DONE_UNSHOWN), readAgain: failing },
      again
    );
    expect(failing).toHaveBeenCalledTimes(1);
    expect(await again.doneUnshown.mock.calls[0][0].read).toEqual({
      ok: false,
      error: NO_ANSWER
    });
  });

  it("CORE-6.44: the online door's flagged answer is done but not shown", async () => {
    const on = handlers();
    const door = {
      doneUnshown: true,
      cause: { body: { message: "Disconnected or Canceled" } }
    };
    expect(await send({ save: () => Promise.reject(door) }, on)).toBe(
      "doneUnshown"
    );
    onlyHeard(on, "doneUnshown");
  });

  it("CORE-6.44: no answer is can't tell: heard before the one read, never refused", async () => {
    const order = [];
    const on = handlers();
    on.cantTell.mockImplementation(() => order.push("heard"));
    const readAgain = jest.fn(() => {
      order.push("reading");
    });
    expect(
      await send({ save: () => Promise.reject(NO_ANSWER), readAgain }, on)
    ).toBe("cantTell");
    expect(order).toEqual(["heard", "reading"]);
    expect(on.cantTell.mock.calls[0][0].error).toBe(NO_ANSWER);
    expect(await on.cantTell.mock.calls[0][0].read).toEqual({ ok: true });
    onlyHeard(on, "cantTell");
  });

  it("CORE-6.44: an answer that throws in the screen after sending is can't tell, never refused", async () => {
    const on = handlers();
    await send(
      { save: () => Promise.reject(new TypeError("x is not a function")) },
      on
    );
    expect(on.cantTell).toHaveBeenCalledTimes(1);
    onlyHeard(on, "cantTell");
  });

  it("CORE-6.44: a screen that breaks on the answer is done but not shown, never a failure", async () => {
    const on = handlers();
    const broke = new TypeError("x is not a function");
    const kind = await send(
      {
        save: () => Promise.resolve("answer"),
        answered: () => {
          throw broke;
        }
      },
      on
    );
    expect(kind).toBe("doneUnshown");
    expect(on.doneUnshown.mock.calls[0][0].error).toBe(broke);
    onlyHeard(on, "doneUnshown");
  });

  it("CORE-6.44: a handler that breaks never rejects the save, so saves after it still go", async () => {
    const on = handlers();
    on.saved.mockImplementation(() => {
      throw new TypeError("broke");
    });
    await expect(send({ save: () => Promise.resolve(1) }, on)).resolves.toBe(
      "broken"
    );
  });

  it("CORE-6.44: a read that doesn't happen (the screen has moved on) never counts as read", async () => {
    const on = handlers();
    await send(
      {
        save: () =>
          Promise.reject({ body: { message: "Disconnected or Canceled" } }),
        readAgain: () => null
      },
      on
    );
    expect((await on.cantTell.mock.calls[0][0].read).ok).toBe(false);
  });

  it("CORE-6.44: a break taking an answer that saved nothing is never said as done", async () => {
    shown.length = 0;
    const on = handlers();
    const outcome = await send(
      {
        save: () => Promise.resolve({ changed: ["Name"] }),
        nothingSaved: (answer) => answer.changed.length > 0,
        answered: () => {
          throw new TypeError("broke");
        }
      },
      on
    );
    expect(outcome).toBe("broken");
    expect(on.doneUnshown).not.toHaveBeenCalled();
    expect(shown[0]).toMatch(/^Drama wasn't added\./);
  });

  it("CORE-6.44: what an add may have made is never sent again: saved, done, can't tell, or a broken handler", () => {
    expect(
      ["saved", "doneUnshown", "cantTell", "broken"].every(mayHaveMade)
    ).toBe(true);
    expect(mayHaveMade("refused")).toBe(false);
    expect(mayHaveMade(null)).toBe(false);
  });

  it("CORE-6.44: refuses, before sending, a screen that would say nothing or send the cursor nowhere once shown", async () => {
    const save = jest.fn(() => Promise.resolve(1));
    const fallback = { notDone: "x", show: () => {} };
    await expect(sendSave({ save, fallback }, handlers())).rejects.toThrow(
      /onceShown/
    );
    await expect(
      sendSave({ save, fallback, onceShown: { say: () => {} } }, handlers())
    ).rejects.toThrow(/onceShown/);
    expect(save).not.toHaveBeenCalled();
  });

  it("CORE-6.44: done but not shown, then read again: the screen says its done words and places the cursor", async () => {
    said.length = 0;
    await send(
      {
        save: () =>
          Promise.reject({
            body: {
              message:
                "Done, but the screen couldn't show it yet. Reload the page.",
              exceptionType: "System.AuraHandledException"
            }
          }),
        readAgain: () => Promise.resolve()
      },
      handlers()
    );
    expect(said).toEqual(["say", "focus"]);
    said.length = 0;
    await send(
      {
        save: () =>
          Promise.reject({
            body: {
              message:
                "Done, but the screen couldn't show it yet. Reload the page.",
              exceptionType: "System.AuraHandledException"
            }
          }),
        readAgain: () => Promise.reject(new Error("no"))
      },
      handlers()
    );
    expect(said).toEqual([]);
  });

  it("CORE-6.44: refuses, before sending, a screen with no fallback for its own handler breaking", async () => {
    const save = jest.fn(() => Promise.resolve(1));
    await expect(
      sendSave(
        { save, onceShown: { say: () => {}, focus: () => {} } },
        handlers()
      )
    ).rejects.toThrow(/fallback/);
    expect(save).not.toHaveBeenCalled();
  });

  it("CORE-6.44: a break taking the answer is logged, and the Done line stays though the read works", async () => {
    const on = handlers();
    const readAgain = jest.fn(() => Promise.resolve());
    await send(
      {
        save: () => Promise.resolve("answer"),
        readAgain,
        answered: () => {
          throw new TypeError("broke");
        }
      },
      on
    );
    expect(readAgain).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalled();
    expect((await on.doneUnshown.mock.calls[0][0].read).ok).toBe(false);
  });

  it.each([
    ["saved", () => Promise.resolve(1), /^Done, but/],
    [
      "refused",
      () =>
        Promise.reject({
          body: {
            message: "That name is already used. Pick another.",
            exceptionType: "System.AuraHandledException"
          }
        }),
      /^Drama wasn't added\. That name is already used/
    ],
    [
      "cantTell",
      () => Promise.reject({ body: { message: "Disconnected or Canceled" } }),
      /^Shoresh can't tell whether Drama was added/
    ]
  ])(
    "CORE-6.44: a %s handler that breaks shows the screen's fallback words, never nothing",
    async (kind, save, words) => {
      shown.length = 0;
      const on = handlers();
      on[kind].mockImplementation(() => {
        throw new TypeError("broke");
      });
      const outcome = await send({ save }, on);
      expect(outcome).not.toBe("saved");
      expect(shown).toHaveLength(1);
      expect(shown[0]).toMatch(words);
    }
  );

  it("CORE-6.44: Shoresh's refusal is refused, with no read", async () => {
    const on = handlers();
    const readAgain = jest.fn();
    expect(
      await send({ save: () => Promise.reject(REFUSED), readAgain }, on)
    ).toBe("refused");
    expect(readAgain).not.toHaveBeenCalled();
    expect(on.refused).toHaveBeenCalledWith({ error: REFUSED });
    onlyHeard(on, "refused");
  });
});
