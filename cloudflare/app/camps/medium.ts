/** Medium Camp: 22 bunks, about 300 campers a week (CAMPERS_PER_BUNK, made-up.ts), and electives. */
import type { CampTable } from "./made-up.ts";

const [JUNIORS, MIDDLES, SENIORS, TEENS] = [
  "Juniors",
  "Middles",
  "Seniors",
  "Teens"
] as const;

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
    ["Period 1", "09:20", "10:05"],
    ["Period 2", "10:10", "10:55"],
    ["Period 3", "11:00", "11:45"],
    ["Lunch", "11:50", "12:30"],
    ["Period 4", "12:35", "13:20"],
    ["Period 5", "13:25", "14:10"],
    ["Period 6", "14:15", "15:00"],
    ["Dismissal", "15:05", "15:30"]
  ],
  // At an elective's time a place holds a group of each division it is offered to (ELECT-5.15), so each
  // fits as many as may choose what is there.
  locations: {
    "Main Pool": [4, "Waterfront"],
    "Splash Pool": [2, "Waterfront"],
    "Upper Field": [4, "Outdoors"],
    "Lower Field": [3, "Outdoors"],
    "Tennis Courts": [3, "Outdoors"],
    "Blacktop Court": [2, "Outdoors"],
    Playground: [3, "Outdoors"],
    "Nature Trail": [3, "Outdoors"],
    "Archery Range": [3, "Outdoors"],
    "Ropes Course": [2, "Outdoors"],
    Gym: [4, "Main Building"],
    "Art Room": [4, "Arts Wing"],
    "Clay Studio": [2, "Arts Wing"],
    "Dance Studio": [4, "Arts Wing"],
    "Music Room": [4, "Arts Wing"],
    Theater: [4, "Arts Wing"],
    "Teaching Kitchen": [4, "Main Building"],
    "Discovery Lab": [4, "Main Building"],
    "Game Lounge": [6, "Main Building"],
    Library: [2, "Main Building"],
    "Dining Hall": [24, "Main Building"]
  },
  activities: {
    "Swim Lessons": {
      at: "Main Pool",
      week: [2, 5],
      bunks: 4,
      inRain: "Relay Races",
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
      inRain: "Movie Time",
      led: ["Coach Hoops"]
    },
    Gaga: {
      at: "Blacktop Court",
      week: [0, 3],
      bunks: 1,
      for: [MIDDLES, SENIORS, TEENS],
      inRain: "Camp Bingo"
    },
    "Playground Time": {
      at: "Playground",
      week: [2, 4],
      bunks: 3,
      for: [JUNIORS],
      inRain: "Puzzle Club"
    },
    "Nature Walk": {
      at: "Nature Trail",
      week: [1, 2],
      bunks: 3,
      inRain: "Trivia",
      led: ["Ranger Fern"]
    },
    Archery: {
      at: "Archery Range",
      week: [1, 2],
      bunks: 2,
      for: [MIDDLES, SENIORS, TEENS],
      inRain: "Board Games",
      led: ["Coach Quiver"]
    },
    "High Ropes": {
      at: "Ropes Course",
      week: [1, 1],
      bunks: 2,
      periods: 2,
      for: [SENIORS, TEENS],
      inRain: "Improv",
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
    // Kept for rain: no week is built with one, so a bunk hasn't had it that day already.
    "Relay Races": { at: "Gym", week: [0, 0], bunks: 3 },
    "Board Games": { at: "Game Lounge", week: [0, 0], bunks: 3 },
    "Puzzle Club": { at: "Game Lounge", week: [0, 0], bunks: 3 },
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
      "High Ropes": 24,
      Tennis: 28,
      Archery: 24,
      Soccer: 28,
      Basketball: 24,
      Baseball: 24,
      "Arts & Crafts": 28,
      Ceramics: 14,
      Dance: 28,
      Music: 24,
      Drama: 20,
      Cooking: 24,
      Science: 28,
      "Gym Games": 30
    }
  },
  // The holiday's Friday.
  shortWeeks: { 2: "Thursday" },
  off: [
    [1, "High Ropes"],
    [3, "Tennis Courts"],
    [4, "Ceramics"],
    // On an overnight trip.
    [5, "Orcas"],
    [7, "Splash Pool"]
  ]
};
