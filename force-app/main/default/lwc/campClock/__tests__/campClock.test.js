import { campZone, minutesOf, setCampZone } from "c/campClock";
import { nameDaysFor } from "c/importEngine";
import { FIELD, PARENT } from "c/schema";

/** A season as the setup hands it on, with its camp's time zone. */
const inZone = (zone) => ({
  season: { [PARENT.Season.Camp]: { [FIELD.Camp.TimeZone]: zone } }
});

describe("c-camp-clock", () => {
  afterEach(() => setCampZone(null));

  it("CORE-6.11: a time is said on the camp's clock once its season is read, and on the person's own Salesforce clock when the camp has none", () => {
    const at = "2026-10-18T18:40:00.000Z";
    const said = () =>
      new Date(at).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: campZone()
      });
    nameDaysFor(inZone("America/Los_Angeles"));
    expect(said()).toBe("Oct 18, 11:40 AM");
    nameDaysFor(inZone("America/New_York"));
    expect(said()).toBe("Oct 18, 2:40 PM");
    // As Apex's CampClock falls back (word walk W6): Jest's Salesforce user is in Los Angeles.
    nameDaysFor({ season: {} });
    expect(campZone()).toBe("America/Los_Angeles");
  });

  it("minutesOf reads a time block's milliseconds or a plan's \"HH:mm\" as minutes past midnight, and anything else as null", () => {
    // Recorded from the three screens' own copies before they shared this one.
    const answers = [
      [32400000, 540],
      [0, 0],
      [45000, 1],
      [59999, 1],
      [30000, 1],
      [-60000, -1],
      ["09:30", 570],
      ["9:05", 545],
      ["23:59", 1439],
      ["24:00", 1440],
      ["12:30:15", 750],
      ["09:30:00.000Z", 570],
      ["09:30:00.000", 570],
      ["", null],
      [" 09:30", null],
      ["ab", null],
      ["9:5", null],
      ["099:30", null],
      [null, null],
      [undefined, null],
      [true, null],
      [{}, null]
    ];
    for (const [input, minutes] of answers) {
      expect(minutesOf(input)).toBe(minutes);
    }
    expect(minutesOf(NaN)).toBeNaN();
  });
});
