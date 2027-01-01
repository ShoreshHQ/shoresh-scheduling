/** Settings' About and Legal on this page, in place of c/about's own words (build.ts). */
import { LEGAL as TODAYS } from "todays/aboutText";
import { MADE_UP } from "./made-up.ts";

/** What the page hands out, put in by the build, from what licences.txt is made from. */
declare const PARTS_OF_THIS_PAGE: readonly string[];

export const ABOUT = `
# About Shoresh

${MADE_UP}The purpose of Shoresh is to understand the consequences of a scheduling decision without presuming to know whether it was the right decision for your camp.
`;

export const LEGAL = { ...TODAYS, parts: PARTS_OF_THIS_PAGE };
