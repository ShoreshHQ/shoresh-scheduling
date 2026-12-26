/** Small Camp: 11 bunks, about 150 campers a week (CAMPERS_PER_BUNK, made-up.ts). */
import { TRIP_NOTES, type CampTable } from "./made-up.ts";

const [JUNIORS, MIDDLES, SENIORS] = ["Juniors", "Middles", "Seniors"] as const;

/** Color War's four stations: in each period every division is at another, and in four each has been at all. */
const STATIONS = [
  "Color War Relays",
  "Tug of War",
  "Obstacle Course",
  "Song and Cheer"
] as const;
const turns = (round: number): string[] =>
  [JUNIORS, MIDDLES, SENIORS].map(
    (_, at) => STATIONS[(at + round) % STATIONS.length] ?? ""
  );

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
    "Multipurpose Room": [12],
    // Color War's own places, each for the largest division at once.
    "Big Field": [4],
    "Back Lawn": [4],
    "Adventure Yard": [4],
    "Assembly Hall": [4],
    "Field House": [12]
  },
  activities: {
    "Swim Lessons": {
      at: "Pool",
      week: [3, 5],
      bunks: 3,
      inRain: "Dance Party",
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
      inRain: "Card Games",
      led: ["Coach Hoops"]
    },
    Gaga: {
      at: "Blacktop Court",
      week: [1, 3],
      bunks: 1,
      for: [MIDDLES, SENIORS],
      inRain: "Karaoke"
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
      inRain: "Scavenger Hunt",
      led: ["Ranger Fern"]
    },
    Archery: {
      at: "Archery Range",
      week: [1, 2],
      bunks: 1,
      for: [MIDDLES, SENIORS],
      inRain: "Puzzle Club",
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
    // Color War's own: it takes the place of a day (specialDays below), so no regular week is built with one.
    "Color War Opening": { at: "Multipurpose Room", week: [0, 0], bunks: 11 },
    "Color War Relays": {
      at: "Big Field",
      week: [0, 0],
      bunks: 4,
      inRain: "Indoor Relays"
    },
    "Tug of War": {
      at: "Back Lawn",
      week: [0, 0],
      bunks: 4,
      inRain: "Indoor Tug of War"
    },
    "Obstacle Course": {
      at: "Adventure Yard",
      week: [0, 0],
      bunks: 4,
      inRain: "Indoor Obstacle Course"
    },
    "Song and Cheer": { at: "Assembly Hall", week: [0, 0], bunks: 4 },
    "Final Ceremony": { at: "Multipurpose Room", week: [0, 0], bunks: 11 },
    // Kept for rain: no week is built with one, so a bunk hasn't had it that day already.
    "Indoor Relays": { at: "Field House", week: [0, 0], bunks: 4 },
    "Indoor Tug of War": { at: "Field House", week: [0, 0], bunks: 4 },
    "Indoor Obstacle Course": { at: "Field House", week: [0, 0], bunks: 4 },
    "Dance Party": { at: "Multipurpose Room", week: [0, 0], bunks: 3 },
    "Board Games": { at: "Game Lounge", week: [0, 0], bunks: 2 },
    "Card Games": { at: "Game Lounge", week: [0, 0], bunks: 1 },
    "Puzzle Club": { at: "Game Lounge", week: [0, 0], bunks: 1 },
    "Camp Bingo": { at: "Multipurpose Room", week: [0, 0], bunks: 3 },
    Karaoke: { at: "Multipurpose Room", week: [0, 0], bunks: 1 },
    "Scavenger Hunt": { at: "Multipurpose Room", week: [0, 0], bunks: 2 },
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
  // A day that is Color War all through, late in the season. Its four stations take turns, one division
  // to each, and the whole camp is together to open it, at lunch and to end it.
  specialDays: {
    "Color War": {
      notes: "Wear your team's color. Teams are picked at the opening.",
      on: [[7, "Wednesday"]],
      plan: {
        "Period 1": "Color War Opening",
        "Period 2": turns(0),
        "Period 3": turns(1),
        "Period 4": turns(2),
        "Period 5": turns(3),
        "Period 6": "Final Ceremony"
      }
    }
  },
  stations: STATIONS,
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
      on: [[3, "Wednesday", "Period 1", "Period 3", [SENIORS]]]
    },
    "Zoo Trip": {
      notes: TRIP_NOTES["Zoo Trip"],
      on: [[4, "Friday", "Period 1", "Period 3", [JUNIORS]]]
    },
    "Mini Golf Trip": {
      notes: TRIP_NOTES["Mini Golf Trip"],
      on: [[5, "Monday", "Period 4", "Period 6", [MIDDLES]]]
    },
    "Beach Trip": {
      notes:
        "The last trip of the summer. Swimsuit, towel and sunscreen; back for lunch.",
      on: [[8, "Friday", "Period 1", "Period 3", [MIDDLES, SENIORS]]]
    }
  },
  off: [
    [3, "Music"],
    [5, "Nature Trail"],
    // Away all week, camping.
    [6, "Wolves"]
  ]
};
