/**
 * One message at a time in a bar's place for them (Greg 2026-12-25): the newest, whole; but a
 * problem (an alert) keeps the place from an ordinary message, and one with a button (Reload) from
 * one without, for the way out of it is never hidden. The others wait behind it, still
 * read out, and one comes back when what is before it goes. Each c-bar-note says it is there with
 * "barnote", its detail { alert, button, show(is), left }: left is what it calls when it goes, and show
 * answers whether the note it put behind had the keys, which then go to lost().
 */
export class NotePlace {
  notes = [];

  constructor(lost) {
    this.lost = lost;
  }

  come = (event) => {
    event.stopPropagation();
    const note = event.detail;
    this.leave(note);
    this.notes = [...this.notes, note];
    note.left = () => {
      this.leave(note);
      this.show();
    };
    this.show();
  };

  leave(note) {
    this.notes = this.notes.filter((one) => one !== note);
  }

  show() {
    const alerts = this.notes.filter((note) => note.alert);
    const ways = alerts.filter((note) => note.button);
    const [first] = [ways, alerts, this.notes]
      .find((some) => some.length || some === this.notes)
      .slice(-1);
    const held = this.notes.map((note) => note.show(note === first));
    if (held.includes(true)) {
      this.lost();
    }
  }
}
