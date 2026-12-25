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
 * Pressing into Filter opens one choice under it, when any activity is short: "Short of Goal" and
 * how many are (Greg 2026-12-25). Chosen, the same box says "Short", with a × that takes it off; the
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
 * Events: filter { value }, shortonly { on }, pickactivity { id }, activitydragstart { id }, pickevent { id },
 * eventdragstart { id }, pickelective { id }, electivedragstart { id }, tilehover { id } (null
 * when the pointer or focus leaves the tile), removedrop { data }.
 */
// The choice's words: in the list, read out and on hover, and in the box, which is narrower.
const SHORT_WORDS = "Short of Goal";
const SHORT_IN_BOX = "Short";

// Between the box and its list: clear of the box's focus ring.
const APART = 8;

/** Where the list goes, inside what shows of the window: under the box, or over it with no room. */
function placeBy(box, list) {
  const view = window.visualViewport;
  const foot = view ? view.offsetTop + view.height : window.innerHeight;
  const under = box.bottom + APART;
  const top =
    under + list.height > foot
      ? Math.max(4, box.top - APART - list.height)
      : under;
  const side = document.documentElement.clientWidth - list.width - 4;
  return `top: ${top}px; left: ${Math.max(4, Math.min(box.left, side))}px;`;
}

export default class BuildPalette extends LightningElement {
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

  // Filter's list: asked for, the choice under the arrow keys, and where it is.
  listAsked = false;
  shortRowOn = false;
  listStyle = "";
  focusBox = false;
  followBox = () => this.placeList();

  disconnectedCallback() {
    this.closeList();
  }

  renderedCallback() {
    if (this.listOpen && !this.listStyle) {
      this.placeList();
    }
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
  get shortOffName() {
    return `Take off ${SHORT_WORDS}`;
  }
  /** Read out as the choice goes on, and as its number changes. */
  get shortSaid() {
    return this.shortOnly ? `${SHORT_WORDS}: ${this.short}` : "";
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
    return this.shortRowOn ? "scheduler-pop-row row_on" : "scheduler-pop-row";
  }
  get filterHeadClass() {
    return this.listOpen ? "head head_open" : "head";
  }

  openList() {
    if (this.listAsked || !this.canChooseShort) {
      return;
    }
    this.listAsked = true;
    this.listStyle = "";
    // The box moves with the page, the week's sideways scroll and a phone's keyboard.
    window.addEventListener("scroll", this.followBox, true);
    window.addEventListener("resize", this.followBox);
  }
  closeList() {
    this.listAsked = false;
    this.shortRowOn = false;
    window.removeEventListener("scroll", this.followBox, true);
    window.removeEventListener("resize", this.followBox);
  }
  placeList() {
    if (this.listOpen) {
      this.listStyle = placeBy(
        this.find("filter-box").getBoundingClientRect(),
        this.find("filter-list").getBoundingClientRect()
      );
    }
  }

  handleFilterFocus() {
    this.openList();
  }
  handleFilterPress() {
    this.openList();
  }
  handleFilterBlur() {
    this.closeList();
  }
  /** Focus stays in the box. */
  handleShortDown(event) {
    event.preventDefault();
  }
  handleShortOn() {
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
        detail: { id: event.currentTarget.dataset.id }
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
        detail: { id: event.currentTarget.dataset.id }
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
        detail: { id: event.currentTarget.dataset.id }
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
