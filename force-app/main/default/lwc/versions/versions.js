import { LightningElement, api } from "lwc";
import { canDelete, isAutomatic, metaOf } from "./words";
import { campZone } from "c/campClock";
import { moveWithin } from "c/railPop";

// Publish says the screen a week was published from in the same words (publish), and every
// screen with Versions says a failed rename the same way.
export { notRenamed, screenOf } from "./words";

/**
 * Ctrl or Cmd with Z or Y in a name box is the box's own Undo: it goes no further, so the week
 * editor around this panel (which can't see into it) doesn't undo a schedule change as well.
 */
function keepOwnUndo(event) {
  const key = String(event.key).toLowerCase();
  if (key === "arrowleft" || key === "arrowright") {
    // Moves in the box's words, not out of the menu the list is in.
    event.stopPropagation();
  }
  if ((event.ctrlKey || event.metaKey) && (key === "z" || key === "y")) {
    event.stopPropagation();
  }
}

/**
 * The Versions button and its list, as on Shoresh desktop's schedule toolbar (VersionsDropdown):
 * one list shared by Manual Build and Generated Schedule. On the Schedules page a version can be
 * opened (to look at it in the three views) or renamed. On Manual Build (restore) its action is
 * Restore (copied into the week being built), a version can be deleted (a second click,
 * "Delete?", as on the desktop), and the current week can be saved as a version ("Name current
 * version…", Save version).
 *
 * versions: SchedulesController.getVersions rows. openId: the version on screen. restore: Manual
 * Build's list (Restore, delete, Save version); noDraft: Restore and rename only (Generated
 * Schedule before its week is generated). A version that was once the week's published schedule
 * says so and has no delete (it is kept as history).
 * announceWith: the page's way to read words out (its one live region); without it, the list
 * reads them out from its own.
 * label: the words on the button instead of "Versions" (the Schedules page names the version
 * on screen there, "Published Oct 18, 2:40 PM"); the button is still named "…, Versions".
 * applyLabel: the words on Apply to other weeks (WEEK-6.2, WEEK-6.19). copyLabel: the words on
 * Copy from another week (Generated Schedule, WEEK-6.20).
 * unread: why the list couldn't be read (WEEK-6.12), said in it instead of "None yet".
 * Fires: open { id } (Restore when restore), rename { id, name, onDone(saved) },
 * delete { id }, save { name, onDone(saved) }, apply, copy, leave (listOnly)
 */
export default class Versions extends LightningElement {
  _versions = [];
  @api openId;
  @api label;
  @api terms;
  @api busy = false;
  @api restore = false;
  // Generated Schedule before its week is generated: Restore and rename only (nothing to save
  // as a version, and no week to delete one from).
  @api noDraft = false;
  @api announceWith;
  @api applyLabel;
  @api copyLabel;
  // An archived season (WEEK-1.10): versions are opened and looked at, never renamed, saved,
  // deleted or applied to other weeks.
  @api readOnly = false;
  @api unread = null;
  // The list alone, in another menu (c-publish-menu): no button, always open. It says leave when a
  // choice, or Escape, would have closed it.
  @api listOnly = false;

  isOpen = false;
  renamingId;
  renameValue = "";
  // The version whose delete was clicked once: it now asks "Delete?".
  deletingId;
  saveName = "";
  // The older automatic copies, shown (WEEK-6.8): "4 more auto-saved" was pressed.
  showAllAuto = false;
  // Just unfolded: the cursor goes to the first copy it showed.
  focusUnfoldedAfterRender = null;
  // Said to screen readers: "Delete Before the trip? Press again to delete."
  announcement = "";
  // After the panel closes, focus goes back to the Versions button (desktop design audit #7).
  focusButtonAfterRender = false;
  // After a delete: { id, index }. Once the action is done (busy false; the list is read again
  // first), focus goes to the version now at that place, or back to the row if it is still there
  // (refused).
  focusAfterDelete = null;
  // After a rename is saved or let go: the row's rename button (the box it was in is gone).
  focusRenameAfterRender = null;
  // A rename just started: its box (the rename button it came from is gone), as the desktop's
  // autoFocus.
  focusRenameInputAfterRender = false;

  @api
  get versions() {
    return this._versions;
  }
  set versions(value) {
    this._versions = value || [];
  }

  renderedCallback() {
    if (this.focusButtonAfterRender) {
      this.focusButtonAfterRender = false;
      const button = this.template.querySelector('[data-id="versions-button"]');
      if (button) {
        button.focus();
      }
    }
    if (this.focusRenameAfterRender && !this.renamingId) {
      const id = this.focusRenameAfterRender;
      this.focusRenameAfterRender = null;
      const rename = this.template.querySelector(
        `[data-action="rename"][data-id="${id}"]`
      );
      if (rename) {
        rename.focus();
      }
    }
    if (this.focusRenameInputAfterRender) {
      this.focusRenameInputAfterRender = false;
      const input = this.template.querySelector('[data-id="rename-input"]');
      if (input) {
        input.focus();
      }
    }
    if (this.focusUnfoldedAfterRender) {
      const id = this.focusUnfoldedAfterRender;
      this.focusUnfoldedAfterRender = null;
      // Its Restore, or (while it waits on a save) the row's first button that can take focus.
      const action = this.template.querySelector(
        `[data-version="${id}"] button:not([disabled])`
      );
      const restore = this.template.querySelector(
        `[data-action="open"][data-id="${id}"]:not([disabled])`
      );
      (restore || action)?.focus();
    }
    if (this.focusAfterDelete && !this.busy) {
      this.focusAfterDeleted();
    }
  }

  focusAfterDeleted() {
    const { id, index } = this.focusAfterDelete;
    this.focusAfterDelete = null;
    const still = this.template.querySelector(
      `[data-action="delete"][data-id="${id}"]`
    );
    const actions = this.template.querySelectorAll('[data-action="open"]');
    if (still) {
      still.focus();
    } else if (actions.length) {
      actions[Math.min(index, actions.length - 1)].focus();
    } else if (this.listOnly) {
      this.leave(true);
    } else {
      this.focusButton();
    }
  }

  /** When each was saved, on the camp's clock (CORE-6.11). */
  get timeZone() {
    return campZone();
  }

  get title() {
    return this.terms ? this.terms.p("Version") : "Versions";
  }

  get buttonText() {
    return this.label || this.title;
  }
  /** With a label of its own, still said to be Versions: "Published Oct 18, Versions". */
  get buttonName() {
    return this.label ? `${this.label}, ${this.title}` : null;
  }

  get expanded() {
    return String(this.isOpen);
  }

  get ownRegion() {
    return typeof this.announceWith !== "function";
  }

  /** Read out: through the page's live region when it has one, else this list's. */
  say(text) {
    if (this.ownRegion) {
      this.announcement = text;
    } else if (text) {
      this.announceWith(text);
    }
  }

  /** A rail menu (ADR 0008 part 7): never raised while closed, raised while open. */
  get buttonClass() {
    return this.isOpen ? "scheduler-item scheduler-raised" : "scheduler-item";
  }

  /**
   * WEEK-6.8: every version a person kept, the published ones, the newest automatic copy (the
   * way back from the last change) and the one on screen show; the older automatic copies
   * ("Before Rebuild", "Before rainy Monday") are folded into one "4 more auto-saved" until it is
   * pressed. None is ever deleted for it: each can still be restored.
   */
  get shownVersions() {
    if (this.showAllAuto) {
      return this._versions;
    }
    let newestAuto = true;
    return this._versions.filter((version) => {
      if (!isAutomatic(version)) {
        return true;
      }
      const shown = newestAuto || version.id === this.openId;
      newestAuto = false;
      return shown;
    });
  }

  get foldedCount() {
    return this._versions.length - this.shownVersions.length;
  }

  get foldLabel() {
    return `${this.foldedCount} more auto-saved`;
  }

  handleUnfold() {
    const shown = new Set(this.shownVersions.map((version) => version.id));
    const first = this._versions.find((version) => !shown.has(version.id));
    this.showAllAuto = true;
    this.focusUnfoldedAfterRender = first ? first.id : null;
  }

  get rows() {
    return this.shownVersions.map((version) => {
      const confirming = version.id === this.deletingId;
      const { meta, showSaved } = metaOf(version);
      return {
        ...version,
        meta: showSaved ? `${meta} · ` : meta,
        showSaved,
        // Once the week's published schedule: kept as history, so never deleted (SchedulePublish).
        deletable:
          this.restore && !this.noDraft && !this.readOnly && canDelete(version),
        onScreen: version.id === this.openId,
        renaming: version.id === this.renamingId,
        deleteLabel: confirming ? "Delete?" : "Delete",
        deleteClass: confirming ? "link link_danger" : "link link_quiet",
        deleteName: confirming
          ? `Delete ${version.name}? Press again to delete.`
          : `Delete ${version.name}`,
        actionName: `${this.actionLabel} ${version.name}`,
        renameName: `Rename ${version.name}`,
        // The box opens empty, so its label says which version it renames.
        newNameLabel: `New name for ${version.name}`
      };
    });
  }

  get actionLabel() {
    // Opening is "View": "Open" is the empty cell's word (Greg's pick, 2026-11-12).
    return this.restore ? "Restore" : "View";
  }
  /** Restore waits while an edit is saving (it would paint over it); Open never does. */
  get actionDisabled() {
    return this.restore && this.busy;
  }
  get canSave() {
    return this.restore && !this.noDraft && !this.readOnly;
  }
  get editable() {
    return !this.readOnly;
  }
  get showsApply() {
    return !!this.applyLabel && !this.readOnly;
  }
  get showsCopy() {
    return !!this.copyLabel && !this.readOnly;
  }
  get showsWeekLinks() {
    return this.showsApply || this.showsCopy;
  }
  get versionWord() {
    return this.terms ? this.terms.sIn("Version") : "version";
  }
  get saveLabel() {
    return `Save ${this.versionWord}`;
  }
  get savePlaceholder() {
    return `Name current ${this.versionWord}…`;
  }
  get saveDisabled() {
    return this.busy || !this.saveName.trim();
  }

  /** Delete takes two clicks: the first asks "Delete?" (desktop), leaving it forgets that. */
  handleDelete(event) {
    const id = event.currentTarget.dataset.id;
    const version = this._versions.find((v) => v.id === id);
    if (this.deletingId !== id) {
      this.deletingId = id;
      this.say(`Delete ${version ? version.name : ""}? Press again to delete.`);
      return;
    }
    this.deletingId = null;
    this.say("");
    this.focusAfterDelete = {
      id,
      index: this.shownVersions.findIndex((v) => v.id === id)
    };
    this.dispatchEvent(new CustomEvent("delete", { detail: { id } }));
  }
  handleDeleteBlur() {
    this.deletingId = null;
  }

  handleSaveInput(event) {
    this.saveName = event.target.value;
  }
  handleSaveKey(event) {
    keepOwnUndo(event);
    if (event.key === "Enter" && !this.saveDisabled) {
      this.save();
    }
  }
  handleSave() {
    this.save();
  }
  save() {
    this.dispatchEvent(
      new CustomEvent("save", {
        detail: {
          name: this.saveName.trim(),
          onDone: (saved) => {
            if (saved) {
              this.saveName = "";
            }
          }
        }
      })
    );
  }

  get isEmpty() {
    return this._versions.length === 0 && !this.unread;
  }

  get renameDisabled() {
    return this.busy || !this.renameValue.trim();
  }

  get hasButton() {
    return !this.listOnly;
  }
  get showsList() {
    return this.isOpen || this.listOnly;
  }
  get panelClass() {
    return this.listOnly ? "panel-in" : "scheduler-pop panel";
  }
  /** What can take focus in the list, in order. */
  controls() {
    return [
      ...this.template.querySelectorAll(
        "button:not([disabled]), input, lightning-button"
      )
    ].filter((one) => !one.disabled);
  }
  /** The menu's keys reached the list: its first control, or from below its last. */
  @api
  focusRow(last) {
    this.controls()
      .at(last ? -1 : 0)
      ?.focus();
  }
  /** The list closes; focus goes back to the button it opened from, when asked. */
  leave(refocus) {
    this.isOpen = false;
    this.focusButtonAfterRender = refocus && !this.listOnly;
    if (this.listOnly) {
      this.dispatchEvent(new CustomEvent("leave", { detail: { refocus } }));
    }
  }

  handleToggle() {
    this.isOpen = !this.isOpen;
    this.renamingId = null;
    this.showAllAuto = false;
  }

  /**
   * A click inside the list or on its button: noted, so the page-wide listener below, which hears
   * the same click next (it bubbles up from here), lets it be. In Salesforce the page sees this
   * component through a wrapper, so the click's path never holds the very element
   * this.template.host is, and asking that closed the list the moment it opened (real-browser
   * check, 2026-10-20).
   */
  handleInsideClick() {
    this.clickInside = true;
  }

  connectedCallback() {
    this.closeOnOutside = () => {
      const inside = this.clickInside;
      this.clickInside = false;
      if (this.showsList && !inside) {
        this.isOpen = false;
        this.renamingId = null;
        this.showAllAuto = false;
      }
    };
    document.addEventListener("click", this.closeOnOutside);
  }

  disconnectedCallback() {
    document.removeEventListener("click", this.closeOnOutside);
  }

  handleKeydown(event) {
    if (event.key === "Escape") {
      // The list alone: the menu it is in closes it (c-rail-sub), unless a box is open first.
      if (this.listOnly && !this.renamingId) {
        return;
      }
      event.stopPropagation();
      if (this.renamingId) {
        this.focusRenameAfterRender = this.renamingId;
        this.renamingId = null;
      } else if (this.isOpen) {
        this.leave(true);
      }
    } else if (this.listOnly) {
      moveWithin(event, this.controls());
    }
  }

  handleApply() {
    this.leave(false);
    this.dispatchEvent(new CustomEvent("apply"));
  }

  handleCopy() {
    this.leave(false);
    this.dispatchEvent(new CustomEvent("copy"));
  }

  /** Back to the Versions button (a question this list opened has closed). */
  @api
  focusButton() {
    const button = this.template.querySelector('[data-id="versions-button"]');
    if (button) {
      button.focus();
    }
  }

  handleOpen(event) {
    const id = event.currentTarget.dataset.id;
    this.leave(true);
    this.dispatchEvent(new CustomEvent("open", { detail: { id } }));
  }

  handleStartRename(event) {
    const id = event.currentTarget.dataset.id;
    this.renamingId = id;
    // An empty box, as the desktop's (VersionsDropdown): the new name is typed, not edited.
    this.renameValue = "";
    this.focusRenameInputAfterRender = true;
  }

  handleRenameInput(event) {
    this.renameValue = event.target.value;
  }

  handleRenameKey(event) {
    keepOwnUndo(event);
    if (event.key === "Enter" && !this.renameDisabled) {
      this.saveRename();
    }
  }

  handleSaveRename() {
    this.saveRename();
  }

  saveRename() {
    const id = this.renamingId;
    this.dispatchEvent(
      new CustomEvent("rename", {
        detail: {
          id,
          name: this.renameValue.trim(),
          onDone: (saved) => {
            if (saved && this.renamingId === id) {
              this.renamingId = null;
              this.focusRenameAfterRender = id;
            }
          }
        }
      })
    );
  }
}
