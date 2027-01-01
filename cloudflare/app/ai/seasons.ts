/** The seasons an AI can name, and the one it means (Apex AgentSeasons, OutgoingRows, SeasonsNamed, SeasonToOpen). */
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type { CampInTab } from "../door/shared/camp.ts";
import { campRows } from "../door/setup/seasons.ts";
import { setupWordsOf } from "../door/shared/words.ts";
import { foundByName, notNamed, sameNameSaid } from "./names.ts";
import type { Opened } from "./opened.ts";
import { Refused } from "./refused.ts";

const NONE_YET = "Shoresh has no season you can see yet.";

const nameOf = ({ season }: SeasonSetup): string => season.name;

/** "Seasons you can see: Summer 2026, Summer 2025 (archived)." */
function seasonsSaid(camp: CampInTab, seasons: readonly SeasonSetup[]): string {
  const names = seasons.map(
    ({ season: { id, name } }) =>
      `${name}${camp.isArchived(id) ? " (archived)" : ""}`
  );
  return names.length === 0
    ? NONE_YET
    : `Seasons you can see: ${names.join(", ")}.`;
}

/** Today where this computer is, as a season's dates are written. */
const today = (): string => new Date().toLocaleDateString("en-CA");

/** The season the screens open on, unless that isn't plainly one: two start together, or two haven't ended. */
function seasonToOpen(
  camp: CampInTab,
  seasons: readonly SeasonSetup[]
): SeasonSetup {
  const its = seasons.filter(({ season }) => !camp.isArchived(season.id));
  const [first, second] = its;
  const notEnded = its.filter(({ season }) => season.endDate >= today()).length;
  if (
    first !== undefined &&
    first.season.startDate !== second?.season.startDate &&
    notEnded <= 1
  ) {
    return first;
  }
  throw new Refused(
    seasons.length === 0
      ? NONE_YET
      : `Say which season (season)${
          notEnded > 1
            ? ": more than one hasn't ended yet, so Shoresh doesn't pick one. "
            : ". "
        }${seasonsSaid(camp, seasons)}`
  );
}

/** The seasons a name finds: capitals never make it another (WEEK-1.8), and its camp may follow in brackets. */
async function seasonsNamed(
  camp: CampInTab,
  seasons: readonly SeasonSetup[],
  asked: string
): Promise<readonly SeasonSetup[]> {
  const same = seasons.filter(
    (one) => nameOf(one).toLowerCase() === asked.toLowerCase()
  );
  const found = same.length > 0 ? same : foundByName(seasons, asked, nameOf);
  const [, name = "", campName = ""] =
    /^(.*\S)\s*\(([^()]*)\)$/.exec(asked) ?? [];
  if (found.length > 0 || name === "") {
    return found;
  }
  const here = foundByName(await campRows(camp), campName, (row) =>
    String(row["Name"])
  );
  return here.length > 0 ? foundByName(seasons, name, nameOf) : [];
}

/** The season of this name, or with none the one the screens open on; never one picked between two. */
export async function seasonCalled(
  { here: { camp } }: Opened,
  asked: string
): Promise<SeasonSetup> {
  const seasons = await camp.seasons();
  if (asked === "") {
    return seasonToOpen(camp, seasons);
  }
  const [found, ...more] = await seasonsNamed(camp, seasons, asked);
  if (found === undefined) {
    throw notNamed(asked, [], {
      one: "season",
      things: "seasons",
      where: " that you can see",
      there: seasonsSaid(camp, seasons)
    });
  }
  if (more.length > 0) {
    const { pIn } = setupWordsOf(await camp.campWords());
    throw new Refused(
      `${sameNameSaid([found, ...more].map(nameOf), pIn("Season")).replace(/ Nothing was changed\.$/, "")} Say which, as written here.`
    );
  }
  return found;
}

/** list_seasons (API-1.24): every season with its weeks and programs, and the one the screens open on. */
export async function listSeasons({ here: { camp } }: Opened): Promise<object> {
  const seasons = await camp.seasons();
  const camps = (await campRows(camp)).map(({ Name }) => String(Name));
  let opensOn: string | null = null;
  try {
    opensOn = nameOf(seasonToOpen(camp, seasons));
  } catch (error) {
    if (!(error instanceof Refused)) {
      throw error;
    }
  }
  return {
    opens_on: opensOn,
    seasons: seasons.map(({ season, weeks, programs }) => ({
      season: season.name,
      camp: camps[0] ?? null,
      start_date: season.startDate,
      end_date: season.endDate,
      short_week: season.shrinkShortWeek ? "lower" : "keep",
      weeks: weeks.map(({ name }) => name),
      programs: programs.map(({ name }) => name),
      ...(camp.isArchived(season.id) && { archived: true })
    })),
    camps
  };
}
