import { LightningElement, api } from "lwc";

/**
 * Manual Build's drawer under the grid (docs/design/manual-build.html, wiki decisions 38 and 41,
 * ADR 0008 part 8), in place of the desktop's activity list on the left (ActivityPalette.jsx). In
 * the time column: the Filter box. On
 * the grid's columns: one tile per activity, its name only, so each tile sits under a bunk; more
 * activities than columns wrap onto more rows of the same columns (every activity stays in view
 * and in the Tab order; nothing hides off to the side). An activity over its weekly limit carries
 * the needs-a-look corner. Under the pointer, with keyboard focus or held, a tile shows "placed
 * of goal" in the counter's words; a screen reader hears them on the tile always.
 *
 * A tile is dragged onto a slot to place it, or picked (a click, Enter or Space) and then put
 * down on a slot (a click, Space, or Enter from the keyboard). A placement dragged back onto the
 * drawer is taken out of the week.
 *
 * Pressing into Filter opens the box itself downward, when any activity is short, on one choice:
 * "Short" and how many are (Greg 2026-12-25: "Pop it to the box. Not outside"). Chosen, the box says "Short", with a × that takes it off; the
 * drawer then holds only those activities, each with its numbers. Typing starts a filter instead.
 *
 * tiles: from the week editor's counts.js ({ id, name, over, words, said }). short: how many
 * activities are short of their goal; shortOnly: only they are shown. columns: how many columns the grid above has. heading: the camp's word for
 * activities. pickedId: the activity held (picked up or being dragged), if any.
 *
 * The season's special events have their own section at the end (decision 47.2; mockup
 * design-research/special-r1): "Events" in the time column, then a tile per event with its quiet
 * flag before the name (decision 47.3). An event tile is picked or dragged as an activity's is,
 * and put down on a cell or the cells chosen together. events: [{ id, name, said }];
 * eventsHeading: the section's word; pickedEventId: the event held.
 *
 * The season's elective sets come first, before the activities (ADR 0018 slice E5; mock-up
 * design-research/electives-r1 grid-a), and only when the camp has any: a tile per set with its
 * mark before the name and "4 offerings" at its foot, picked or dragged as an event's is.
 * electives: [{ id, name, words, said }]; pickedElectiveId: the set held.
 *
 * Events: filter { value }, shortonly { on }, pickactivity { id, byPointer }, activitydragstart { id },
 * pickevent { id, byPointer }, eventdragstart { id }, pickelective { id, byPointer }, electivedragstart { id }, tilehover { id } (null
 * when the pointer or focus leaves the tile), removedrop { data }.
 */
// The choice's words: read out and on hover, and as the box shows them, which is narrower.
const SHORT_WORDS = "Short of Goal";
const SHORT_IN_BOX = "Short";

/** The tile clicked, and how: Enter, Space or a screen reader's click counts no presses. */
const picked = (event) => ({
  id: event.currentTarget.dataset.id,
  byPointer: event.detail > 0
});

export default class BuildPalette extends LightningElement {
  /**
   * A space between a tile's name and its words: separate pieces of text are read as one word by
   * the check that the spoken name holds what is seen (WCAG 2.5.3, axe label-content-name).
   */
  get space() {
    return " ";
  }

  @api tiles = [];
  @api short = 0;
  @api shortOnly = false;
  @api columns = 1;
  @api heading;
  @api filter = "";
  @api pickedId;
  @api events = [];
  @api eventsHeading = "Events";
  @api pickedEventId;
  @api electives = [];
  @api pickedElectiveId;

  // The tile under the pointer or with keyboard focus: its numbers show.
  hoverId = null;

  // Filter's list: asked for, and whether the arrow keys are on its choice.
  listAsked = false;
  shortRowOn = false;
  focusBox = false;
  boxFocus = false;
  // How many were short as the choice went on.
  countSaid = null;

  renderedCallback() {
    if (this.focusBox) {
      this.focusBox = false;
      this.find("palette-filter").focus();
      this.closeList();
    }
  }

  find(id) {
    return this.template.querySelector(`[data-id="${id}"]`);
  }

  get filterLabel() {
    const name = `Filter ${String(this.heading || "").toLowerCase()}`;
    return this.shortOnly ? `${name}, ${SHORT_WORDS}` : name;
  }
  get filterWord() {
    return this.shortOnly ? SHORT_IN_BOX : "Filter";
  }
  get filterHover() {
    return this.shortOnly ? SHORT_WORDS : null;
  }
  get filterClass() {
    return this.shortOnly ? "filter filter_short" : "filter";
  }
  get shortWords() {
    return SHORT_WORDS;
  }
  get shortInBox() {
    return SHORT_IN_BOX;
  }
  get shortOffName() {
    return `Take Off ${SHORT_WORDS}`;
  }
  /** Read out once, as the choice goes on: not again for every activity placed after it. */
  get shortSaid() {
    return this.shortOnly && this.countSaid ? this.countSaid : "";
  }
  get canChooseShort() {
    return this.short > 0 && !this.shortOnly;
  }
  get listOpen() {
    return this.listAsked && this.canChooseShort;
  }
  get listClosed() {
    return !this.listOpen;
  }
  get expanded() {
    return String(this.listOpen);
  }
  get activeId() {
    return this.listOpen && this.shortRowOn ? "short-only" : null;
  }
  get shortRowClass() {
    return this.shortRowOn ? "list-row list-row_on" : "list-row";
  }
  get shortRowName() {
    return `${SHORT_WORDS}: ${this.short}`;
  }
  get boxClass() {
    return `box${this.listOpen ? " box_open" : ""}${this.boxFocus ? " box_focus" : ""}`;
  }
  get filterHeadClass() {
    return this.listOpen ? "head head_open" : "head";
  }

  openList() {
    this.listAsked = this.canChooseShort;
  }
  closeList() {
    this.listAsked = false;
    this.shortRowOn = false;
  }

  handleFilterFocus() {
    this.boxFocus = true;
    this.openList();
  }
  handleFilterPress() {
    this.openList();
  }
  handleFilterBlur() {
    this.boxFocus = false;
    this.closeList();
  }
  /** Focus stays in the box. */
  handleShortDown(event) {
    event.preventDefault();
  }
  handleShortOn() {
    this.countSaid = this.shortRowName;
    this.closeList();
    this.tellShortOnly(true);
  }
  handleShortOff() {
    this.focusBox = true;
    this.tellShortOnly(false);
  }
  tellShortOnly(on) {
    this.dispatchEvent(new CustomEvent("shortonly", { detail: { on } }));
  }

  /** The tiles on the grid's columns, after the time column and its gap. */
  get tilesStyle() {
    return `grid-template-columns: repeat(${Math.max(1, this.columns || 1)}, minmax(0, 1fr));`;
  }

  get shownTiles() {
    return (this.tiles || []).map((tile) => {
      const held = tile.id === this.pickedId;
      let className = "tile";
      if (tile.over) {
        className += " tile_over";
      }
      if (held) {
        className += " tile_held";
      }
      return {
        ...tile,
        pressed: String(held),
        className,
        showWords:
          !!tile.words && (this.shortOnly || held || tile.id === this.hoverId)
      };
    });
  }

  get shownEvents() {
    return (this.events || []).map((event) => {
      const held = event.id === this.pickedEventId;
      return {
        ...event,
        pressed: String(held),
        className: held ? "tile tile_event tile_held" : "tile tile_event"
      };
    });
  }

  get shownElectives() {
    return (this.electives || []).map((tile) => {
      const held = tile.id === this.pickedElectiveId;
      return {
        ...tile,
        key: `elective-${tile.id}`,
        pressed: String(held),
        className: held ? "tile tile_event tile_held" : "tile tile_event"
      };
    });
  }

  handlePickElective(event) {
    this.dispatchEvent(
      new CustomEvent("pickelective", {
        detail: picked(event)
      })
    );
  }

  handleElectiveDragStart(event) {
    const { id } = event.currentTarget.dataset;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "copy";
      const tile = (this.electives || []).find((t) => t.id === id);
      event.dataTransfer.setData("text/plain", tile ? tile.name : "");
    }
    this.dispatchEvent(
      new CustomEvent("electivedragstart", { detail: { id } })
    );
  }

  get hasEvents() {
    return (this.events || []).length > 0;
  }

  handlePickEvent(event) {
    this.dispatchEvent(
      new CustomEvent("pickevent", {
        detail: picked(event)
      })
    );
  }

  handleEventDragStart(event) {
    const { id } = event.currentTarget.dataset;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "copy";
      const tile = (this.events || []).find((t) => t.id === id);
      event.dataTransfer.setData("text/plain", tile ? tile.name : "");
    }
    this.dispatchEvent(new CustomEvent("eventdragstart", { detail: { id } }));
  }

  get noMatches() {
    return (
      !!this.filter &&
      !(this.tiles || []).length &&
      !(this.events || []).length &&
      !(this.electives || []).length
    );
  }

  handleFilter(event) {
    this.closeList();
    this.dispatchEvent(
      new CustomEvent("filter", { detail: { value: event.target.value } })
    );
  }

  /**
   * Ctrl or Cmd with Z or Y in the box is the box's own Undo: it goes no further, so the week
   * editor (which can't see into this drawer) doesn't undo a schedule change as well.
   */
  handleFilterKey(event) {
    const key = String(event.key).toLowerCase();
    if ((event.ctrlKey || event.metaKey) && (key === "z" || key === "y")) {
      event.stopPropagation();
    } else {
      this.handleListKey(event);
    }
  }

  /** The list's keys: arrows to its choice, Enter to take it, Escape to close it and no more. */
  handleListKey(event) {
    const { key } = event;
    if ((key === "ArrowDown" || key === "ArrowUp") && this.canChooseShort) {
      event.preventDefault();
      this.openList();
      this.shortRowOn = true;
    } else if (key === "Enter" && this.activeId) {
      event.preventDefault();
      this.handleShortOn();
    } else if (key === "Escape" && this.listOpen) {
      event.preventDefault();
      event.stopPropagation();
      this.closeList();
    }
  }

  handleEnter(event) {
    const { id } = event.currentTarget.dataset;
    if (this.hoverId !== id) {
      this.hoverId = id;
      this.dispatchEvent(new CustomEvent("tilehover", { detail: { id } }));
    }
  }

  handleLeave(event) {
    if (this.hoverId === event.currentTarget.dataset.id) {
      this.hoverId = null;
      this.dispatchEvent(
        new CustomEvent("tilehover", { detail: { id: null } })
      );
    }
  }

  handlePick(event) {
    this.dispatchEvent(
      new CustomEvent("pickactivity", {
        detail: picked(event)
      })
    );
  }

  handleDragStart(event) {
    const { id } = event.currentTarget.dataset;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "copy";
      // The name shown, so a drop somewhere else (a text box) writes a word, not a record Id.
      const tile = (this.tiles || []).find((t) => t.id === id);
      event.dataTransfer.setData("text/plain", tile ? tile.name : "");
    }
    this.dispatchEvent(
      new CustomEvent("activitydragstart", { detail: { id } })
    );
  }

  handleDragOver(event) {
    event.preventDefault();
  }

  handleDrop(event) {
    event.preventDefault();
    const data = event.dataTransfer
      ? event.dataTransfer.getData("text/plain")
      : "";
    this.dispatchEvent(new CustomEvent("removedrop", { detail: { data } }));
  }
}
