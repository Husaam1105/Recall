# Recall

A web app for retaining DSA patterns with NeetCode, Striver's A2Z, GeeksforGeeks and the whole of LeetCode. Each person has their own account and always has exactly one session ready. Days you miss create nothing.

React and TypeScript in the browser, one Cloudflare Worker (Hono) for the API and reminders, and one D1 (SQLite) database. It fits in Cloudflare's free plan.

## Run it on your computer

Needs Node 22 or newer.

```
npm install
npm run keys -- --local     # writes .dev.vars
npm run dev                 # http://localhost:8787
```

Anyone can create an account. For the owner account, open `/?owner` and use the access key `local-dev-key`.

## Deploy

```
npx wrangler login
npx wrangler d1 create recall          # copy the database_id into wrangler.jsonc
npm run db:remote
npm run keys                           # writes recall.keys.txt and secrets.keys.txt
npm run deploy
npx wrangler secret bulk secrets.keys.txt
```

Open your site with `/?owner` at the end and create your account with the access key from `recall.keys.txt`. That makes you the owner. Keep `recall.keys.txt` somewhere safe, such as a password manager, then delete both files. Later updates only need `npm run deploy`, plus `npm run db:remote` if there is a new file in `migrations/`.

**Lost the access key?** Generate a random one, then store its SHA-256 hash with `npx wrangler secret put ACCESS_KEY_HASH`.

## Accounts

- **Signing up:** anyone who opens the site can create an account. Share the plain address.
- **Forgotten passwords:** the owner resets them in the same place and sends the new password privately. No email addresses are collected.
- **Owner locked out:** open `/?owner` and create an account again with the access key. It sets a new username and password and keeps the owner's data.
- **Security:** passwords are salted and hashed with PBKDF2 (100,000 rounds, the most Workers allows) together with a server secret. Sign-in is limited to about 10 tries a minute from one address. Once signed in, each person can make about 120 requests a minute, and 10 imports. Cloudflare counts these approximately, and separately in each of its locations. Changing a password signs out every other device. Changing `SESSION_SECRET` invalidates every password, so avoid it.
- **Privacy:** people cannot see each other's data. Whoever runs the Cloudflare account can read the database, and the sign-up page says so.

New people choose a starting point: **Starting fresh** (Arrays & Hashing onwards), **Partway through** (a topic they pick) or **Revising** (old problems only). Nothing is assumed.

## How questions are chosen

The code is in `src/core/select.ts` and `src/core/replay.ts`. It has no randomness: the same history always gives the same session.

**The clock counts completed sessions, not days.** A session is completed once it has at least one rating. That includes short and partial sessions, so one hard problem is a full day's work. If nothing was rated, it closes and the clock does not move.

**After a rating, a problem becomes eligible again:**

- Red ("Not yet"): next session.
- Yellow ("Needed help"): 2 sessions later.
- Green ("Solved it"): 5 sessions later, then 10, then 20 for repeated greens.
- Red or yellow starts the climb again.
- A green on a problem that was not due yet keeps the interval but does not stretch it.

These are "eligible after" intervals, not deadlines. With a few questions a session, some problems will wait longer. The app never counts them or calls them overdue.

**You choose the size (1 to 5) and the difficulty**, for one session or as your usual. Only problems of that difficulty are picked, so a due problem of another difficulty waits. Problems you add from the library come whatever their difficulty, except in a session whose difficulty you have just chosen.

**You can choose topics too**, for one session or as your usual. Then only those topics come, shared evenly. In revision-only mode, everything you know from them comes before anything new. Otherwise Recall picks, as described below.

**A session of three has three places:**

1. **Needs work.** Anything you queued, then eligible red, yellow and green problems, longest unseen first.
2. **Different pattern.** Old problems you have never rated here come first, rotating through patterns you practised least recently.
3. **Current topic.** An eligible red or yellow problem from the topic, otherwise the next new one in the order of the list you chose. Old problems keep coming back even if you change list. In revision-only mode this place holds another old problem.

A session of one takes these places in turn, so revision and learning both keep moving. Two is the current topic plus places 1 and 2 in turn. Four and five add more of places 2 and 3. If nothing suits a place, it goes to more revision, then more of your topic, then the topics after it.

Place 2 is reserved on purpose. In simulation, always putting red and due problems first left about 55 of 60 old problems untouched after 50 sessions. With the reserved place, more than 50 were revisited.

**Weak topics get extra turns.** A topic is weak when its 8 most recently rated problems went badly enough: reds count 1, yellows half, divided by the number of problems plus 2, and 0.3 or more is weak. It takes at least two rated problems. Every other time place 2 comes up, it goes to the weakest topic not already in the session. The other times it rotates as usual, so nothing is neglected.

**A stuck problem is not just repeated.** After two reds or three yellows in a row (or a mix that adds up to about the same), another problem from its topic comes first: no harder if possible, then one you have solved before, then an easier one. It can be new to you, even in revision-only mode. The stuck problem then returns. If the topic has nothing else, it comes back as normal.

**Two rules use dates.** Neither creates work:

- A problem never repeats on the same day (in your time zone), so a rating tests memory and not what you just read. Queueing a problem overrides this.
- A green problem also becomes eligible after 30, 60 or 120 days unseen (for intervals of 5, 10 and 20).

**Other details**

- The questions in a session stay the same until you change them. Editing an old rating affects later sessions only.
- "Swap for others" replaces the unanswered questions. "Previous set" brings the last ones back. Ratings are always kept.
- The timer is off unless you start it. Time never affects when a problem returns.
- Skipped problems sit out one session. "Don't ask again" pauses a problem until you resume it in the library.
- Nothing derived is stored. Intervals are recalculated from the full attempt history, so editing is always safe. The original rating is kept.

## Reminders

A job runs every 15 minutes. For each session it sends at most one reminder (11:00 in your time zone by default) and one nudge at least 72 hours later, then stays silent. If your last session is finished, it prepares the next one at reminder time on a later day. A reminder is recorded before it is sent, so a failure can lose one but never repeat one.

Each person can have reminders on 5 devices; adding another drops the oldest. Each run reminds at most 6 people, to stay within the free plan, and picks up the rest 15 minutes later. That covers about 48 people who share the same reminder time. Beyond that, raise `PER_RUN` in `src/worker/push.ts` on a paid plan.

These are real push notifications and can arrive when Recall is closed. Limits to know about:

- iPhone and iPad: add Recall to the Home Screen first, then turn reminders on from there.
- Some Android phones delay notifications to save battery.
- On a computer, the browser usually has to be running, even if only in the background.

Use **Send a test** in Settings to check a device.

## Backup

- **Settings, Download backup** saves everything as JSON. Importing it replaces all current data, after downloading a copy of what is there.
- **CSV** needs two columns, `problem,status`. Status is `never`, `attempted` or `confident`. Importing it does not touch your ratings.
- Cloudflare can also restore the database to any minute in the last 7 days: `npx wrangler d1 time-travel restore recall --timestamp=...`

**Free plan CPU limit:** Cloudflare allows 10 ms per request on the free plan, with some tolerance. With 330 attempts of history, everyday requests measured 4 to 8 ms, with occasional spikes up to 18 ms after idle time. Restoring that backup took 92 ms and worked, but a much larger one could be refused. Signing in or up takes about 23 ms because of password hashing. Cloudflare allowed this in testing, but if people see sign-in errors at busy times, the paid plan removes the limit. An import either completes fully or changes nothing, so it is safe to retry.

Recall needs a connection to save. If a save fails, it says so and nothing is lost on the server.

## Assistant endpoint

`GET /api/assistant/status` with the header `Authorization: Bearer <assistant token>` returns the owner's active session ID, how many questions are answered, session counts and the last practice time. It is read-only and returns no problem names, ratings or notes. To switch it off, run `npx wrangler secret delete ASSISTANT_TOKEN_HASH`.

## Tests

```
npm run typecheck
npm test                                # logic, simulation and API against a local D1 database
npx playwright install chromium         # once
npm run build && npm run test:e2e       # desktop and mobile, with accessibility checks
npm run update:problems                 # refreshes the problem catalogue
```

## Problem data

`src/shared/catalogue.json` holds names, topics, difficulties and links only. `npm run update:problems` rebuilds it from the pages LeetCode, NeetCode, takeuforward and GeeksforGeeks publish, and refuses to save if a problem people may have history with would disappear.

- Topics come from NeetCode where it has one, otherwise from the site's own tags, so a few are approximate. Difficulty on Striver's own problems is his basic, core or pro level.
- The big tech list is what GeeksforGeeks tags with at least two of Amazon, Google, Microsoft, Facebook and Apple. Many are LeetCode problems under another name. LeetCode's own company tags are a paid feature, so they are not copied.
- Sessions never pick a new problem you would need LeetCode Premium for from Everything.
