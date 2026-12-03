/**
 * import_last_year (API-1.84): Import last year, worked out here exactly as the screen works it
 * out. What the screen reads before the files (GET /v1/import_last_year: the setup and the
 * camp's words, remembered answers, what earlier imports brought in, and the stamp as seen) is
 * read; the files the agent gives as data are reviewed with the screen's own review
 * (c/shoreshImport flow.js reviewStarted and reviewChanged: the proposal, answers filled in on their
 * own from steady patterns, the questions that can wait, the plan Add saves or why it can't be
 * made, in the screen's words, with a support code only when the connector kept it) and words (c/shoreshImportEngine
 * questionCards, readAsGroups, foundLists, importNotes; c/shoreshImport summary.js). With save: true, the
 * screen's own save (POST /v1/import_last_year) with the seen, compared while the season is
 * locked. Questions that can wait are left for later, as Add does ("Add 58, 3 for later").
 */
const { fileOf, notJson, aiWord, engineWord } = require("./imports");
const { asTheScreenReads, changedSince, refused } = require("./common");
const { pdfFile } = require("./pdf");
const { supportSaid, withoutCode } = require("./support");

/**
 * Why the plan Add would save can't be worked out, in the screen's sentence, with a support code
 * when the connector could keep one in the camp's org (support.js, CORE-6.15, API-1.84). The
 * screen's module already wrote the script error to the connector's log under the same code.
 */
function planErrorSaid(state, send) {
  return supportSaid(
    state.planError,
    `import_last_year: the plan Add would save couldn't be worked out (c/shoreshImport flow.js). The screen's sentence: ${withoutCode(state.planError)} The script error is in this computer's connector log under this code.`,
    { send }
  );
}

/** The person's answers in the engine's words: an empty answer takes one back (an unticked place). */
function answered(m, given) {
  return Object.fromEntries(
    Object.entries(given || {}).map(([id, value]) => [
      id,
      value === "" || value === null || value === undefined
        ? null
        : engineWord(m, String(value))
    ])
  );
}

/** The review as the screen has it after the files are read and the person's answers given. */
function reviewOf(m, body, input, files) {
  const setup = body.setup;
  const t = m.buildTerms(setup.labels || []);
  const before = body.imported || {};
  const flow = {
    files,
    setup,
    terms: t,
    layouts: {},
    imported: before.untouched || [],
    inUse: before.inUse || {},
    versionUses: before.versionUses || {}
  };
  const remembered = m.rememberedByKey(body.answers || []);
  // Read: what the camp answered before, then what steady patterns fill in (MEMO-5.1).
  const started = m.reviewStarted(flow, {
    savedRows: body.answers || [],
    remembered: remembered.answers
  });
  // A file's layout by its name, an auto-applied answer undone (asked again) and the person's own
  // answers, as the screen changes its review.
  const state = m.reviewChanged(started, {
    layouts: Object.fromEntries(
      Object.entries(input.layouts || {}).map(([file, layout]) => [
        file,
        engineWord(m, layout)
      ])
    ),
    askAgain: [].concat(input.ask_again || []).map(String),
    answers: answered(m, input.answers)
  });
  return { flow: state.input, t, remembered, state };
}

/** A question, its id and choices, as the screen asks it. */
function questionLine(m, card, suggestion, remembered, auto) {
  const chosen = card.options.find((o) => o.value === card.answer);
  const how = card.options
    .map((o) => `"${aiWord(m, o.value)}" = ${o.label}`)
    .join(", ");
  let state = "";
  if (chosen) {
    state = ` Answered: ${chosen.label}${
      auto && auto.value === card.answer
        ? ` (auto-applied: ${auto.text}; to ask it again, send its id in ask_again)`
        : remembered[card.id] === card.answer
          ? " (Answered as before)"
          : ""
    }.`;
  } else if (suggestion) {
    state = ` Suggested: "${aiWord(m, suggestion.value)}" (${suggestion.text}); still the person's choice.`;
  }
  const wait = !chosen && m.leaveable(card) ? " It can wait for later." : "";
  return `[id ${JSON.stringify(card.id)}] ${card.title} Answer with ${how}.${state}${wait}`;
}

/**
 * The review in words, part by part as the screen shows it; planError: why the plan can't be
 * made, as said (planErrorSaid), or null.
 */
function reviewText(m, body, review, input, planError) {
  const { flow, t, remembered, state } = review;
  const { proposal, answers, autoApplied, plan, kept } = state;
  const cards = m.yearCards(proposal, t, answers);
  const suggestions = m.suggestionsFor(
    cards,
    body.answers || [],
    remembered.answers
  );
  const parts = [
    `Review of ${flow.files.map((f) => f.name).join(", ")} for Import last year in "${body.season}", as the screen shows it. Nothing is saved yet.`
  ];
  const words = m.layoutWords(t);
  const byFile = new Map();
  proposal.reading.pages.forEach((p) => {
    if (!byFile.has(p.file)) byFile.set(p.file, []);
    byFile.get(p.file).push(p);
  });
  byFile.forEach((pages, file) => {
    const kinds = [...new Set(pages.map((p) => p.layout))];
    const unsure =
      pages.some((p) => !p.confident) && !(input.layouts || {})[file];
    parts.push(
      `File ${file}: ${pages.length} ${pages.length === 1 ? "page" : "pages"}, read as ${kinds.map((k) => words[k] || k).join("; ")}${
        unsure
          ? `. Not sure of its layout: send layouts {${JSON.stringify(file)}: one of ${m.LAYOUTS.map((k) => `"${aiWord(m, k)}" (${words[k]})`).join(", ")}}`
          : ""
      }.`
    );
  });
  const asked = cards.map((card) =>
    questionLine(
      m,
      card,
      suggestions[card.id],
      remembered.answers,
      autoApplied[card.id]
    )
  );
  if (asked.length) parts.push(`Questions: ${asked.join(" ")}`);
  m.readAsGroups(proposal, t, cards).forEach((g) => {
    parts.push(
      `Read as, ${g.label}: ${g.lines
        .map(
          (line) =>
            // A line with nothing to change (days by number, INGEST-5.11) is only said.
            `${line.name}${line.options.length ? ` [id ${JSON.stringify(line.id)}: ${line.options.map((o) => `"${aiWord(m, o.value)}" = ${o.label}${o.value === line.answer ? " (now)" : ""}`).join(", ")}]` : ""}`
        )
        .join("; ")}`
    );
  });
  if (proposal.offeredPlaces.length) {
    parts.push(
      `${t.p("Location")} named in the files and not set up: ${proposal.offeredPlaces
        .map(
          (p) =>
            `${p.name}, used by ${p.usedBy.join(", ")} (${p.ticked ? "added" : "not added"}; to ${p.ticked ? `leave it out, answer ${JSON.stringify(p.id)}: ""` : `add it, answer ${JSON.stringify(p.id)}: "add"`})`
        )
        .join("; ")}`
    );
  }
  (proposal.deleted || []).forEach((item) => {
    const place =
      item.kind === "Location"
        ? ` and ${JSON.stringify(`place|${item.name}`)}: "add"`
        : "";
    parts.push(
      `Deleted before, left out: ${item.name} · ${t.sIn(item.kind)}${item.program ? ` · ${item.program}` : ""} [to bring it back, answer ${JSON.stringify(item.key)}: "${m.BRING_BACK}"${place}]`
    );
  });
  (proposal.missing || []).forEach((item) => {
    parts.push(
      item.inUse
        ? `Not in these files, kept: ${item.name} (${item.inUse}, so it stays)`
        : `Not in these files: ${item.name} · ${t.sIn(item.kind)}${item.program ? ` · ${item.program}` : ""}${item.alsoOut.length ? ` · also taken out of ${item.alsoOut.join(", ")}` : ""} (${item.answer === "remove" ? "Remove" : "Keep"} chosen; answer ${JSON.stringify(item.key)}: "keep" or "remove")`
    );
  });
  // Where the screen's counts would be: why the plan Add would save can't be worked out.
  if (planError) parts.push(planError);
  const tiles = m.comingIn(plan, t);
  if (tiles.length) {
    parts.push(
      `Comes in: ${tiles.map((x) => `${x.spoken} (${x.names.join(", ")})`).join("; ")}`
    );
  }
  // As Add saves it (INGEST-5.5): never a week or version the save won't add.
  (kept.versions || []).forEach((v) =>
    parts.push(
      `Last year's schedule: ${v.weekName}${v.programName ? ` (${v.programName})` : ""}, kept as a version, ${v.name}`
    )
  );
  const noted = m.foundLists(proposal, t).find((l) => l.key === "noted");
  if (noted && noted.items.length) {
    parts.push(
      `Not set up yet: ${noted.items.map((i) => `${i.name}${i.detail ? ` (${i.detail})` : ""}`).join("; ")}`
    );
  }
  const notes = m.importNotes(kept, t);
  if (notes.length) parts.push(`Notes: ${notes.map((n) => n.text).join(" ")}`);
  const open = cards.filter(
    (c) => !c.options.some((o) => o.value === c.answer)
  );
  const must = open.filter((c) => !m.leaveable(c)).length;
  const added = tiles.reduce((sum, x) => sum + x.count, 0);
  const label = m.saveLabel(open.length, must, added);
  // When the plan can't be made, the sentence that says why stands alone.
  if (must > 0) {
    parts.push(`Before it can be saved: ${label}, ${must} of them can't wait.`);
  } else if (!planError) {
    parts.push(`Ready to save: ${label}.`);
  }
  parts.push(
    `Give every answer in answers (id to answer) and send the review again ${input.open_questions === true ? "with open_questions: true (no files)" : "with the same files"}; to save, send them with save: true and seen: "${body.seen}". Ask the person about anything not plain from the files.`
  );
  return parts.join("\n");
}

/** The screen's words once saved: what was added, changed and removed, and what waits. */
function savedText(m, t, result, plan) {
  const said = (counts, verb) => {
    const tiles = m.countTiles(counts, t);
    return tiles.length
      ? `${verb} ${tiles.map((x) => x.spoken).join(", ")}.`
      : "";
  };
  const lines = [
    said(result.added, "Added"),
    said(result.changed, "Changed"),
    said(result.removed, "Removed")
  ].filter((x) => x);
  if (!lines.length) lines.push("Saved.");
  // WEEK-2.7: a program's new days moved the weeks with them (or why they couldn't).
  if (result.weeksFollowed) lines.push(result.weeksFollowed);
  (result.leftAsIs || []).forEach((name) =>
    lines.push(
      `${name} was changed since you opened the files; it was left as it is.`
    )
  );
  if (plan.open.length) {
    lines.push(
      `${plan.open.length} import ${plan.open.length === 1 ? "question" : "questions"} left, waiting on Roots: ${plan.open.map((q) => q.title).join(" ")}`
    );
  }
  const notKept = result.openNotKept || 0;
  if (notKept) {
    lines.push(
      `${notKept} more ${notKept === 1 ? "question" : "questions"} will be asked next time you import these files.`
    );
  }
  lines.push(
    "To undo this import, use undo_import (read_last_imports gives its seen): Shoresh asks the person first."
  );
  return lines.join(" ");
}

async function importLastYear(
  capability,
  given,
  { read, send, answer, load, mayRead }
) {
  // The command line types these as JSON (cli.js typed): text here is refused (API-1.155).
  for (const field of ["answers", "layouts"]) {
    if (typeof given[field] === "string") return notJson(field);
  }
  const input = { ...given, save: given.save === true };
  if (input.save && !String(input.seen ?? "").trim()) {
    return refused(
      "Send the seen the review gave, so a change someone made since isn't replaced unseen."
    );
  }
  const reopened = input.open_questions === true;
  if (reopened && input.files !== undefined) {
    return refused(
      "Send either the files or open_questions, not both: the questions left open are about the last import's own files."
    );
  }
  if (!reopened && (!Array.isArray(input.files) || input.files.length === 0)) {
    return refused(
      "Send the files: each with file_name and its contents (csv_text, or sheets of rows)."
    );
  }
  const fields = input.season !== undefined ? { season: input.season } : {};
  // INGEST-5.5: Roots' "import questions left" opens the last import's own files, as it read them;
  // Add saves them as a second import of the same files (INGEST-5.7), so the save is a plain one.
  const got = await read(
    capability.api,
    reopened ? { ...fields, open_questions: "true" } : fields
  );
  if (got.status !== 200) return answer(got);
  const raw = JSON.parse(got.body);
  const body = asTheScreenReads(raw);
  if (input.save && body.seen !== String(input.seen).trim()) {
    return changedSince();
  }
  const m = await load();
  const files = [];
  // What a PDF doesn't make plain, said with the review (INGEST-1.11).
  const unclear = [];
  if (reopened) {
    files.push(...JSON.parse(raw.open_files));
  } else {
    for (const given of input.files) {
      let f = given || {};
      if (f.pdf_path !== undefined) {
        const pdf = await pdfFile(f, m, mayRead);
        if (pdf.problem) return refused(pdf.problem);
        f = pdf.file;
        unclear.push(...pdf.unclear.map((u) => `${f.file_name}: ${u}`));
      }
      const { file, problem } = fileOf(f, m);
      if (problem) return refused(problem);
      files.push(file);
    }
  }
  const review = reviewOf(m, body, input, files);
  const { t, state } = review;
  if (m.foundNothing(state.proposal, state.answers)) {
    return refused(
      `${files.map((f) => f.name).join(", ")}: no schedule Shoresh could read was found. Nothing was imported.`
    );
  }
  if (!input.save) {
    const text = reviewText(
      m,
      body,
      review,
      input,
      state.planError ? await planErrorSaid(state, send) : null
    );
    return {
      ok: true,
      status: 200,
      text: unclear.length
        ? `${text}\nNot plain from the PDF: ${unclear.join(" ")}`
        : text
    };
  }
  const cards = m.yearCards(state.proposal, t, state.answers);
  const must = cards.filter(
    (c) => !c.options.some((o) => o.value === c.answer) && !m.leaveable(c)
  );
  if (must.length) {
    return refused(
      `Nothing was saved. ${must.length} ${must.length === 1 ? "question" : "questions"} can't wait: ${must.map((c) => c.title).join(" ")}`
    );
  }
  const plan = m.reviewSavePlan(state);
  if (!plan) {
    return refused(
      state.planError
        ? `Nothing was saved. ${await planErrorSaid(state, send)}`
        : "Nothing was saved: the plan could not be made."
    );
  }
  const saved = answer(
    await send(capability.api, {
      ...fields,
      seen: String(input.seen).trim(),
      plan: JSON.stringify(plan)
    })
  );
  if (!saved.ok) return saved;
  let result;
  try {
    result = JSON.parse(saved.text);
  } catch {
    return saved;
  }
  return { ok: true, status: 200, text: savedText(m, t, result, plan) };
}

module.exports = { importLastYear };
