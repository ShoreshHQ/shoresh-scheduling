/** Medium Camp: 22 bunks, about 300 campers a week (CAMPERS_PER_BUNK, made-up.ts), and electives. */
import { TRIP_NOTES, type CampTable } from "./made-up.ts";

const [JUNIORS, MIDDLES, SENIORS, TEENS] = [
  "Juniors",
  "Middles",
  "Seniors",
  "Teens"
] as const;

/** The four stations of each day of Color War: in each period every division is at another. */
const BREAK = [
  "Banner Making",
  "Song and Cheer",
  "Color War Relays",
  "Obstacle Course"
] as const;
const FINALE = [
  "Color War Relays",
  "Tug of War",
  "Obstacle Course",
  "Song and Cheer"
] as const;
const turns = (stations: readonly string[], round: number): string[] =>
  [JUNIORS, MIDDLES, SENIORS, TEENS].map(
    (_, at) => stations[(at + round) % stations.length] ?? ""
  );

export const mediumCamp: CampTable = {
  name: "Medium Camp",
  divisions: {
    [JUNIORS]: [
      "Minnows",
      "Ducklings",
      "Chipmunks",
      "Tadpoles",
      "Ladybugs",
      "Bunnies"
    ],
    [MIDDLES]: [
      "Otters",
      "Foxes",
      "Herons",
      "Badgers",
      "Turtles",
      "Raccoons",
      "Dolphins"
    ],
    [SENIORS]: ["Owls", "Hawks", "Wolves", "Falcons", "Lynxes"],
    [TEENS]: ["Bears", "Bison", "Eagles", "Orcas"]
  },
  day: [
    ["Arrival", "09:00", "09:15"],
    ["Period 1", "09:20", "10:10"],
    ["Period 2", "10:15", "11:05"],
    ["Period 3", "11:10", "12:00"],
    ["Lunch", "12:05", "12:45"],
    ["Period 4", "12:50", "13:40"],
    ["Period 5", "13:45", "14:35"],
    ["Period 6", "14:40", "15:30"],
    ["Dismissal", "15:35", "16:00"]
  ],
  // At an elective's time a place holds a group of each division it is offered to (ELECT-5.15), so each
  // fits as many as may choose what is there.
  locations: {
    "Main Pool": [4, "Waterfront"],
    "Splash Pool": [2, "Waterfront"],
    "Upper Field": [4],
    "Lower Field": [3],
    "Tennis Courts": [3],
    "Blacktop Court": [2],
    Playground: [3],
    "Nature Trail": [3, "Woods"],
    "Archery Range": [3, "Woods"],
    "Ropes Course": [2, "Woods"],
    Gym: [4],
    "Art Room": [4],
    "Clay Studio": [2],
    "Dance Studio": [4],
    "Music Room": [4],
    Theater: [4],
    "Teaching Kitchen": [4],
    "Discovery Lab": [4],
    "Game Lounge": [6],
    Library: [2],
    "Dining Hall": [24],
    // Color War's own places, each for the largest division at once.
    "Big Field": [7],
    "Back Lawn": [7],
    "Adventure Yard": [7],
    "Assembly Hall": [7],
    "Craft Pavilion": [7],
    "Field House": [24]
  },
  activities: {
    "Swim Lessons": {
      at: "Main Pool",
      week: [2, 5],
      bunks: 4,
      inRain: "Dance Party",
      priority: "High",
      oneDivisionAtOnce: true,
      led: ["Coach Marina"]
    },
    "Splash Time": {
      at: "Splash Pool",
      week: [1, 3],
      bunks: 2,
      for: [JUNIORS, MIDDLES],
      inRain: "Movie Time",
      led: ["Coach Ripple"]
    },
    Soccer: {
      at: "Upper Field",
      week: [1, 3],
      bunks: 2,
      inRain: "Board Games",
      led: ["Coach Dash"]
    },
    Kickball: {
      at: "Upper Field",
      week: [0, 3],
      bunks: 2,
      inRain: "Camp Bingo",
      led: ["Coach Rally"]
    },
    Baseball: {
      at: "Lower Field",
      week: [1, 2],
      bunks: 2,
      for: [MIDDLES, SENIORS, TEENS],
      inRain: "Trivia",
      led: ["Coach Slider"]
    },
    Tennis: {
      at: "Tennis Courts",
      week: [1, 2],
      bunks: 2,
      for: [MIDDLES, SENIORS, TEENS],
      inRain: "Puzzle Club",
      led: ["Coach Volley"]
    },
    Basketball: {
      at: "Blacktop Court",
      week: [1, 3],
      bunks: 1,
      for: [SENIORS, TEENS],
      inRain: "Relay Races",
      led: ["Coach Hoops"]
    },
    Gaga: {
      at: "Blacktop Court",
      week: [0, 3],
      bunks: 1,
      for: [MIDDLES, SENIORS, TEENS],
      inRain: "Karaoke"
    },
    "Playground Time": {
      at: "Playground",
      week: [2, 4],
      bunks: 3,
      for: [JUNIORS],
      inRain: "Parachute Games"
    },
    "Nature Walk": {
      at: "Nature Trail",
      week: [1, 2],
      bunks: 3,
      inRain: "Scavenger Hunt",
      led: ["Ranger Fern"]
    },
    Archery: {
      at: "Archery Range",
      week: [1, 2],
      bunks: 2,
      for: [MIDDLES, SENIORS, TEENS],
      inRain: "Paper Airplanes",
      led: ["Coach Quiver"]
    },
    "High Ropes": {
      at: "Ropes Course",
      week: [1, 1],
      bunks: 2,
      for: [SENIORS, TEENS],
      inRain: "Escape Room",
      led: ["Coach Summit"]
    },
    "Gym Games": { at: "Gym", week: [1, 3], bunks: 3, led: ["Coach Tumble"] },
    "Arts & Crafts": {
      at: "Art Room",
      week: [1, 3],
      bunks: 2,
      led: ["Miss Doodle"]
    },
    Ceramics: {
      at: "Clay Studio",
      week: [0, 1],
      bunks: 1,
      for: [SENIORS, TEENS],
      led: ["Mr. Mudpie"]
    },
    Dance: {
      at: "Dance Studio",
      week: [1, 2],
      bunks: 2,
      led: ["Miss Pirouette"]
    },
    Music: { at: "Music Room", week: [1, 2], bunks: 2, led: ["Mr. Tempo"] },
    Drama: { at: "Theater", week: [1, 2], bunks: 1, led: ["Miss Spotlight"] },
    Improv: { at: "Theater", week: [0, 2], bunks: 1, for: [SENIORS, TEENS] },
    Cooking: {
      at: "Teaching Kitchen",
      week: [1, 2],
      bunks: 2,
      led: ["Chef Whisk"]
    },
    Science: {
      at: "Discovery Lab",
      week: [1, 2],
      bunks: 2,
      led: ["Professor Beaker"]
    },
    "Story Time": { at: "Library", week: [1, 3], bunks: 2, for: [JUNIORS] },
    // Color War's own: it takes the place of a day (specialDays below), so no regular week is built with one.
    "Color War Opening": { at: "Dining Hall", week: [0, 0], bunks: 22 },
    "Color War Relays": {
      at: "Big Field",
      week: [0, 0],
      bunks: 7,
      inRain: "Indoor Relays"
    },
    "Tug of War": {
      at: "Back Lawn",
      week: [0, 0],
      bunks: 7,
      inRain: "Indoor Tug of War"
    },
    "Obstacle Course": {
      at: "Adventure Yard",
      week: [0, 0],
      bunks: 7,
      inRain: "Indoor Obstacle Course"
    },
    "Song and Cheer": { at: "Assembly Hall", week: [0, 0], bunks: 7 },
    "Banner Making": { at: "Craft Pavilion", week: [0, 0], bunks: 7 },
    "Team Rally": { at: "Dining Hall", week: [0, 0], bunks: 22 },
    "Final Ceremony": { at: "Dining Hall", week: [0, 0], bunks: 22 },
    // Kept for rain: no week is built with one, so a bunk hasn't had it that day already.
    "Indoor Relays": { at: "Field House", week: [0, 0], bunks: 7 },
    "Indoor Tug of War": { at: "Field House", week: [0, 0], bunks: 7 },
    "Indoor Obstacle Course": { at: "Field House", week: [0, 0], bunks: 7 },
    "Dance Party": { at: "Dining Hall", week: [0, 0], bunks: 4 },
    "Relay Races": { at: "Gym", week: [0, 0], bunks: 1 },
    "Board Games": { at: "Game Lounge", week: [0, 0], bunks: 2 },
    "Puzzle Club": { at: "Game Lounge", week: [0, 0], bunks: 2 },
    "Escape Room": { at: "Game Lounge", week: [0, 0], bunks: 2 },
    Karaoke: { at: "Dining Hall", week: [0, 0], bunks: 1 },
    "Parachute Games": { at: "Dining Hall", week: [0, 0], bunks: 3 },
    "Scavenger Hunt": { at: "Dining Hall", week: [0, 0], bunks: 3 },
    "Paper Airplanes": { at: "Dining Hall", week: [0, 0], bunks: 2 },
    "Camp Bingo": { at: "Dining Hall", week: [0, 0], bunks: 6 },
    "Movie Time": { at: "Dining Hall", week: [0, 0], bunks: 6 },
    Trivia: { at: "Dining Hall", week: [0, 0], bunks: 6 }
  },
  everyDay: {
    "Morning Circle": { in: "Arrival", at: "Dining Hall" },
    Lunch: { in: "Lunch", at: "Dining Hall" },
    "Pack Up": { in: "Dismissal", at: null }
  },
  someDays: {
    "Camp Sing": { in: "Period 6", at: "Dining Hall", on: ["Friday"] }
  },
  electives: {
    name: "Electives",
    in: "Period 5",
    on: ["Tuesday", "Thursday"],
    seats: {
      "High Ropes": 8,
      Cooking: 10,
      Archery: 10,
      Soccer: 12,
      "Arts & Crafts": 12,
      Basketball: 10,
      "Gym Games": 14,
      Ceramics: 6,
      Dance: 12,
      Tennis: 8,
      Science: 12,
      Baseball: 10,
      Drama: 12,
      Music: 12
    }
  },
  // The holiday's Friday.
  shortWeeks: { 2: "Thursday" },
  // Color War in two days, a week apart, with the whole camp together to open each, at lunch and to end it.
  // Its four stations take turns, one division to each (a Friday, clear of the electives, and with it the week's Camp Sing).
  specialDays: {
    "Color War Break": {
      notes:
        "Teams are picked at the opening. Wear your team's color from now on.",
      on: [[7, "Friday"]],
      plan: {
        "Period 1": "Color War Opening",
        "Period 2": turns(BREAK, 0),
        "Period 3": turns(BREAK, 1),
        "Period 4": turns(BREAK, 2),
        "Period 5": turns(BREAK, 3),
        "Period 6": "Team Rally"
      }
    },
    "Color War Finale": {
      notes: "The teams' score is read at the Final Ceremony.",
      on: [[8, "Friday"]],
      plan: {
        "Period 1": "Color War Opening",
        "Period 2": turns(FINALE, 0),
        "Period 3": turns(FINALE, 1),
        "Period 4": turns(FINALE, 2),
        "Period 5": turns(FINALE, 3),
        "Period 6": "Final Ceremony"
      }
    }
  },
  stations: [...new Set([...BREAK, ...FINALE])],
  // Trips, by the divisions that go, taking turns. Mondays and Wednesdays and Fridays are clear of the
  // electives, and no trip is over lunch or a bunk that is away.
  specialEvents: {
    "Farm Trip": {
      notes: TRIP_NOTES["Farm Trip"],
      on: [[1, "Wednesday", "Period 1", "Period 3", [JUNIORS]]]
    },
    "Museum Trip": {
      notes: TRIP_NOTES["Museum Trip"],
      on: [[2, "Monday", "Period 4", "Period 6", [MIDDLES]]]
    },
    "Bowling Trip": {
      notes: TRIP_NOTES["Bowling Trip"],
      on: [[3, "Wednesday", "Period 1", "Period 3", [SENIORS, TEENS]]]
    },
    "Zoo Trip": {
      notes: TRIP_NOTES["Zoo Trip"],
      on: [[4, "Friday", "Period 1", "Period 3", [JUNIORS]]]
    },
    "Mini Golf Trip": {
      notes: TRIP_NOTES["Mini Golf Trip"],
      on: [[5, "Monday", "Period 4", "Period 6", [MIDDLES]]]
    },
    "Water Park Trip": {
      notes:
        "Swimsuit, towel and sunscreen. Buses leave after lunch and are back for pick-up.",
      on: [[6, "Wednesday", "Period 4", "Period 6", [SENIORS, TEENS]]]
    },
    "Beach Trip": {
      notes:
        "The last trip of the summer. Swimsuit, towel and sunscreen; back in time for pack up.",
      on: [[8, "Monday", "Period 4", "Period 6", [JUNIORS, MIDDLES]]]
    }
  },
  off: [
    [3, "Nature Trail"],
    [4, "Story Time"],
    // Away all week, camping.
    [5, "Orcas"],
    [7, "Splash Pool"]
  ]
};
