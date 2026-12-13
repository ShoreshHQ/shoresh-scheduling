// The words of Settings' About and Legal, kept here alone so a change of wording is an edit of
// this one file. ABOUT is Greg's About text as he wrote it (2026-12-13; footnote 2 added at his
// request), in its own markdown: "# " the title, "## " a heading, a paragraph wholly in
// *asterisks* in italics, words in *asterisks* inside a paragraph in italics, a superscript
// number a footnote, and after "---" the footnotes themselves (each starting with its number).
// about.js reads it into the page; nothing else is markdown. Legal's own legal texts (the short
// terms, the Terms of Use, the AI Use Policy) and who publishes Shoresh are c/termsText's.
import { PUBLISHER } from "c/termsText";

export const ABOUT = `
# About Shoresh

*There is a reasonably good argument that the existence of an About page on a piece of scheduling software constitutes evidence that someone involved in its development has spent too much time thinking about scheduling software. We are not, at this point, particularly interested in disputing that argument.*

A camp schedule is a deceptively ordinary thing. Viewed from a sufficient distance, preferably by someone who has never been responsible for making one, it is a collection of rectangles containing words. Some of the rectangles are blue. Some say swimming. There is generally a lunch, which everyone agrees is important and about which there will nevertheless be a considerable amount of discussion.

Viewed from slightly closer, it is a representation of nearly everything a camp knows about itself: its physical spaces, its people, its traditions, the capabilities of its staff, the needs of its children, and a rather extraordinary accumulation of institutional knowledge about what works, what doesn't, and what technically works but should under no circumstances be attempted again. The interesting part of making a schedule is not putting words into rectangles. It is knowing what those words mean, which is the distinction around which Shoresh was built.

## A piece of software about camp

There are things a camp director knows that a computer, left to its own devices, does not. That two activities with different names can require the same patch of grass. That an activity offered to eight-year-olds and an activity offered to thirteen-year-olds may share a name without being meaningfully the same activity. That Thursday is not simply the day between Wednesday and Friday if Thursday is when the entire camp goes somewhere on a bus.

These are unremarkable observations to someone who works at a camp, but essential ones to a piece of software attempting to schedule one. So Shoresh begins with your camp: its weeks and days, its divisions and bunks, its activities and spaces, its requirements and restrictions, and the things that make your camp recognizably yours, including, to the considerable relief of people who have spent years calling something a chug, what you actually call things.

What you are establishing in Shoresh is more than the information necessary to make a schedule. You are establishing how your camp works. The relationships between its activities, the limitations of its spaces, the things that must happen and the circumstances under which they can happen become part of what Shoresh knows about your camp. That knowledge carries forward from one week to the next, which means you can spend your time making decisions about the coming week rather than remembering all the decisions you made about camp in February.

From there, you can build a schedule yourself, have Shoresh build one, or participate in the more common human enterprise of doing something somewhere between the two. You can change your mind, preserve the things about which you have already made up your mind, and discover what changing one thing does to several other things, preferably before several other people discover it for you.

The purpose of Shoresh is to understand the consequences of a scheduling decision without presuming to know whether it was the right decision for your camp. There is a difference between knowing that something can be done and knowing that it ought to be done, and the latter remains the responsibility of the camp director.

## Where it lives

Shoresh began its life as a desktop application. It has since acquired other places to live, which is a somewhat unexpected development for a piece of software whose name is Hebrew for *root*. But the original idea was never concerned with where a computer happened to be. It was concerned with where responsibility, knowledge, and ownership ought to reside.

Some camps operate within Salesforce. Others have their own infrastructure, different systems, or a perfectly reasonable collection of technological arrangements that came about through a succession of decisions made by people who no longer work there. Shoresh is being made available in different environments because camps exist in different environments. The intention is not to persuade your camp to organize itself around Shoresh, but to give Shoresh enough flexibility to exist within the way your camp has organized itself.

Your information remains yours. You can work with it, export it, connect it to other systems, and take it somewhere else. There is something rather nice about software being useful enough that you want to keep using it, independent of whether you have to.

## A word about artificial intelligence

Shoresh was built by a camp director working with artificial intelligence, and it can also be operated through artificial intelligence. Neither of those things makes artificial intelligence the camp director. An AI can help you establish your camp's setup, ask Shoresh to build a week, examine a conflict, or make a change on your behalf. The scheduling rules, the calculations, and the requirements of your camp remain part of Shoresh, where they can be understood, tested, and applied consistently. The AI works with the same information and scheduling capabilities available to you, rather than developing a separate interpretation of how your camp works.

You may prefer to work in a grid. You may prefer to describe what you want to accomplish to an AI. You may prefer the grid on Monday and the AI on Tuesday, depending on what sort of Tuesday it is turning out to be. These are different ways of working with the same camp and the same schedule, and there is no compelling reason to insist that one of them is how you ought to work.

## Why it exists

For much of the history of software, the ability to understand a problem deeply and the ability to build something that solved it were, for understandable reasons, frequently distributed among different people. An extraordinary amount of useful software has come out of that arrangement, but something interesting happens when those two capabilities begin to reside in the same place.

A camp director can build scheduling software. A teacher can build something that understands the peculiarities of a classroom. Someone who has spent thirty years maintaining a tetherball court can build something informed by thirty years of maintaining a tetherball court, including all the things about maintaining a tetherball court that have never made it into a document entitled *Maintaining a Tetherball Court*. The knowledge was already there. What is changing is what people can make with it.

Shoresh is one example of that possibility, built from years of working at camps, making schedules, encountering their limitations, and occasionally standing in a field wondering how a perfectly reasonable series of administrative decisions had produced the particular arrangement of children now occupying it.¹ Anyone who has spent enough summers working at camp has probably stood in some version of that field, although the circumstances that brought them there tend to vary considerably from one camp to the next.

There is, of course, no universal way to run a camp, which is fortunate given the number of people who have devoted a significant portion of their professional lives to developing very particular opinions on the subject. Shoresh was built with those differences in mind. Its purpose is not to reproduce the camp of the person who made it, but to put everything other camp professionals know about their own camps to work.²

---

¹ A camp director standing in a field is, incidentally, a reasonably sophisticated diagnostic instrument. It is not always immediately apparent which system is being diagnosed, although the presence of a clipboard generally suggests that something has already gone wrong.

² Written with help from Claude and ChatGPT.
`;

export const LEGAL = {
  title: "Legal",
  copyright: `Copyright 2026 ${PUBLISHER}`,
  licence: "Licensed under the Apache License 2.0.",
  licenceText: "Full license text",
  code: "The code on GitHub",
  codeUrl: "https://github.com/ShoreshHQ/shoresh-scheduling",
  partsTitle: "Open-source parts Shoresh includes",
  // Who accepted the terms for the camp (CORE-6.38): "Accepted by Dana Admin on December 13, 2026".
  acceptedBy: (who, on) => `Accepted by ${who} on ${on}`,
  // From the repo's NOTICE: what the packaged app ships (not the development-only skills).
  parts: [
    "Shoresh desktop, by Gregory Feitel and contributors (Apache 2.0)",
    "SheetJS Community Edition 0.20.3, by SheetJS (Apache 2.0)",
    "Lightning Web Components 9.7.0, by Salesforce (MIT), in Shoresh's connector",
    "tslib, by Microsoft (BSD Zero Clause), in Shoresh's connector",
    "PDF.js 4.10.38, by Mozilla (Apache 2.0), in Shoresh's connector",
    "The Inter and JetBrains Mono typefaces (SIL Open Font License 1.1)"
  ]
};
