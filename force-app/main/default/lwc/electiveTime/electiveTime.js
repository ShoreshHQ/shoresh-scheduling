import { LightningElement, api } from "lwc";
import { nearest } from "c/nearest";
import { isUndoKey, takesTyping } from "c/undo";
import { matches } from "./matches";

const ELSEWHERE = "elsewhere";

/**
 * One elective at one time, over the whole screen, to work in and then close (ELECT-6.8; Greg,
 * 2026-12-25): who has no seat then, who is placed there, who chose it and is placed elsewhere,
 * by name alone; and the other electives then along the bottom. A name opens the camper's panel
 * (c/askedFor); a camper is dragged onto an elective, or moved from their panel (a phone, the
 * keyboard). With no one held, an elective along the bottom opens in this one's place, and this
 * one takes its place there. A locked camper isn't moved until unlocked (ELECT-5.2).
 *
 * at: electiveSeats/time.js electiveAt. asked: the panel of the camper asked about, or null, and
 * askedId whose it is. startAt: the camper the cursor starts on. canChange: seats can be changed
 * now. isDraft: they can be changed at all. error: why the last change was refused. said: what the
 * last change did, read out here because some screen readers leave out what is behind. noun: the
 * camp's word for campers.
 * Fires move { camperId, offeringId }, lock { camperId, locked }, ask { camperId } (null: closed),
 * open { offeringId }, close.
 */
export default class ElectiveTime extends LightningElement {
  @api at;
  @api asked;
  @api askedId;
  @api startAt;
  @api canChange = false;
  @api isDraft = false;
  @api error;
  @api said;
  @api noun = "campers";

  typed = "";
  held = null;
  // Held by the panel's Move rather than dragged: the electives are pressed, not dropped on.
  picked = false;
  over = null;
  // The camper last worked on: where the cursor goes back to once a change is saved.
  last = null;
  // What of theirs was worked on: the name, or the padlock.
  lastOn = "name";
  // The electives along the bottom, by place, once one was opened from there.
  places = null;
  cursor = null;

  /** The cursor on the camper's panel, what was last worked on, or the heading. */
  @api
  focus() {
    const camperId = this.last || this.startAt;
    const at =
      this.template.querySelector('[data-id="asked"]') ||
      (this.last && this.partOf(this.lastOn, this.last)) ||
      (camperId && this.nameOf(camperId)) ||
      this.template.querySelector('[data-id="heading"]');
    at.focus();
  }
  nameOf(camperId) {
    return this.partOf("name", camperId);
  }
  partOf(part, camperId) {
    return [...this.template.querySelectorAll(`[data-id="${part}"]`)].find(
      ({ dataset }) => dataset.camper === camperId
    );
  }
  renderedCallback() {
    const cursor = this.cursor;
    this.cursor = null;
    if (cursor) cursor();
  }

  get title() {
    return `${this.at.name} · ${this.at.when}`;
  }
  get searchLabel() {
    return `Find ${this.noun} by name`;
  }
  get person() {
    return this.at.people.find(({ camperId }) => camperId === this.held);
  }

  /** Always these three, in these places: a search only thins them, and adds whom it finds. */
  get groups() {
    const typed = this.typed.trim();
    const { people, own, offeringId } = this.at;
    const isHere = (one) => one.at === offeringId;
    const left = people.filter((one) => !one.isPlaced);
    const takes = this.takes("here");
    return [
      {
        key: "none",
        heading: "Not Placed",
        words: String(left.length),
        people: left
      },
      {
        key: "here",
        heading: "Placed Here",
        words: own.words,
        over: own.over,
        people: people.filter(isHere)
      },
      {
        key: ELSEWHERE,
        heading: typed ? "Placed Elsewhere" : "Chose It, Placed Elsewhere",
        // Who chose it isn't known, never nobody (CORE-6.1); a search needs no choices.
        unread: typed ? "" : this.at.unread,
        people: people.filter(
          (one) => one.isPlaced && !isHere(one) && (typed || one.choseIt)
        )
      }
    ].map((group) => ({
      ...group,
      // Its own for each elective opened, so its names come in anew and from the top.
      id: `${offeringId}|${group.key}`,
      people: group.people
        .filter(({ name }) => !typed || matches(name, typed))
        .map((one) => this.shown(one)),
      className: [
        "group",
        this.places ? "arrives" : "",
        group.key === "here" && takes ? "group_takes" : "",
        group.key === "here" && takes && this.over === "here"
          ? "group_over"
          : ""
      ]
        .filter(Boolean)
        .join(" ")
    }));
  }
  shown(one) {
    const canMove = this.isDraft && this.canChange && !one.locked;
    const isAsked = one.camperId === this.askedId;
    return {
      ...one,
      asked: isAsked ? this.asked : null,
      expanded: String(isAsked),
      canMove,
      canDrag: String(canMove),
      // Their panel's Move: only with somewhere to go.
      canGo:
        canMove && (this.at.tiles.length > 0 || one.at !== this.at.offeringId),
      hasLock: one.isPlaced || one.locked,
      canLock: this.isDraft,
      open: !one.locked,
      lockName: `${one.locked ? "Unlock" : "Lock"} ${one.name}${
        one.apart ? `, ${one.apart}` : ""
      }`,
      lockClass: one.locked ? "lock lock_on" : "lock",
      className: [
        "person",
        one.camperId === this.held ? "person_held" : "",
        canMove ? "" : "person_stuck"
      ]
        .filter(Boolean)
        .join(" ")
    };
  }
  /** The others in their places; then, for a camper picked to move, this one too. */
  get offered() {
    const { tiles, own } = this.at;
    const place = ({ id }) => (this.places ? this.places.indexOf(id) : 0);
    const inPlace = [...tiles].sort((a, b) => place(a) - place(b));
    return this.picked && this.takes("here") ? [...inPlace, own] : inPlace;
  }
  /**
   * A space between a tile's name and its numbers: separate pieces of text are read as one word
   * by the check that the spoken name holds what is seen (WCAG 2.5.3, axe label-content-name).
   */
  get space() {
    return " ";
  }
  get tiles() {
    const { person } = this;
    return this.offered.map((tile) => {
      const takes = this.takes(tile.id);
      return {
        ...tile,
        // What is seen first, in its order, then what pressing it does (WCAG 2.5.3).
        said: `${tile.name} ${tile.words}${person ? `, move ${person.name} to it` : ""}`,
        // A name leaves room for the mark that sits in the tile's corner.
        nameClass: tile.over ? "tile-name tile-name_marked" : "tile-name",
        disabled: String(!!person && !takes),
        className: [
          "tile",
          this.places ? "arrives" : "",
          takes ? "tile_takes" : "",
          this.over === tile.id && takes ? "tile_target" : ""
        ]
          .filter(Boolean)
          .join(" ")
      };
    });
  }
  get hasTiles() {
    return this.offered.length > 0;
  }
  get cannotChange() {
    return !this.canChange;
  }

  handleSearch(event) {
    this.typed = event.target.value;
    // What is found shows from the first list on, however far down the names were.
    this.template.querySelector(".groups").scrollTop = 0;
  }

  /** The camper's panel, opened or closed; whoever was picked to move is put down. */
  handleName(event) {
    const { camper } = event.currentTarget.dataset;
    this.putDown();
    this.ask(this.askedId === camper ? null : camper);
  }
  ask(camperId) {
    this.dispatchEvent(new CustomEvent("ask", { detail: { camperId } }));
  }
  handleAskedClose(event) {
    const { camper } = event.currentTarget.dataset;
    // The press that closes one camper's panel may just have opened another's.
    if (this.askedId !== camper) return;
    this.ask(null);
    if (event.detail.back) this.nameOf(camper).focus();
  }
  /** Move, in the panel: the electives along the bottom now take them. */
  handlePick(event) {
    this.held = event.currentTarget.dataset.camper;
    this.picked = true;
    this.ask(null);
    this.cursor = () => {
      const tile = this.template.querySelector(".tile_takes");
      if (tile) tile.focus();
    };
  }
  putDown() {
    this.held = null;
    this.picked = false;
    this.over = null;
  }
  handleDragStart(event) {
    this.putDown();
    this.held = event.currentTarget.dataset.camper;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", this.person.name);
    if (this.askedId) this.ask(null);
  }
  handleDragEnd() {
    this.putDown();
  }
  /** Entering is answered as well as moving over: let go in between, the drop is lost (CORE-6.41). */
  handleDragOver(event) {
    const to = this.placeOf(event);
    if (!this.takes(to)) return;
    event.preventDefault();
    this.over = to;
  }
  handleDragLeave(event) {
    const at = event.currentTarget;
    // Going over the words inside it isn't leaving it.
    if (at.contains(event.relatedTarget)) return;
    if (!at.dataset.to || this.over === at.dataset.to) this.over = null;
  }
  /**
   * The place the pointer is on; between two electives along the bottom, the nearer. Someone picked
   * from the panel goes by a press: what is dragged meanwhile is something else.
   */
  placeOf({ type, currentTarget, target, clientX, clientY }) {
    if (this.picked && type !== "click") return null;
    const { to } = currentTarget.dataset;
    // On an elective, its own handler has answered.
    if (to || target.closest("[data-to]")) return to;
    const tiles = currentTarget.querySelectorAll('[data-id="tile"]');
    return nearest({ clientX, clientY }, tiles, currentTarget)?.dataset.to;
  }
  /** With a camper picked, a press moves them there; else it opens that elective here. */
  handleTile(event) {
    if (this.held) {
      this.handlePut(event);
      return;
    }
    const { to } = event.currentTarget.dataset;
    const { tiles, offeringId } = this.at;
    this.places = (this.places || tiles.map(({ id }) => id)).map((id) => {
      return id === to ? offeringId : id;
    });
    this.last = null;
    this.dispatchEvent(new CustomEvent("open", { detail: { offeringId: to } }));
  }
  handlePut(event) {
    const to = this.placeOf(event);
    if (!this.takes(to)) return;
    event.preventDefault();
    const camperId = this.held;
    this.last = camperId;
    this.lastOn = "name";
    this.putDown();
    this.dispatchEvent(
      new CustomEvent("move", {
        detail: {
          camperId,
          offeringId: to === "here" ? this.at.offeringId : to
        }
      })
    );
  }
  /** Whether the camper held can be put there: "here", or an elective. */
  takes(to) {
    const { person } = this;
    if (!person || !this.canChange) return false;
    const { offeringId, tiles } = this.at;
    const id = to === "here" ? offeringId : to;
    const isOne = id === offeringId || tiles.some((tile) => tile.id === id);
    return isOne && person.at !== id;
  }

  handleLock(event) {
    const camperId = event.currentTarget.dataset.camper;
    this.last = camperId;
    this.lastOn = "lock";
    this.putDown();
    this.dispatchEvent(
      new CustomEvent("lock", {
        detail: {
          camperId,
          locked: event.currentTarget.getAttribute("aria-pressed") !== "true"
        }
      })
    );
  }

  handleClose() {
    this.dispatchEvent(new CustomEvent("close"));
  }
  /** Escape in a search typed in: the search is emptied, and the cursor stays there. */
  emptiesSearch(event) {
    if (event.target.dataset?.id !== "search" || !this.typed) return false;
    this.typed = "";
    return true;
  }
  /**
   * Escape empties the search, or puts down who is held, the cursor back on them; then it closes.
   * Tab stays on this screen while it is open.
   */
  handleKey(event) {
    // The search keeps its own Undo: from outside, the key would not look typed.
    if (
      takesTyping(event.target) &&
      (isUndoKey(event, "undo") || isUndoKey(event, "redo"))
    ) {
      event.stopPropagation();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (this.emptiesSearch(event)) return;
      const { held } = this;
      if (held) {
        this.putDown();
        this.nameOf(held)?.focus();
      } else this.handleClose();
    } else if (event.key === "Tab") {
      const stops = [
        ...this.template.querySelectorAll("button:not([disabled]), input")
      ];
      const [first] = stops;
      const end = stops[stops.length - 1];
      const now = this.template.activeElement;
      if (event.shiftKey && (now === first || !stops.includes(now))) {
        event.preventDefault();
        end.focus();
      } else if (!event.shiftKey && now === end) {
        event.preventDefault();
        first.focus();
      }
    }
  }
}
