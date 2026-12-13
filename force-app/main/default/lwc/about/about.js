import { LightningElement } from "lwc";
import LICENSE_URL from "@salesforce/resourceUrl/License";
import termsState from "@salesforce/apex/TermsGate.state";
import { reasonOf } from "c/errors";
import {
  AI_POLICY,
  SHORT_TERMS,
  TERMS_OF_USE,
  readTerms,
  shownVersion
} from "c/termsText";
import { ABOUT, LEGAL } from "./aboutText";

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const NOTE_REF = /([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/;
const toNumber = (sup) =>
  Number([...sup].map((c) => SUPERSCRIPT.indexOf(c)).join(""));

const ITALIC = /\*([^*]+)\*/;

// A paragraph's text as runs: plain text, words in *asterisks* in italics, and each superscript
// number as a link to its note.
function runs(text, key) {
  return text
    .split(NOTE_REF)
    .filter(Boolean)
    .flatMap((part, i) => {
      if (!NOTE_REF.test(part)) {
        // split with a group: the words between asterisks are the odd parts.
        return part
          .split(ITALIC)
          .map((words, j) => ({
            key: `${key}-${i}-${j}`,
            text: words,
            italic: j % 2 === 1
          }))
          .filter((run) => run.text);
      }
      const note = toNumber(part);
      return [
        {
          key: `${key}-${i}`,
          note,
          href: `#note-${note}`,
          label: `Note ${note}`
        }
      ];
    });
}

/**
 * Reads ABOUT (the draft's own markdown, aboutText.js) into the page: the title, the paragraphs
 * and headings with their footnote numbers, then the notes and the closing line in italics.
 */
export function readAbout(text) {
  const parts = text.trim().split(/\n\s*\n/);
  const about = { title: "", blocks: [], notes: [], credit: [] };
  let inNotes = false;
  parts.forEach((raw, i) => {
    const part = raw.trim();
    const key = `b${i}`;
    if (part.startsWith("# ")) about.title = part.slice(2);
    else if (part === "---") inNotes = true;
    else if (part.startsWith("## "))
      about.blocks.push({ key, heading: true, text: part.slice(3) });
    else if (inNotes && NOTE_REF.test(part[0])) {
      const [, sup, rest] = part.match(/^([⁰¹²³⁴⁵⁶⁷⁸⁹]+)\s*([\s\S]*)$/);
      const note = toNumber(sup);
      about.notes.push({
        key,
        note,
        text: rest,
        label: `Back to note ${note} in the text`
      });
    } else {
      const italic = part.startsWith("*") && part.endsWith("*");
      const body = italic ? part.slice(1, -1) : part;
      const block = {
        key,
        runs: runs(body, key),
        className: italic ? "lede" : "para"
      };
      if (inNotes) about.credit.push({ ...block, className: "credit" });
      else about.blocks.push(block);
    }
  });
  return about;
}

/** "Terms version 2026-12-13. Accepted by Dana Admin on December 13, 2026.", or none. */
export function acceptedLine(terms) {
  if (!terms || !terms.acceptedVersion) {
    return "";
  }
  const by = terms.acceptedBy
    ? LEGAL.acceptedBy(terms.acceptedBy, terms.acceptedOn)
    : `Accepted on ${terms.acceptedOn}`;
  return `Terms version ${shownVersion(terms.acceptedVersion)}. ${by}.`;
}

/**
 * Settings' About (Greg's text, footnoted) and Legal (CORE-6.38: the short terms, the Terms of Use
 * and the AI Use Policy each opened in place, which version the camp accepted, by whom and when;
 * then the copyright, the licence and its full text, the code, and the open-source parts the app
 * ships). Read only: nothing here saves.
 * The footnote links move the cursor themselves: a "#" link in Lightning would leave the page's
 * own address, and the notes live inside this component.
 */
export default class About extends LightningElement {
  about = readAbout(ABOUT);
  legal = LEGAL;
  licenseUrl = LICENSE_URL;
  shortTerms = SHORT_TERMS;
  shortTitle = readTerms(SHORT_TERMS).title;
  // The two full texts, each a closed row that opens in place.
  documents = [
    { key: "terms-of-use", text: TERMS_OF_USE, open: false },
    { key: "ai-policy", text: AI_POLICY, open: false }
  ];
  // Which version was accepted, by whom and when (TermsGate.state); or why it can't be said,
  // shown as a refusal.
  accepted = "";
  acceptedProblem = "";

  connectedCallback() {
    Promise.resolve()
      .then(() => termsState())
      .then((terms) => {
        this.accepted = acceptedLine(terms);
      })
      .catch((error) => {
        this.acceptedProblem = reasonOf(error);
      });
  }

  get legalDocuments() {
    return this.documents.map((d) => ({
      ...d,
      title: readTerms(d.text).title,
      expanded: d.open ? "true" : "false",
      chevronClass: d.open ? "chevron chevron_open" : "chevron",
      panelId: `${d.key}-text`
    }));
  }

  handleDocument(event) {
    const key = event.currentTarget.dataset.key;
    this.documents = this.documents.map((d) => {
      return d.key === key ? { ...d, open: !d.open } : d;
    });
  }

  handleNote(event) {
    event.preventDefault();
    this.moveTo(`[data-note="${event.currentTarget.dataset.ref}"]`);
  }

  handleBack(event) {
    event.preventDefault();
    this.moveTo(`[data-ref="${event.currentTarget.dataset.back}"]`);
  }

  moveTo(selector) {
    const target = this.template.querySelector(selector);
    if (target) target.focus();
  }
}
