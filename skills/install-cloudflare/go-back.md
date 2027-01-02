# Going back a day

Puts the camp back to how it was 24 hours ago (or any time in the last 30 days). **Everything saved
since then is lost**, and the list of people goes back too: anyone removed since can get in again,
and anyone added since can't. Say this, and the time, before the person says yes. Only the owner can.
Never tried on a real account.

1. The person saves a camp file first (**Settings**, **Save Camp File**), so today isn't lost for good
   [not seen].
2. The person, in the dashboard: **Workers & Pages**, `camp-scheduling`, **Settings**, **Variables and
   Secrets**, **Add** `GO_BACK` with the value `on`, then **Deploy** [not seen].
3. Work out the time, with its zone, and write the person the line below with it filled in. For a day
   ago: `node -e 'console.log(new Date(Date.now() - 864e5).toISOString())'`.

   ```js
   await (
     await fetch("/camp/go-back", {
       method: "POST",
       headers: { "content-type": "application/json" },
       body: JSON.stringify({ to: "<the time>" })
     })
   ).json();
   ```

4. The owner, signed in to Shoresh, pastes it into the browser's console on that page (developer
   tools, **Console**) [not seen]. The answer says in `words` what was undone, and holds an `undo`
   code, good for 30 days: they keep it. Sending `{ undo: "<code>" }` the same way takes the put-back
   back.
5. Reload the page and look.
6. In the dashboard, delete `GO_BACK`, then **Deploy** [not seen]. `camp-settings.sh` ends 0 once it
   is gone.

If an answer is lost, see
[Putting a camp back](../../docs/conversion/cloudflare.md#putting-a-camp-back).
