/**
 * Every action's web address has its Apex class; no class keeps a version of its own for an AI
 * change (API-1.148); and an action whose description promises undo_last_change is one the
 * screen undoes: a hand edit or a build (API-1.14). Reads the Apex source; no Salesforce here.
 */
const fs = require("fs");
const path = require("path");
const {
  CAPABILITIES,
  byName,
  ASKS_FIRST_SAID,
  ASKS_ON_SCREEN
} = require("../capabilities");
const { tools } = require("../mcp");

const CLASSES = path.join(__dirname, "../../force-app/main/default/classes");

// Each class's source, without its tests.
const sources = new Map(
  fs
    .readdirSync(CLASSES)
    .filter((file) => file.endsWith(".cls") && !file.endsWith("Test.cls"))
    .map((file) => [
      file.slice(0, -4),
      fs.readFileSync(path.join(CLASSES, file), "utf8")
    ])
);

// The class at each web address (/v1/<api>).
const atAddress = new Map();
for (const [name, source] of sources) {
  const mapping = /urlMapping='\/v1\/([^'/*]+)'/.exec(source);
  if (mapping) atAddress.set(mapping[1], name);
}

// What a description says when undo_last_change is that action's Undo.
const PROMISES_UNDO =
  /undo_last_change (takes it back|switches the day back|brings it back)/i;

describe("actions and their Apex", () => {
  it.each(CAPABILITIES.map((capability) => [capability.name, capability]))(
    "%s has a class at its web address",
    (name, capability) => {
      expect(atAddress.get(capability.api)).toBeDefined();
    }
  );

  // API-1.148: an AI change leaves exactly what the screen leaves, so no class keeps a version of
  // its own (the old "Through an agent" mark) or saves anything for Undo in Salesforce.
  it.each([...sources.keys()].map((name) => [name]))(
    "API-1.148: %s keeps no version marked Through an agent",
    (name) => {
      expect(sources.get(name)).not.toMatch(
        /ThroughAgent|THROUGH_AGENT|keepBefore/
      );
    }
  );

  const undone = CAPABILITIES.filter((capability) =>
    PROMISES_UNDO.test(capability.description)
  );

  it("finds the actions that promise an Undo", () => {
    expect(undone.map((capability) => capability.name)).toEqual(
      expect.arrayContaining([
        "change_schedule_cell",
        "move_cell",
        "place_special_event",
        "rainy_day",
        "build_week",
        "start_over_week"
      ])
    );
  });

  // API-1.14: the screen's Undo is a hand edit's runs back (worked out by the connector, which
  // holds them) or a build's version; what promises an Undo is one of those.
  it.each(undone.map((capability) => [capability.name, capability]))(
    "%s is a hand edit the connector holds the runs back of, or a build",
    (name, capability) => {
      expect(
        capability.family === "build" ||
          (capability.family === "edits" && capability.does === "edit")
      ).toBe(true);
    }
  );

  // As on the screen, these have no Undo, and their descriptions don't promise one.
  it.each(
    [
      "try_another_option",
      "bring_back_option",
      "fill_open_cells",
      "set_it_up",
      "update_to_match_setup"
    ].map((name) => [name])
  )("%s promises no Undo, as the screen offers none", (name) => {
    expect(byName(name).description).not.toMatch(PROMISES_UNDO);
    expect(byName(name).description).toMatch(/no Undo/);
  });

  // API-1.106: Shoresh, not the description, makes the AI ask first. Every action that takes
  // something away for good is an Apex class that asks first (AgentAskFirst.Preview), and its
  // description and fields say so; no class asks first behind an action that doesn't say it.
  const ASKING = new Set(
    [...sources]
      .filter(([, source]) =>
        /implements[^{]*AgentAskFirst\.Preview/.test(source)
      )
      .map(([name]) => name)
  );

  it.each(
    [
      "delete_from_setup",
      "delete_version",
      "merge_locations",
      "undo_last_change",
      "undo_import",
      "forget_learned_answer",
      "forget_learned_pattern",
      "finalize_electives",
      "clear_electives",
      "copy_season",
      "change_special_schedule_frame",
      "assign_elective_seats",
      // Only when they replace the person's hand work.
      "update_to_match_setup",
      "import_special_schedule",
      // API-1.147: only a fixed activity over a recurring one asks.
      "add_to_setup",
      "change_in_setup",
      // API-1.74: only when another special day is on that day.
      "put_special_day_on_day"
    ].map((name) => [name])
  )("API-1.106: %s asks first, enforced by its Apex", (name) => {
    const capability = CAPABILITIES.find((each) => each.name === name);
    expect(capability.asksFirst).toBe(true);
    expect(ASKING.has(atAddress.get(capability.api))).toBe(true);
    expect(capability.inputSchema.properties.confirm).toBeDefined();
    expect(capability.description).toMatch(/When Shoresh asks first/);
    expect(capability.description).not.toMatch(/without asking first/);
  });

  it("API-1.106: every Apex class that asks first is an action that says so", () => {
    const saying = new Set(
      CAPABILITIES.filter((each) => each.asksFirst).map((each) =>
        atAddress.get(each.api)
      )
    );
    expect([...ASKING].sort()).toEqual([...saying].sort());
  });

  // API-1.106: anything that replaces or removes the person's own work asks first, by Shoresh,
  // never by a description telling the AI to ask: an action that says to ask the person first, or
  // that it can't be undone, is one Shoresh asks for.
  it.each(
    CAPABILITIES.filter((each) =>
      /ask the person first|can.t be undone/i.test(each.description)
    ).map((each) => [each.name, each])
  )("API-1.106: %s says it takes work away, so Shoresh asks", (name, each) => {
    expect(each.asksFirst).toBe(true);
  });

  // API-1.153: the person is asked once. An ask-first tool's description says how Shoresh asks in
  // one sentence written from its asksFirst flag (the command line's, or over MCP the person's own
  // screen), never in its own words, and never has the AI ask them in the chat as well.
  const AI_ASKS =
    /ask (the person|them)( first| exactly|,)|after asking|ask the person\b/i;
  it.each(
    CAPABILITIES.filter((each) => each.asksFirst).map((each) => [
      each.name,
      each
    ])
  )(
    "API-1.153: %s asks the person once, in Shoresh's one sentence",
    (name, each) => {
      const own = each.description.replace(ASKS_FIRST_SAID, "");
      expect(own).not.toMatch(AI_ASKS);
      expect(each.description.split(ASKS_FIRST_SAID)).toHaveLength(2);
      const overMcp = tools().find((tool) => tool.name === name);
      expect(overMcp.description.split(ASKS_ON_SCREEN)).toHaveLength(2);
      expect(overMcp.description.replace(ASKS_ON_SCREEN, "")).not.toMatch(
        AI_ASKS
      );
      expect(overMcp.description).toMatch(/don't ask them in the chat first/);
      expect(overMcp.inputSchema.properties.confirm).toBeUndefined();
    }
  );

  // API-1.177: a failure an AI door says in its own words keeps its kind (AgentRefusal.wrapped), so
  // it has one status from every door; none flattens it into a plain refusal, and none picks a
  // conflict by matching a sentence.
  it.each([...sources.keys()].map((name) => [name]))(
    "API-1.177: %s never says a failure in its own words without its kind",
    (name) => {
      const source = sources.get(name);
      expect(source).not.toMatch(
        /throw new SchedulingException\([^;]*ScreenErrors\.words\(e\)/
      );
      expect(source).not.toMatch(
        /return new SchedulingException\([^;]*ScreenErrors\.words\(e\)/
      );
      expect(source).not.toMatch(/words\.startsWith\('Someone else changed/);
    }
  );
});
