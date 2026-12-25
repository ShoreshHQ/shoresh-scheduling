/**
 * Shows the table with its elective seats. They come in the table itself, so there is one thing to
 * show. In a file of its own, as the seats screen's engine is (electiveSeats/place.js), so that a page
 * whose seats take longer can put its own here: it shows the table at once, and again with its seats,
 * or with `seatsUnread` when they couldn't be read.
 */
export function showWithSeats(seasonId, table, show) {
  show(table);
}
