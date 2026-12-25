import { LightningElement, api } from "lwc";
import { matches } from "./matches";

/**
 * One elective at one time, over the whole screen, to work in and then close (ELECT-6.8; Greg,
 * 2026-12-25): who is placed there, who chose it, who has no seat, each with all they asked for;
 * and the other electives then along the bottom. A camper is dragged onto an elective, or picked
 * (a click, Enter or Space) and put on one, as Manual Build's tiles are. A locked camper isn't
 * moved until unlocked (ELECT-5.2).
 *
 * at: electiveSeats/time.js electiveAt. canChange: seats can be changed now. isDraft: they can be
 * changed at all. error: why the last change was refused. noun: the camp's word for campers.
 * Fires move { camperId, offeringId }, lock { camperId, locked }, close.
 */
export default class ElectiveTime extends LightningElement {
  @api at;
  @api canChange = false;
  @api isDraft = false;
  @api error;
  @api noun = "campers";

  typed = "";
  held = null;
  over = null;
  // The camper last worked on: where the cursor goes back to once a change is saved.
  last = null;

  /** The cursor on the camper last worked on, else on the heading. */
  @api
  focus() {
    const row = this.last
      ? this.template.querySelector(
          `[data-camper="${this.last}"][data-id="pick"]`
        )
      : null;
    (row || this.template.querySelector('[data-id="heading"]')).focus();
  }

  get title() {
    return `${this.at.name} · ${this.at.when}`;
  }
  get count() {
    const { count, seats } = this.at;
    return seats === null ? String(count) : `${count} of ${seats}`;
  }
  get searchLabel() {
    return `Find ${this.noun} by name`;
  }
  get person() {
    return this.at.groups
      .flatMap(({ people }) => people)
      .find(({ camperId }) => camperId === this.held);
  }

  get groups() {
    const typed = this.typed.trim();
    return this.at.groups
      .filter(({ searched }) => !searched || typed)
      .map((group) => {
        const people = group.people
          .filter(({ name }) => !typed || matches(name, typed))
          .map((one) => this.shown(one));
        const takes =
          group.key === "here" && !!this.person && !this.person.isHere;
        return {
          ...group,
          people,
          count: people.length,
          isEmpty: !people.length,
          takes,
          headingId: `group-${group.key}`,
          className: `group${takes ? " group_takes" : ""}${
            this.over === "here" && takes ? " group_over" : ""
          }`
        };
      })
      .filter(({ searched, isEmpty }) => !searched || !isEmpty);
  }
  shown(one) {
    const isHeld = one.camperId === this.held;
    const canMove = this.isDraft && !one.locked;
    return {
      ...one,
      showsWhere: one.isPlaced && !one.isHere,
      canMove: String(canMove && this.canChange),
      held: String(isHeld),
      stuck: String(!canMove),
      canLock: this.isDraft && one.isPlaced,
      open: !one.locked,
      lockName: `${one.locked ? "Unlock" : "Lock"} ${one.name}`,
      lockClass: one.locked ? "lock lock_on" : "lock",
      className: `person${isHeld ? " person_held" : ""}${
        canMove ? "" : " person_stuck"
      }`
    };
  }
  get tiles() {
    return this.at.tiles.map((tile) => {
      const takes = !!this.person && this.person.where !== tile.name;
      return {
        ...tile,
        said: `${this.person ? `Move ${this.person.name} to ` : ""}${tile.name}, ${tile.words}`,
        disabled: !takes || !this.canChange,
        className: [
          "tile",
          takes ? "tile_takes" : "",
          this.over === tile.id && takes ? "tile_target" : "",
          tile.over ? "tile_over" : ""
        ]
          .filter(Boolean)
          .join(" ")
      };
    });
  }
  get hasTiles() {
    return this.at.tiles.length > 0;
  }
  get cannotChange() {
    return !this.canChange;
  }

  handleSearch(event) {
    this.typed = event.target.value;
  }

  handlePick(event) {
    const id = event.currentTarget.dataset.camper;
    const one = this.at.groups
      .flatMap(({ people }) => people)
      .find(({ camperId }) => camperId === id);
    if (!one || one.locked || !this.isDraft || !this.canChange) return;
    this.held = this.held === id ? null : id;
  }
  handleDragStart(event) {
    this.held = event.currentTarget.dataset.camper;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", this.person.name);
  }
  handleDragEnd() {
    this.held = null;
    this.over = null;
  }
  handleDragOver(event) {
    if (!this.takes(event.currentTarget.dataset.to)) return;
    event.preventDefault();
    this.over = event.currentTarget.dataset.to;
  }
  handleDragLeave(event) {
    if (this.over === event.currentTarget.dataset.to) this.over = null;
  }
  handlePut(event) {
    const { to } = event.currentTarget.dataset;
    if (!this.takes(to)) return;
    event.preventDefault();
    const camperId = this.held;
    this.last = camperId;
    this.held = null;
    this.over = null;
    this.dispatchEvent(
      new CustomEvent("move", {
        detail: {
          camperId,
          offeringId: to === "here" ? this.at.offeringId : to
        }
      })
    );
  }
  /** Whether the camper held can be put there: "here", or another elective. */
  takes(to) {
    if (!this.person || !this.canChange) return false;
    if (to === "here") return !this.person.isHere;
    const tile = this.at.tiles.find(({ id }) => id === to);
    return !!tile && tile.name !== this.person.where;
  }

  handleLock(event) {
    const camperId = event.currentTarget.dataset.camper;
    this.last = camperId;
    this.held = null;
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
  /** Escape puts down who is held, then closes. Tab stays on this screen while it is open. */
  handleKey(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (this.held) this.held = null;
      else this.handleClose();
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
