/**
 * A camp's records: one Durable Object for the whole camp, in the camp's own Cloudflare account.
 * It answers one request at a time from its own SQLite, so nothing changes under a read or a save.
 */
import { DurableObject } from "cloudflare:workers";
import { refused, type Answer } from "../../screens/records/failure.ts";
import { change, whatToRead } from "../../screens/records/records.ts";
import { readAs, type Shape } from "../../screens/records/shape.ts";
import { CampWeeks } from "./camp-week.ts";
import { core } from "./engine.ts";
import { migrate } from "./migrations.ts";
import type { Who } from "./who.ts";

const UNEXPLAINED = { failure: { kind: "unexplained" } };

export class Camp extends DurableObject {
  readonly #weeks: CampWeeks;
  /** Whether its tables are the ones this code reads (migrations.ts). */
  readonly #tables: "ready" | "newer" | "broken";

  constructor(state: DurableObjectState, env: object) {
    super(state, env);
    try {
      this.#tables = migrate(state.storage) ? "ready" : "newer";
    } catch (error) {
      // The step that failed was put back; it is tried again when the camp next starts.
      console.error(
        "The camp's tables could not be brought up to date:",
        error
      );
      this.#tables = "broken";
    }
    this.#weeks = new CampWeeks(state.storage, core);
  }

  /** Each takes the request's text and gives the reply's, so it crosses to the Worker as it is. */
  read(request: string): string {
    return this.#reply(request, whatToRead, (what) => this.#weeks.read(what));
  }

  save(request: string, who: Who): string {
    return this.#reply(request, change, (asked) =>
      this.#weeks.save(asked, who)
    );
  }

  #reply<T>(
    request: string,
    shape: Shape<T>,
    work: (asked: T) => Answer<object>
  ): string {
    if (this.#tables !== "ready") {
      return JSON.stringify(
        this.#tables === "newer" ? refused("savedByNewerShoresh") : UNEXPLAINED
      );
    }
    let json: unknown;
    try {
      json = JSON.parse(request);
    } catch {
      return JSON.stringify(refused("requestNotJson"));
    }
    try {
      const asked = readAs(shape, json);
      return JSON.stringify("failure" in asked ? asked : work(asked.answer));
    } catch (error) {
      // Nothing was written. Why stays in the camp's own log; the caller hears only that it failed.
      console.error("A camp records request failed:", error);
      return JSON.stringify(UNEXPLAINED);
    }
  }
}
