/**
 * The rows of Excel or Print, the same in the Schedules page's menus (c-print-menu) and in the
 * Publish menu (c-publish-menu): the whole week, then each kind with its choices, one kind open.
 * choices: c/scheduleExport printChoices. openKind: the kind whose choices show.
 */
export function kindRows(choices, openKind) {
  return (choices || []).map((kind) => {
    const open = kind.kind === openKind;
    return {
      ...kind,
      whole: kind.kind === "week",
      expanded: String(open),
      open,
      value: kind.kind,
      options: kind.options.map((option) => ({
        ...option,
        value: `${kind.kind}|${option.key}`
      }))
    };
  });
}

/** What a row's value chooses: { kind, key }, no key for the whole week. */
export function choiceOf(value) {
  const cut = value.indexOf("|");
  return cut < 0
    ? { kind: value }
    : { kind: value.slice(0, cut), key: value.slice(cut + 1) };
}
