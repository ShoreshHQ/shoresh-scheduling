/**
 * What the seats screen's html draws of its board: each elective at each time, or each camper, or why there
 * is neither. In a file of its own, as which run is open is (whichRun.js), so that a page that draws the
 * board itself can put its own here (cloudflare/app/seats/board-view.ts).
 */
import { countOf } from "c/terms";
import { askedFor } from "./asked";

export const BoardView = (Base) =>
  class extends Base {
    get noTimesText() {
      const set = this.sets.find((s) => s.Id === this.setId);
      const week = this.weeks.find((w) => w.Id === this.weekId);
      const schedule = this.scheduleOptions.find(
        (o) => o.value === this.scheduleId
      );
      return `${set ? set.Name : ""} isn't on ${week ? week.Name : ""}'s ${schedule ? schedule.label : "schedule"} yet.`;
    }

    /** Said to a screen reader: the seats of the week just picked are on their way. */
    get isReading() {
      return String(this.reading);
    }

    get workClass() {
      return this.isByCamper ? "work work_campers" : "work";
    }

    get isByOffering() {
      return this.viewMode === "offering";
    }

    get isByCamper() {
      return this.viewMode === "camper";
    }

    get strayRows() {
      const board = this.board;
      if (!board || !this.isCommitted) return [];
      return board.problems.stray.map((s) => ({
        key: s.seat.id,
        seatId: s.seat.id,
        text: `${s.camper.name}'s lock no longer applies.`,
        label: `Unlock ${s.camper.name}`
      }));
    }

    handleUnlockStray(event) {
      return this.unlockStray(event.currentTarget.dataset.seat);
    }

    get offeringRows() {
      const board = this.board;
      if (!board) return [];
      return board.offeringRows.map((row) => ({
        ...row,
        cells: row.cells.map((cell) => ({
          ...cell,
          className: cellClass(cell),
          name: cellName(row, cell, this.lookWords(cell)),
          lookWords: this.lookWords(cell),
          countText: cell.dropped ? "Dropped" : String(cell.count),
          droppedText: cell.dropped
            ? `had ${cell.dropped.had} of ${cell.dropped.needed}`
            : "",
          offeredNot: !cell.offered
        }))
      }));
    }

    /** What a seat cell's needs-a-look dot is about, on hover and read out (word walk W3). */
    lookWords(cell) {
      if (cell.dropped) return "";
      if (cell.over) return `Over its ${this.t.pIn("Seats")}`;
      return cell.below ? "Below its minimum" : "";
    }

    get columns() {
      const board = this.board;
      return board ? board.columns : [];
    }

    handleCell(event) {
      this.openTime(event.currentTarget.dataset.cell);
    }

    /** By camper: the week's times once each, whoever they are for. */
    get camperTimes() {
      const board = this.board;
      return board ? board.camperTimes : [];
    }

    /** A bunk's heading row spans the whole table. */
    get columnSpan() {
      return String(this.camperTimes.length + 1);
    }

    get camperSections() {
      const board = this.board;
      if (!board) return [];
      return board.camperSections.map((section) => ({
        ...section,
        // Said as one name: "Bunk 1, 2 campers", never "Bunk 12" (word walk 2026-11-12).
        spoken: `${section.name}, ${countOf(this.t, section.count, "Camper")}${
          section.noBunk ? ", needs a look" : ""
        }`,
        dataId: section.noBunk ? "no-bunk" : `group-${section.key}`,
        rows: section.rows.map((row) => ({
          key: row.key,
          camperId: row.camper.id,
          name: row.camper.name,
          ...this.askedOf(row.camper.id),
          cells: row.cells.map((cell) => ({
            ...cell,
            className: cell.unplaced
              ? "camper-cell camper-cell_empty"
              : "camper-cell",
            text: cell.attends && !cell.unplaced ? cell.name : "",
            words: cell.words ? ` · ${cell.words}` : "",
            unplacedName: `${row.camper.name}: no ${this.t.sIn("Seats")}`,
            unplacedWords: `No ${this.t.sIn("Seats")} yet`
          }))
        }))
      }));
    }

    /** The panel's words, for the one camper whose panel is open. */
    askedOf(camperId) {
      const isOpen = this.openAsked === camperId;
      return {
        askedExpanded: String(isOpen),
        asked: isOpen
          ? askedFor(this.run, this.board.seatAt, camperId, this.t)
          : null
      };
    }

    handleName(event) {
      this.toggleAsked(event.currentTarget.dataset.camper);
    }

    handleAskedClose(event) {
      this.closeAsked(event.currentTarget.dataset.camper, event.detail.back);
    }
  };

function cellClass(cell) {
  const classes = ["seat-cell"];
  if (!cell.offered) classes.push("seat-cell_off");
  if (cell.dropped) classes.push("seat-cell_dropped");
  return classes.join(" ");
}

function cellName(row, cell, lookWords) {
  if (!cell.offered) return `${row.name}, ${cell.column.words}: not offered`;
  if (cell.dropped) {
    return `${row.name}, ${cell.column.words}: dropped, had ${cell.dropped.had} of ${cell.dropped.needed}`;
  }
  const of = cell.seats == null ? "" : ` of ${cell.seats}`;
  const look = lookWords ? `, ${lookWords.toLowerCase()}` : "";
  return `${row.name}, ${cell.column.words}: ${cell.count}${of}${look}`;
}
