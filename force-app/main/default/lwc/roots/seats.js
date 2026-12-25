/**
 * Shows the table with its elective seats. They come in the table itself, so there is one thing to
 * show. In a file of its own, as the seats screen's engine is (electiveSeats/place.js), so that a page
 * whose seats take longer can put its own here: it shows the table at once with `seatsComing`, and
 * again with its seats, or with `seatsUnread` when they couldn't be read. Until they are read again, it
 * keeps the season's last-read seats in the table it shows: without them, the hand would play a short
 * elective's card away and deal it back. It handles its own failures:
 * nothing waits for what it returns.
 */
export function showWithSeats(seasonId, table, show) {
  show(table);
}
