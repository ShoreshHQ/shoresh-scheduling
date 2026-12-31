import { LightningElement, api } from "lwc";

/**
 * The left-hand menu (desktop-style): Roots, then sections of screens. Entries that need a season
 * are greyed out until there is one. They stay in the tab order, marked unavailable, with why
 * read out ("Needs a Season"), so a keyboard or screen-reader user learns they exist and what
 * opens them.
 *
 * Looks like the round 13 mock-up (docs/design/manual-build.html, ADR 0015): the camp's name
 * and season at the top, the section titles small, the screen shown raised. When the schedule
 * shown no longer matches setup, its foot says so, with Update to match setup.
 *
 * sections: from screens.menuSections. current: the screen shown. campName, seasonName:
 * the camp row (or controls: the page's own, in the slot "camp"). setupChanged: the schedule shown can be updated to match setup. setupBusy: that
 * schedule is busy (an edit saving, a build), so its Update waits, as the one on the screen does.
 * The Schedules title is a doorway (wiki decision 61; section.door): a button that opens the
 * season's weeks. The other titles are plain headings.
 * Fires: navigate { screen }, updatetomatch
 */
// Each folded icon's drawing (16 by 16, the menu's stroke), as the approved mock-up has them
// (docs/reviews/design-audit-2026-12-30/mockups/menu.html).
const GLYPHS = {
  roots:
    "M8 14V7M8 9C8 6 6 4.5 3 4.5c0 3 2 4.5 5 4.5ZM8 7.5c0-2.5 1.7-4 4.5-4 0 2.5-1.7 4-4.5 4Z",
  camp: "M2 6 8 2l6 4v8H2Z M6 14v-4h4v4",
  activities: "M3 3h4v4H3Zm6 0h4v4H9ZM3 9h4v4H3Zm6 0h4v4H9Z",
  scheduleWeeks: "M2 4h12v9H2Z M2 7h12 M5 2v3 M11 2v3",
  generatedSchedule: "M2 3h12v10H2Z M2 7h12 M6 3v10",
  manualBuild: "M3 13l1-3 7-7 2 2-7 7Z",
  electiveSeats: "M3 4h10M3 8h10M3 12h6",
  schedules: "M8 3a5 5 0 1 0 5 5M8 5v3l2 2"
};

export default class Menu extends LightningElement {
  @api sections = [];
  @api current;
  @api campName;
  @api seasonName;
  /**
   * The page puts its own camp and season controls in the camp row (slot "camp"): the camp
   * picker, the season picker and its pencil, New season and Copy this season (step 3b, ADR
   * 0015 choice 12). Without it the row shows the camp's name and season as words.
   */
  @api controls = false;
  @api setupChanged = false;
  @api setupBusy = false;
  /**
   * Folded to its icons (Greg, 2026-12-30): Roots, one icon for each setup section (it opens the
   * full menu at that section), then the Schedules doorway and each schedule screen, the one shown
   * raised, and at the foot the arrow that opens the full menu. The page decides when (schedule
   * screens open folded). Fires fold { folded }.
   */
  @api folded = false;

  // The section a folded icon asked for: the full menu opens with the cursor on its first entry.
  sectionToFocus = null;
  // The arrow that takes the cursor once the menu has folded or opened ("menu-open", "menu-fold").
  arrowToFocus = null;

  /** The folded menu's icons, in the menu's order, with a line between the groups. */
  get icons() {
    const icons = [];
    for (const section of this.sections || []) {
      if (section.foot) {
        continue;
      }
      if (section.key === "home" || section.door) {
        if (icons.length) {
          icons.push({ key: `line-${section.key}`, isLine: true });
        }
        const screens = section.door
          ? [{ ...section.door, label: section.title }, ...section.items]
          : section.items;
        screens.forEach((item) => icons.push(this.screenIcon(item)));
      } else {
        if (!icons.some((icon) => icon.section)) {
          icons.push({ key: `line-${section.key}`, isLine: true });
        }
        icons.push({
          key: `section-${section.key}`,
          section: section.key,
          label: section.title,
          name: section.title,
          // The section of the screen shown is raised, so a folded setup screen still says where it is.
          className: section.items.some((item) => item.key === this.current)
            ? "scheduler-item scheduler-item_icon fold-icon scheduler-raised"
            : "scheduler-item scheduler-item_icon fold-icon",
          // It opens the full menu.
          expanded: "false",
          path: GLYPHS[section.key] || GLYPHS.camp
        });
      }
    }
    return icons;
  }

  screenIcon(item) {
    const active = !item.disabled && item.key === this.current;
    let className = "scheduler-item scheduler-item_icon fold-icon";
    if (item.disabled) {
      className += " fold-icon_disabled";
    } else if (active) {
      className += " scheduler-raised";
    }
    return {
      key: `screen-${item.key}`,
      screen: item.key,
      label: item.label,
      className,
      current: active ? "page" : null,
      disabled: item.disabled ? "true" : null,
      // Why it can't open yet is read out with its name, as the full menu's entry does.
      name:
        item.disabled && item.reason
          ? `${item.label}, ${item.reason}`
          : item.label,
      path: GLYPHS[item.key] || GLYPHS.schedules
    };
  }

  renderedCallback() {
    // Its arrow went with the menu it was in: the cursor goes to the arrow that undoes it.
    if (this.arrowToFocus) {
      const arrow = this.template.querySelector(
        `[data-id="${this.arrowToFocus}"]`
      );
      if (arrow) {
        this.arrowToFocus = null;
        arrow.focus();
      }
      return;
    }
    if (this.folded || !this.sectionToFocus) {
      return;
    }
    const first = this.template.querySelector(
      `[data-section="${this.sectionToFocus}"] a, [data-section="${this.sectionToFocus}"] button`
    );
    this.sectionToFocus = null;
    if (first) {
      first.focus();
    }
  }

  /** A folded screen's icon: that screen, unless it can't open yet (its name says why). */
  handleIconClick(event) {
    const icon = event.currentTarget;
    if (icon.getAttribute("aria-disabled") === "true") {
      return;
    }
    if (icon.dataset.section) {
      this.sectionToFocus = icon.dataset.section;
      this.fold(false);
      return;
    }
    this.dispatchEvent(
      new CustomEvent("navigate", { detail: { screen: icon.dataset.screen } })
    );
  }

  handleOpen() {
    this.arrowToFocus = "menu-fold";
    this.fold(false);
  }

  handleFold() {
    this.arrowToFocus = "menu-open";
    this.fold(true);
  }

  /** Escape puts away the name shown beside an icon (WCAG 1.4.13); it shows again on the next hover or focus. */
  handleIconKey(event) {
    if (event.key === "Escape") {
      event.currentTarget.classList.add("fold-icon_quiet");
    }
  }

  connectedCallback() {
    // Escape with the pointer on an icon and the cursor elsewhere puts its name away too.
    this.onWindowKey = (event) => this.handleFoldedKey(event);
    window.addEventListener("keydown", this.onWindowKey);
  }

  disconnectedCallback() {
    window.removeEventListener("keydown", this.onWindowKey);
  }

  /** Escape puts away the name shown in the folded menu: the hovered or focused icon's. */
  handleFoldedKey(event) {
    if (event.key === "Escape" && this.folded) {
      this.template
        .querySelectorAll(".fold-icon:hover, .fold-icon:focus")
        .forEach((icon) => icon.classList.add("fold-icon_quiet"));
    }
  }

  handleIconLeave(event) {
    event.currentTarget.classList.remove("fold-icon_quiet");
  }

  fold(folded) {
    this.dispatchEvent(new CustomEvent("fold", { detail: { folded } }));
  }

  get view() {
    return (this.sections || []).map((section) => ({
      ...section,
      // Entries under a section title sit indented under it; Roots sits on its own.
      // The foot section (Settings) sits at the bottom, under a hairline.
      sectionClass: this.sectionClass(section),
      // A title that opens a screen (section.door): raised while its screen is shown, quieter
      // and saying why while it can't open, as an entry is.
      ...this.doorView(section.door),
      items: section.items.map((item) => {
        const active = item.key === this.current;
        return {
          ...item,
          className: active ? "menu-item slds-is-active" : "menu-item",
          // The screen shown wears the one raised treatment.
          actionClass: active ? "menu-action scheduler-raised" : "menu-action",
          ariaCurrent: active ? "page" : null,
          isRoots: item.key === "roots",
          markClass: item.mark ? `menu-mark menu-mark_${item.mark.kind}` : null,
          // The ✓ is drawn as an icon: green on white passes the 3:1 a mark needs, not the
          // 4.5:1 text would (WCAG 1.4.11).
          markIsDone: !!item.mark && item.mark.kind === "done",
          // Changed since has no mark, only its words, read out beside the entry; the foot says so too
          // (Greg, 2026-12-26: Publish's is the only dot on the schedule screens).
          markIsDrawn: !!item.mark && item.mark.kind !== "changed"
        };
      })
    }));
  }

  sectionClass(section) {
    if (section.foot) {
      return "section section_foot";
    }
    return section.title ? "section section_titled" : "section";
  }

  doorView(door) {
    if (!door) {
      return {};
    }
    const active = !door.disabled && door.key === this.current;
    let doorClass = "door";
    if (door.disabled) {
      doorClass += " door_disabled";
    } else if (active) {
      doorClass += " scheduler-raised";
    }
    return {
      doorClass,
      doorCurrent: active ? "page" : null,
      // Still in the tab order while it can't open, so a keyboard user hears that it is there.
      doorDisabled: door.disabled ? "true" : null
    };
  }

  /** A section title that is a doorway: its screen, unless it can't open yet. */
  handleDoorClick(event) {
    const door = event.currentTarget;
    if (door.getAttribute("aria-disabled") === "true") {
      return;
    }
    this.dispatchEvent(
      new CustomEvent("navigate", { detail: { screen: door.dataset.door } })
    );
  }

  /** An entry that can't open yet: the click does nothing (its words say why). */
  handleDisabledClick(event) {
    event.preventDefault();
  }

  /**
   * Focus on the foot's Update to match setup, when it is there and can be used (the schedule's
   * list of changes closed and gave focus back). True when it took focus.
   */
  @api
  focusUpdateToMatch() {
    const button = this.template.querySelector(
      '[data-id="menu-update-to-match"]'
    );
    if (!button || button.disabled) {
      return false;
    }
    button.focus();
    return true;
  }

  /** The foot's Update to match setup: the schedule shown opens its list of changes. */
  handleUpdateToMatch() {
    this.dispatchEvent(new CustomEvent("updatetomatch"));
  }

  handleClick(event) {
    event.preventDefault();
    this.dispatchEvent(
      new CustomEvent("navigate", {
        detail: { screen: event.currentTarget.dataset.screen }
      })
    );
  }
}
