/**
 * What each tool tells an AI app of itself before it is called (MCP's tool annotations, API-1.183),
 * read through the connector's real tools/list. The lists below are by name on purpose: a new tool,
 * or one whose label changes, must be judged and put in one of them in the same change. A tool is
 * never labelled safer than its code is.
 */
const { handle } = require("../mcp");

/** tools/list as an AI app asks it, under the MCP revision it names (none: 2025-06-18). */
async function listed(version) {
  const answer = await handle({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: version
      ? { _meta: { "io.modelcontextprotocol/protocolVersion": version } }
      : {}
  });
  return answer.result.tools;
}
const named = (tools, says) =>
  tools.filter((t) => says(t.annotations)).map((t) => t.name);

// Changes nothing, in the camp or on this computer.
const READ_ONLY = [
  "list_seasons",
  "read_group_schedule",
  "read_activity_schedule",
  "read_electives_offered",
  "read_final_elective_seats",
  "read_electives_list",
  "read_linked_choices",
  "read_week_draft",
  "read_week_checks",
  "list_versions",
  "read_elective_seats_now",
  "read_electives_to_clear",
  "read_delete_question",
  "read_from_setup",
  "read_activity_details",
  "read_camp_words",
  "read_same_locations",
  "read_setup_guesses",
  "read_guessed_electives",
  "read_season_copy",
  "read_setup_changes",
  "read_special_days",
  "read_special_schedule",
  "read_last_imports",
  "read_failed_sends",
  "read_support_code",
  "read_learned_answers"
];
// Changes something, and nothing that was there is lost: new things, a move or swap, a lock, a
// season put away whole, and files saved under a name nothing has yet.
const ADDS_ONLY = [
  "create_camp",
  "create_season",
  "archive_season",
  "bring_back_season",
  "move_cell",
  "make_linked_choice",
  "start_manual_week",
  "save_version",
  "lock_cells",
  "change_seats",
  "fill_in_weeks",
  "copy_season",
  "download_schedule",
  "download_special_schedule",
  "download_elective_files",
  "download_setup"
];
// May delete, clear or write over something, even where a version or Undo brings it back.
const DESTRUCTIVE = [
  "delete_season",
  "change_schedule_cell",
  "change_cell_length",
  "take_out_cell",
  "copy_cells",
  "clear_day",
  "clear_week",
  "rainy_day",
  "undo_last_change",
  "build_week",
  "try_another_option",
  "bring_back_option",
  "fill_open_cells",
  "start_over_week",
  "change_elective",
  "delete_elective",
  "change_linked_choice",
  "delete_linked_choice",
  "accept_line",
  "restore_version",
  "rename_version",
  "delete_version",
  "apply_to_other_weeks",
  "publish_week",
  "unpublish_week",
  "unlock_cells",
  "finalize_electives",
  "assign_elective_seats",
  "move_elective_seat",
  "lock_elective_seat",
  "clear_electives",
  "rename_in_setup",
  "delete_from_setup",
  "change_in_setup",
  "add_to_setup",
  "change_activity_details",
  "change_camp_words",
  "change_season",
  "merge_locations",
  "mark_looks_right",
  "elective_looks_right",
  "update_to_match_setup",
  "put_special_day_on_day",
  "take_special_day_off_day",
  "place_special_event",
  "change_special_schedule_cell",
  "change_special_schedule_frame",
  "set_it_up",
  "import_list",
  "import_choices",
  "import_worksheet",
  "import_last_year",
  "import_special_schedule",
  "undo_import",
  "change_learned_answer",
  "forget_learned_answer",
  "forget_learned_pattern",
  "undo_learned_answer",
  "run_script"
];

// API-1.183
describe.each([[undefined], ["2026-07-28"]])("tools/list (%s)", (version) => {
  it("everyToolIsLabelled: every tool has a plain title and all four of MCP's hints", async () => {
    const tools = await listed(version);
    expect(tools.length).toBeGreaterThan(100);
    for (const { name, annotations } of tools) {
      expect([name, annotations]).toEqual([
        name,
        {
          title: expect.stringMatching(/^[A-Z][A-Za-z' -]+$/),
          readOnlyHint: expect.any(Boolean),
          destructiveHint: expect.any(Boolean),
          idempotentHint: expect.any(Boolean),
          openWorldHint: expect.any(Boolean)
        }
      ]);
    }
    const titles = tools.map((t) => t.annotations.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("labelsAreHonest: exactly these tools only read, these lose nothing, and the rest may take something away", async () => {
    const tools = await listed(version);
    expect(named(tools, (a) => a.readOnlyHint)).toEqual(READ_ONLY);
    expect(named(tools, (a) => !a.readOnlyHint && !a.destructiveHint)).toEqual(
      ADDS_ONLY
    );
    expect(named(tools, (a) => a.destructiveHint)).toEqual(DESTRUCTIVE);
    // A read never also says it takes something away.
    expect(named(tools, (a) => a.readOnlyHint && a.destructiveHint)).toEqual(
      []
    );
    // What a camp's own Flow may send out on (ADR 0024), and a script, which may publish.
    expect(named(tools, (a) => a.openWorldHint)).toEqual([
      "publish_week",
      "finalize_electives",
      "run_script"
    ]);
  });
});

// API-1.183: labels change nothing Shoresh does; its own question stays what guards a change.
it("labelsAreNotTheGuard: every tool that asks first still does, whatever its label", () => {
  const { CAPABILITIES } = require("../capabilities");
  const asks = CAPABILITIES.filter((c) => c.asksFirst);
  expect(asks.length).toBeGreaterThan(0);
  for (const c of asks) {
    expect([c.name, c.hints.onlyReads]).toEqual([c.name, false]);
    expect(c.inputSchema.properties.confirm).toBeDefined();
  }
});
