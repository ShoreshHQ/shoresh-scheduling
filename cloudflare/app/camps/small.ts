/** Small Camp: 11 bunks, about 150 campers a week (CAMPERS_PER_BUNK, made-up.ts). */
import type { CampTable } from "./made-up.ts";

const [JUNIORS, MIDDLES, SENIORS] = ["Juniors", "Middles", "Seniors"] as const;

export const smallCamp: CampTable = {
  name: "Small Camp",
  divisions: {
    [JUNIORS]: ["Minnows", "Ducklings", "Chipmunks", "Tadpoles"],
    [MIDDLES]: ["Otters", "Foxes", "Herons", "Badgers"],
    [SENIORS]: ["Owls", "Hawks", "Wolves"]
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
    Pool: [3, "Waterfront"],
    "Sports Field": [3],
    "Blacktop Court": [2],
    Playground: [2],
    "Nature Trail": [2, "Woods"],
    "Archery Range": [2, "Woods"],
    Gym: [2],
    "Art Room": [3],
    "Music Room": [1],
    Stage: [3],
    "Teaching Kitchen": [3],
    "Discovery Lab": [3],
    "Game Lounge": [4],
    Library: [1],
    "Multipurpose Room": [12]
  },
  activities: {
    "Swim Lessons": {
      at: "Pool",
      week: [3, 5],
      bunks: 3,
      inRain: "Relay Races",
      priority: "High",
      oneDivisionAtOnce: true,
      led: ["Coach Marina"]
    },
    Soccer: {
      at: "Sports Field",
      week: [1, 3],
      bunks: 2,
      inRain: "Board Games",
      led: ["Coach Dash"]
    },
    Kickball: {
      at: "Sports Field",
      week: [1, 3],
      bunks: 2,
      inRain: "Camp Bingo",
      led: ["Coach Rally"]
    },
    Basketball: {
      at: "Blacktop Court",
      week: [1, 3],
      bunks: 1,
      for: [MIDDLES, SENIORS],
      inRain: "Puzzle Club",
      led: ["Coach Hoops"]
    },
    Gaga: {
      at: "Blacktop Court",
      week: [1, 3],
      bunks: 1,
      for: [MIDDLES, SENIORS],
      inRain: "Movie Time"
    },
    "Playground Time": {
      at: "Playground",
      week: [2, 4],
      bunks: 2,
      for: [JUNIORS],
      inRain: "Movie Time"
    },
    "Nature Walk": {
      at: "Nature Trail",
      week: [1, 3],
      bunks: 2,
      inRain: "Puzzle Club",
      led: ["Ranger Fern"]
    },
    Archery: {
      at: "Archery Range",
      week: [1, 2],
      bunks: 1,
      for: [MIDDLES, SENIORS],
      inRain: "Camp Bingo",
      led: ["Coach Quiver"]
    },
    "Gym Games": { at: "Gym", week: [1, 3], bunks: 2 },
    "Arts & Crafts": {
      at: "Art Room",
      week: [2, 4],
      bunks: 2,
      led: ["Miss Doodle"]
    },
    Music: { at: "Music Room", week: [1, 2], bunks: 1, led: ["Mr. Tempo"] },
    Drama: { at: "Stage", week: [1, 2], bunks: 1, led: ["Miss Spotlight"] },
    Cooking: {
      at: "Teaching Kitchen",
      week: [1, 2],
      bunks: 1,
      led: ["Chef Whisk"]
    },
    Science: {
      at: "Discovery Lab",
      week: [1, 2],
      bunks: 1,
      led: ["Professor Beaker"]
    },
    "Story Time": { at: "Library", week: [1, 3], bunks: 1, for: [JUNIORS] },
    // Kept for rain: no week is built with one, so a bunk hasn't had it that day already.
    "Relay Races": { at: "Gym", week: [0, 0], bunks: 2 },
    "Board Games": { at: "Game Lounge", week: [0, 0], bunks: 2 },
    "Puzzle Club": { at: "Game Lounge", week: [0, 0], bunks: 2 },
    "Camp Bingo": { at: "Multipurpose Room", week: [0, 0], bunks: 3 },
    "Movie Time": { at: "Multipurpose Room", week: [0, 0], bunks: 4 }
  },
  everyDay: {
    "Morning Circle": { in: "Arrival", at: "Multipurpose Room" },
    Lunch: { in: "Lunch", at: "Multipurpose Room" },
    "Pack Up": { in: "Dismissal", at: null }
  },
  someDays: {
    "Camp Sing": { in: "Period 6", at: "Multipurpose Room", on: ["Friday"] }
  },
  electives: {
    name: "Electives",
    in: "Period 5",
    on: ["Tuesday", "Thursday"],
    seats: {
      Archery: 8,
      Cooking: 8,
      Basketball: 10,
      "Arts & Crafts": 8,
      Soccer: 10,
      Science: 8,
      Drama: 8,
      // The youngest's own, beside the five above that suit them too.
      "Playground Time": 10,
      "Story Time": 8
    }
  },
  // The holiday's Friday.
  shortWeeks: { 2: "Thursday" },
  off: [
    [3, "Music"],
    [5, "Nature Trail"],
    // Away all week, camping.
    [6, "Wolves"]
  ]
};
