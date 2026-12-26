import { LightningElement, api } from "lwc";
import { choiceOf, kindRows } from "c/printMenu";

const WAYS = [
  { way: "print", id: "print", label: "Print", name: "Print" },
  // "Download Excel": its name where the word alone isn't enough (Greg 2026-11-12).
  { way: "excel", id: "export", label: "Excel", name: "Download Excel" }
];

/**
 * The green button at the end of the week's rail, on Generated Schedule and Manual Build (Greg
 * 2026-12-25): one menu of everything that takes the week out. Publish first, and for a published
 * week when it was and Unpublish; then Print, Excel and Versions, each opening its choices beside
 * it (c-rail-sub). The button always opens: what can't be done now is held by itself.
 *
 * label: "Publish", or "Published" while the published week is as it is here. name: what the
 * button is called read out. held: Publish and Unpublish wait. published: { at, by, word, zone,
 * changedSince } or null. out: { choices, disabled } for Print and Excel (the week editor's
 * outchange), or null. versions: what the Versions list shows (c-versions' own properties).
 * Fires: publish, unpublish, takeout { way: "excel" | "print", kind, key }, and what c-versions
 * fires (open, rename, delete, save, apply, copy).
 */
export default class PublishMenu extends LightningElement {
  @api label = "Publish";
  @api name;
  @api held = false;
  @api published = null;
  @api out = null;
  @api versions = {};

  // The kind whose choices show in Print or Excel ("print|day").
  openKind = null;
  versionsOpen = false;

  get pop() {
    return this.template.querySelector('[data-id="menu"]');
  }
  /** Focus on the green button (as lightning-button-menu's focus()). */
  @api
  focus() {
    this.pop.focus();
  }
  /** Whether the menu is open (its rows on screen). */
  @api
  get opened() {
    return this.pop.opened;
  }
  /** Closes the menu, with focus back on the green button when asked. */
  @api
  close(refocus = false) {
    this.pop.close(refocus);
  }

  get changedSince() {
    return !!this.published && !!this.published.changedSince;
  }

  get outHeld() {
    return !this.out || this.out.disabled || !this.out.choices.length;
  }
  get ways() {
    const choices = this.out ? this.out.choices : [];
    return WAYS.map((one) => {
      const under = (value) => `${one.way}|${value}`;
      return {
        ...one,
        kinds: kindRows(choices, null).map((kind) => {
          const open = this.openKind === under(kind.value);
          return {
            ...kind,
            value: under(kind.value),
            open,
            expanded: String(open),
            chevron: open
              ? "scheduler-chevron chevron_open"
              : "scheduler-chevron",
            options: kind.options.map((option) => ({
              ...option,
              value: under(option.value)
            }))
          };
        })
      };
    });
  }

  handleKind(event) {
    const { kind } = event.currentTarget.dataset;
    this.openKind = this.openKind === kind ? null : kind;
  }

  handlePublish() {
    this.dispatchEvent(new CustomEvent("publish"));
  }
  handleUnpublish() {
    this.dispatchEvent(new CustomEvent("unpublish"));
  }
  handleSelect(event) {
    const [way, ...choice] = event.detail.value.split("|");
    this.dispatchEvent(
      new CustomEvent("takeout", {
        detail: { way, ...choiceOf(choice.join("|")) }
      })
    );
  }

  /** Closed by any way, it opens again with every row closed. */
  handleToggle(event) {
    if (!event.detail.open) {
      this.openKind = null;
    }
  }
  get versionsWord() {
    return this.versions.terms ? this.versions.terms.p("Version") : "Versions";
  }
  handleVersions(event) {
    this.versionsOpen = event.detail.open;
  }
  /** What the Versions list asks for is the page's to do. */
  forward({ type, detail }) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
  /** The list is done with (a Restore, Apply): the menu closes. */
  handleLeave(event) {
    this.close(event.detail.refocus);
  }
}
