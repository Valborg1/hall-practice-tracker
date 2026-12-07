# Practice Tracker: build plan

Status: reviewed with /plan-eng-review and /plan-design-review on 2026-12-06. Ready to build.

Turn the cloned Word Tracker into a practice tracker for a **singing** teacher's students. Students log practice minutes against their own daily or weekly goal and keep a streak. Admins (you first, then the teacher) create Classes, watch every student's progress, and download an Excel report per class.

## Decisions

| # | Decision |
|---|---|
| P1 | Students join with a **class code**. Admins share a link `…/?join=K7P2QX` that pre-fills the code; students can also type it. |
| P2 | Students see **only their own** progress. There's no leaderboard, class total or Group tab. |
| P3 | **Streak revival:** one missed day or week is forgiven if the next one is met. The forgiven period doesn't add to the count. Two misses in a row reset the streak to 0. There's no limit, so practicing every other day never resets the streak; it grows by 1 per met day (OV7). |
| P4 | **One account belongs to one class.** Next term the student signs up again. Accounts log in with email + password (changed 2026-12-06, see ACCT). |
| ACCT | **Email accounts (2026-12-06).** Sign-up collects first name, last name, the student's own email and a password; there is no username. One email can hold several accounts (siblings, past terms): login tries each and the password picks. Two live accounts (an admin, or a class that hasn't ended) on one email can't share a password. If several match, admin first, then an unfinished class, then the latest class start. Same email + same name in the same class is refused as "already joined". Every tab keys on a generated user id. Students see their first name; the teacher sees full names; the report has First name, Last name and Email, sorted by last name. |
| P5 | **A class is active until its end date has passed**, so upcoming classes count as active. A class is inactive once its end date is past. Admins can edit the dates. There's no manual archive. |
| P6 | **Admins:** every admin sees every class. Admins are created **only from the Sheet menu** "Practice Tracker > Set admin login". The README says to run it from the Sheet, not the script editor, and that every Sheet editor can run it, so share the Sheet only with admins. Admins are removed by deleting their row. |
| P7 | The report is a **real .xlsx file** built in the browser. **Changed during the build (2026-12-06):** SheetJS Community Edition can't write bold cells, so a small dependency-free writer (`xlsx-writer.js`, about 150 lines, with tests) replaces the vendored SheetJS. It still loads only when Download is clicked, from the same origin. |
| P8 | **No rest days.** Every day counts the same. |
| 1A | **Scoping is done on the server.** A student's `state` contains only their own data. Admins get `classes` (the list) and `classData(id)` (one class). Every action checks role and class. |
| 2A | **The math moves to `logic.js`:** pure functions for dates, goals, streaks, stats and report rows. `index.html` loads it, and Node tests import it. |
| 3A | **Short weeks:** weeks run Sunday to Saturday. A week cut short by the student's record start or the class end has its goal scaled to the days in range, rounded up: `ceil(goal × days / 7)`. |
| 4A + OV1 | **A change of goal type (daily ↔ weekly) takes effect next Sunday** and starts a new streak. The current week finishes under the old type. Profile shows "Your weekly goal starts Sun, Jan 11" and warns that the streak restarts. A change to the amount alone applies today and keeps the streak. Type changes are refused if next Sunday falls after the class ends. Before the record start, any change applies from the record start. |
| 6A | **One Goals table.** Sign-up writes the first goal as a Goals row with `from = class.start`, and the `dailyGoal` column is dropped. For dates before the first row, `goalOn` falls back to the earliest goal (OV8), which covers class dates moved earlier. Sign-up offers Daily or Weekly. |
| 7A | **Full conversion:** minutes everywhere, including identifiers, and public-domain quotes about music and singing. Streak Savers, rest days, the student Group tab and the Share buttons are removed. **D4:** project title becomes an optional **Voice part** picker: Soprano, Mezzo-soprano, Alto, Tenor, Baritone, Bass, Not sure yet (Users column `voicePart`). **D9:** the app is named by a `STUDIO_NAME` setting in `Code.gs` (for example "Ms. Hall's Voice Studio"), returned by `info`. It falls back to "Practice Tracker". The browser tab reads "<Studio> · Practice". |
| 8A → D2 | **Time entry uses two boxes, hours and minutes.** Hours is optional and empty by default (0). Minutes over 59 are accepted and normalized, so 90 is shown back as "= 1 h 30 min". Total minutes = `hours × 60 + minutes`. Both boxes empty, or a total of 0, gives "Enter some minutes". The cap is 12 h (720 min) a day. `logic.parseDuration(h, m)` replaces `parseMinutes`, and the same two boxes are used in the day editor and the admin entry form. |
| 9A | **Tests run with `node --test`** and need no installs. They cover unit tests of `logic.js`, and `Code.gs` running against an in-memory fake Sheet. A final `/qa` pass happens in a browser. |
| 10A + OV5 | **Reads take no lock.** Writes take the lock, change the Sheet, **release the lock**, then build the reply outside it. |
| OV2 | **A student's record starts on their join date:** `recordStart = max(class.start, joinDate)`. Goal %, goal-met counts, streaks and the report count from there. Students can still backfill class days before they joined; those minutes count toward totals, but a missing day before the join date is never held against them. |
| OV3 | **Rejoining:** opening a `?join=` link while logged in shows "You're logged in as Emma (Spring Voice, ended). Log out and join Fall Voice 2027?" (Superseded: names no longer need to be unique; see ACCT.) |
| OV4 | **Change password** is in Profile for every user and asks for the current and new password. The teacher changes the password you set for her. |
| OV6 | **A class can end while a streak is at risk.** The streak keeps its count, and the report and the page show the same number. |
| OV8 | **Fresh Sheet.** `Code.gs` finds columns by header name and never by number. |
| SEC | **Security hardening is part of this build** (chosen 2026-12-06):<br>• Sessions expire `SESSION_DAYS = 90` days after they're created; expired ones are refused and pruned at each login.<br>• Failed logins are counted per email in `CacheService`. 5 failures in 15 minutes gives "Too many tries. Wait 15 minutes or ask your teacher to reset your password." A successful login or an admin reset clears the count.<br>• Each Users row stores its hash rounds (a `rounds` column). The default is raised from 200 to the highest value that keeps a login under ~300 ms, measured on the real deployment.<br>• The minimum password stays at 6 characters, since many users are kids. |

## Architecture

```
  Student phone / Admin laptop
  ┌──────────────────────────────────────────────┐
  │ index.html  UI: render(), events, xlsx export│
  │   ├─ logic.js  pure: parseDuration, goalOn,  │
  │   │  recordStart, weekGoal, periods, streak, │
  │   │  stats, reportRows  (also used by tests) │
  │   └─ xlsx-writer.js  (lazy, same origin)     │
  └───────────────┬──────────────────────────────┘
                  │ POST {action, token, ...}  (text/plain, no CORS preflight)
                  ▼
  Apps Script doPost(e)
     READ  (info, classByCode, state, classes, classData) ─► no lock ─► reply
     WRITE (everything else) ─► lock ─► change Sheet ─► unlock ─► build reply
     auth(token) ─► user {role: student|admin, classId}
     ├─ student ─► state: me + own class + own goals + own entries
     └─ admin   ─► state: me + classes (with counts);  classData(id): one class
                  ▼
  Google Sheet (fresh; all cells plain text; columns found by header name)
     Classes  id | name | code | start | end | createdAt
     Users    id | email | firstName | lastName | passwordHash | salt | rounds | role | classId | voicePart | joined | createdAt
     Entries  userId | date | minutes | updatedAt
     Goals    userId | from | type | goal | updatedAt
     Sessions token | userId | createdAt
```

`joined` is the sign-up date (`YYYY-MM-DD` in `TIME_ZONE`). The README setup asks you to confirm `TIME_ZONE` for the teacher's location.

### Server actions

| Action | Auth | Lock | Notes |
|---|---|---|---|
| `info` | none | no | today, limits |
| `classByCode` | none | no | returns `{name, start, end, open}` for a valid code. Unknown code → "That class code isn't right. Check with your teacher." |
| `register` | none | yes | `{code, firstName, lastName, email, password, goalType, goal, voicePart}`. Refused if the code is unknown or the class has ended. Allowed before the class starts. Writes a Users row (with `joined`) and the first Goals row (`from = class.start`). Same email + name in the class returns JOINED; a password another live account on the email uses returns PASSWORD (ACCT). |
| `login` / `logout` | –/token | yes | `login` checks the failure count first, records failures, clears it on success, and prunes expired sessions. `auth` refuses sessions older than `SESSION_DAYS`. |
| `changePassword` | any | yes | `{current, next}`, at least 6 characters. Signs out the user's other sessions. |
| `state` | student | no | `{me, class, goals, entries, today, config}` |
| `addMinutes` | student | yes | uses the server's date. Refused outside `[class.start, min(today, class.end)]`. |
| `saveEntry` / `deleteEntry` | student | yes | the date must be within `[class.start, min(today, class.end)]` |
| `setGoal` | student | yes | type change → `from = next Sunday`; amount change → `from = today`; either one before the record start → `from = recordStart`. Setting again replaces a pending row. Refused after the class ends. |
| `updateProfile` | student | yes | voicePart (one of the fixed list, or blank) |
| `state` | admin | no | `{me, classes:[…with studentCount, status]}` |
| `classData` | admin | no | `{class, students:[{id, email, firstName, lastName, voicePart, joined, goals, entries}]}` |
| `createClass` / `updateClass` | admin | yes | name required; start and end required, with `start ≤ end`. The code is 6 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` and regenerated on collision. Shrinking the dates hides entries outside the new range but doesn't delete them. |
| `adminSaveEntry` / `adminDeleteEntry` / `adminResetPassword` / `adminRemoveStudent` | admin | yes | the target must be a student |
| `setAdminLogin()` | Sheet menu | yes | `onOpen` adds the menu. It prompts with `getUi()` and creates or updates an admin. If `getUi()` is unavailable, it tells you to run it from the Sheet menu. |

A student calling any admin action gets "Only an admin can do that." An admin calling a student-only action gets a clear error. Both cases are tested.

## Streak rules (logic.js)

```
recordStart = max(class.start, joined)
last        = min(today, class.end)

segments: the goal history split wherever the goal TYPE changes
          (type changes always start on a Sunday, so segments align to weeks)
current segment = the one containing `last`; only it counts for the current streak

periods of the current segment, from max(segment.from, recordStart) to `last`:
  daily  → each date
  weekly → each Sun–Sat week with ws ≤ last;
           goal = goal in effect on the week's last in-range day,
           scaled ceil(goal × inRangeDays / 7) when the week is short

status(period): met | missed (period over, not met) | open (current, not met yet)

walk:  current = 0, atRisk = false, longest = 0
  met    → current += 1; atRisk = false; longest = max(longest, current)
  missed → if atRisk or current == 0: current = 0; atRisk = false
           else atRisk = true            # forgiven if the next period is met
  open   → no change                     # today / this week never breaks a streak

After class end: frozen; atRisk is dropped and the count is kept (OV6).
Longest streak: max over every segment.
UI: atRisk && current > 0 → "Meet today's goal to keep your 5-day streak."
                             or "Meet this week's goal to keep your 3-week streak."
```

A daily "met" is `minutes ≥ goal`. A day with some practice below the goal counts as missed for the streak, but the calendar shows it as practiced.

## Screens

### Look and feel: "Warm studio" (approved mockup A)

**Tokens.** Every pair was checked against WCAG; contrast ratios are shown in brackets.

| Token | Light | Dark (follows `prefers-color-scheme`, D7) | Use |
|---|---|---|---|
| `--paper` | `#faf5ef` cream | `#1a1420` aubergine | page and input fill |
| `--sheet` | `#ffffff` | `#231b2a` | cards, tab bar |
| `--ink` | `#2b2130` (14.2:1) | `#f3ecf2` (15.5:1) | text |
| `--soft` | `#6e6372` (5.3:1) | `#b3a6b6` (7.2:1) | labels and hints |
| `--rule` | `#eadfd6` | `#3a2f42` | borders |
| `--track` | `#f1e7ee` | `#33283b` | empty progress bar |
| `--plum` | `#7a2e64` (8.7:1) | `#e3a6cf` (8.4:1) | the one accent: buttons, goal met, the active tab |
| `--plum-light` | `#eed6e6` | `#4a2a42` | days practiced (under the goal) |
| `--plum-mid` | `#c98bb5` | `#8a4a76` | the quote rule |
| `--on-plum` | `#ffffff` | `#1f1020` | text on plum |
| `--coral` | `#d4673e` (3.6:1, UI only) | `#f09a72` | the Today ring and the goal-met bar flash |
| `--coral-text` | `#b4532c` (5.0:1) | `#f09a72` (7.6:1) | the at-risk line |
| `--danger` | `#b3261e` (6.5:1) | `#f2a097` (8.1:1) | errors, destructive buttons |

**Type.**
- **Fraunces:** headings, and **every numeral** (D6). That covers the calendar, stats, totals, inputs, and numbers inside sentences and toasts.
- **Atkinson Hyperlegible:** all other text.
- **The numeral rule:** every number is rendered through one helper, `num(n)` → `<span class="num">`, with `font-variant-numeric: tabular-nums lining-nums`. No raw number reaches the page in Atkinson, whose zeros are slashed.
- **Sizes:** base 16px/1.5; Today's count 1.7rem; the name 1.5rem; stat values 1.3rem; labels 0.85rem.

**Shape.**
- Cards: 14px radius, 1px `--rule` border, 18px padding (14px below 360px).
- Inputs and buttons: 10px radius, 52px tall in the Add row.
- Calendar days: 9px radius.
- Logo: a single ♪ note mark in `--plum`, followed by `STUDIO_NAME`.

**Motion.** Only the goal-met moment (D3) moves. When Today first reaches the goal:
- The bar's fill eases from `--coral` to `--plum` over 400 ms.
- 3–4 small ♪ shapes rise about 24px from the bar's end and fade out (600 ms).
- The message reads "Goal met! 32 of 30 min. Bravo, Maya."
- This happens once per day, or once per week for a weekly goal. There's no sound. Under `prefers-reduced-motion` the colour changes with no movement.

**Voice and copy.** Copy is warm, short, and written for young readers; it never says "failed" or "missed" to a student.
- At risk (D5), in `--coral-text` in the Today section: "Practice today to keep your 14-day streak going." For a weekly goal: "Practice this week to keep your 3-week streak going."
- After a reset: "New streak starts today."
- The Streak tile's sub-line always shows the best streak. The at-risk message appears only in the hero, not twice.

### Student screens (tabs: My practice · Profile)

```
My practice, 390px. First: who and today, plus Add. Second: momentum. Third: history.
┌───────────────────────────────┐
│ ♪ Ms. Hall’s Voice Studio  Wk 3/12 │ studio name on one line with an ellipsis; badge hidden below 360px
│ │ Where words fail, music speaks. │ quote stays at the top (your call); public-domain quotes about music
├───────────────────────────────┤
│ Maya                          │ name · voice part · class
│ Soprano · Spring Voice        │
│ Today            20 of 30 min │ ← Fraunces numbers; a weekly goal reads "This week"
│ ▓▓▓▓▓▓▓░░░░                   │
│ 10 more minutes to meet today’s goal. / coral at-risk line
│ Add practice                  │ fieldset + legend
│ [ hours ] [minutes] [  Add  ] │ three equal columns (grid 1fr 1fr 1fr, 10px gap), all 52px tall
├───────────────┬───────────────┤
│ Streak        │ This month    │ two tiles only (Needed / day removed)
│ 14 days       │ 556           │
│ best 14       │ of 930 min    │
├───────────────┴───────────────┤
│ ‹ March 2027 ›   calendar     │ month switcher limited to the class's months
│ legend · weekly goal list     │
└───────────────────────────────┘
```

- **Calendar:**
  - Days outside the class are dimmed and can't be tapped.
  - States: met, practiced, none, future, today (coral ring), selected, outside.
  - The day editor sets a day's total with the same hours and minutes boxes.
  - The weekly goal list sits under the calendar, with "(short week)" on scaled weeks.
- **After the class ends:** the page is read-only, with no Add box and no day editor. A final card shows "Spring Voice is finished. You practiced 1,240 minutes, and your longest streak was 21 days. Bravo!"
- **Profile:**
  - The goal: Daily or Weekly, with any pending type change and its start date, and the warning that switching restarts the streak.
  - Goal history.
  - Streak rules in 3 short lines.
  - Voice part.
  - Change password.
  - Log out.
- **`?join=` while logged in:** the OV3 prompt.
- **Refreshing:** `state` is refetched when the tab becomes visible, and when the date rolls over while the page stays open.

**Sign-up (the join link), in journey order:**
1. A class card first: "Joining **Spring Voice** · Ms. Hall’s Voice Studio · Mar 1 – May 21".
2. First name and last name side by side, then "Your email" ("You’ll log in with it.").
3. The password.
4. The goal: Daily or Weekly, plus the amount.
5. Voice part (optional, 7 choices).
6. The **Join class** button.

On the first visit, an empty-state card points at the Add box: "Sing a little today and add your minutes here."

### Admin screens (tabs: Classes · Profile)

- **Classes:**
  - The active list (upcoming and running), with the "Show inactive (n)" toggle.
  - Each row shows the name, dates, a status chip ("Starts in 5 days", "Week 3 of 12", "Finished"), the student count and **Copy join link**.
  - New class form: name, start and end, all required.
  - With no classes at all, the New class form is open, under the line "Create your first class".
- **Class page:**
  - A breadcrumb: "Classes › Spring Voice".
  - The header shows the dates, the student count, the code and Copy link, plus Edit and **Download report**.
  - **The roster defaults to "Needs a nudge" (D2A):** students with the most days since they last practiced come first, then everyone else by name. Other sorts are Name, Streak and Total.
  - **Under 720px (D8):** two-line rows. Line 1: name, plus the streak on the right. Line 2: a status such as "4 days since practice" (coral) or "20 of 30 today ✓".
  - **720px and wider:** the page widens to 960px and becomes a sortable table: Student · Voice part · Goal · Today or week · Streak · Class total · Last practiced.
  - With 0 students: the join link is shown large with Copy, under "Share this link with your students".
- Student page: the student dashboard, read-only, plus admin tools: edit or delete an entry, reset the password, remove the student.
- Profile: change password, log out.

**Report** (`<class name> report <date>.xlsx`)
- Sheet "Summary", one row per student: Student, Voice part, Joined, Current goal (for example "30 min/day"), Total minutes, Days practiced, Avg min per practice day, Days met (e.g. "18 of 24"), Weeks met (e.g. "2 of 3"), Goal met %, Current streak, Longest streak, Last practiced. Counting starts at `recordStart`.
- Sheet "Daily log": one row per student per day with minutes > 0.
- The header row is bold and frozen. Numbers are stored as numbers.

### Interaction states

```
FEATURE           | LOADING                | EMPTY                                  | ERROR                                 | SUCCESS                        | SPECIAL
------------------|------------------------|----------------------------------------|---------------------------------------|--------------------------------|------------------------------
Sign-up (?join=)  | "Checking class code…" | no code: "Ask your teacher for your    | bad code, inline: "That code isn't    | My practice + first-day card   | class not started: "Class
                  | button disabled        | class link" + code box                 | right." ended: "This class has        |                                | starts Mon, Mar 1. Set your
                  |                        |                                        | finished."                            |                                | goal now."
My practice       | header + "Loading your | first day: 0 of 30, Streak "Start      | network: toast, typed values kept     | Add: toast + Undo, bar grows;  | at risk: coral line (D5);
                  | practice…"             | today", plain calendar                 |                                       | goal met: the D3 moment        | class ended: final card
Add (h + m)       | button "Adding…"       | both empty → "Enter some minutes"      | over 12 h: "That’s more than 12 hours | toast "Added 1 h 30 min. Today:| 90 minutes → 1 h 30 min
                  |                        |                                        | in a day." (inline)                   | 50 of 30 min." + Undo          |
Day editor        | "Saving…"              | "Nothing logged"                       | outside the class: day not tappable   | "Thu, Mar 18 updated."         | —
Admin Classes     | "Loading classes…"     | form open + "Create your first class"  | inline field errors                   | new class on top, Copy focused | "Show inactive (n)"
Class page        | "Loading students…"    | big join link + Copy                   | toast + Try again                     | —                              | upcoming status chip
Download report   | button "Preparing…"    | 0 students: disabled + reason          | "Couldn’t load the report tool. Try   | file saved; toast "Report      | —
                  |                        |                                        | again."                               | downloaded"                    |
```

### Accessibility and responsive

- The student column is at most 560px; the admin class page is at most 960px from 720px up.
- Everything is checked at 320, 390 and 1280px.
- The Add row is a `fieldset` with the legend "Add practice". "hours" and "minutes" are visible labels, not placeholders. Both use `inputmode="numeric"` and `enterkeyhint="done"`, and Enter submits.
- Every calendar day has an `aria-label` ("Thu, Mar 18: 20 minutes, today"). The minutes inside a cell (11px) are supplementary, since the same figure is in the label and the day editor.
- The toast is a `role="status"` live region.
- The focus ring is 3px `--plum`.
- Touch targets are at least 44px.
- The at-risk and goal-met states are always text, never colour alone.
- Motion is off under `prefers-reduced-motion`.

### Approved mockups

| Screen | Mockup | Direction | Notes |
|---|---|---|---|
| My practice, light | `~/.gstack/projects/Valborg1-hall-practice-tracker/designs/my-practice-20261206/approved-A-light.png` (+ `.html`) | Warm studio | The build reference. Normal day, hours and minutes, two tiles |
| My practice, dark, at risk | `…/approved-A-dark.png` (+ `.html`) | Warm studio, plum night | At-risk line in the hero; the tile keeps "best" |
| My practice, 320px | `…/approved-A-light-320.png` | — | Three equal columns fit at 320px (about 76px each) |
| Explored, not chosen | `…/variant-B.png` (bright and playful), `…/variant-C.png` (concert hall) | — | For reference only |

### Design: NOT in scope

- **Admin mockups:** the admin pages reuse the student tokens and patterns; check them with `/design-review` after the build.
- **Sound effects:** D3 has no sound.
- **Themes the teacher can pick:** one palette, light and dark.

## Tests (9A)

```
tests/
  fake-apps-script.js   in-memory SpreadsheetApp/Sheet/Range (cells may hold Date and
                        Number values like the real Sheet), Utilities (node crypto,
                        Intl time-zone formatDate), LockService (records acquire and
                        release order), ContentService, a fake getUi; loads Code.gs into
                        a vm context with a settable clock (Code.gs reads the date
                        through now(), so FAKE_TODAY isn't needed in tests)
  logic.test.js         parseDuration, goalOn, recordStart, weekGoal, periods, streak,
                        stats, reportRows
  server.test.js        every action × role, validation, date windows, locking
package.json            {"scripts":{"test":"node --test \"tests/*.test.js\""}}   no dependencies
  xlsx-writer.test.js   the zip is valid, bold frozen header, numbers stay numbers
  dev-server.js         `npm run dev`: the page plus Code.gs on the fake Sheet with demo data
```

Must-have cases:
- **parseDuration(h, m):**
  - Valid: (`''`, `25`) → 25, (`1`, `30`) → 90, (`''`, `90`) → 90, (`2`, `''`) → 120, (`12`, `0`) → 720.
  - Invalid: (`''`, `''`), (`0`, `0`), (`-1`, `10`), (`1.5`, `0`), (`abc`, `5`), (`12`, `1`).
- **num():** wraps every numeral; a snapshot of the rendered My practice contains no digits outside `.num`.
- **Roster sort:** "Needs a nudge" orders by days since practice, descending, then by name; students who have never practiced come first.
- **goalOn:** before the first row (falls back to the earliest), on a boundary, with a pending future row.
- **streak, daily:**
  - met, missed, met gives 2.
  - missed, missed gives 0.
  - met, missed, then today open gives 1 and at risk.
  - A practiced-but-under-goal day counts as missed.
  - Alternating met and missed keeps growing.
  - A class that ends at risk keeps its count.
  - The longest streak survives a reset.
- **streak, weekly:** the same patterns per week. A short first week (counted from the record start) and a short last week are scaled. A class shorter than a week works. No weeks after today are counted.
- **Goal type switch:** a switch on a Wednesday in both directions takes effect the next Sunday and starts a new streak. An amount-only change keeps it. A type change refused because next Sunday is after the class end.
- **Late joiner:** days before the join date are never counted as missed, and backfilled minutes count in the totals.
- **Server:**
  - Register with a bad code, an ended class, before the class starts, a duplicate name in a different case (with the hint), and goal ranges for both types.
  - A student calling each admin action is refused.
  - A student's `state` contains no other student's data.
  - `classData` requires an admin.
  - Entries outside the class dates, and future entries, are refused.
  - Class validation: missing dates, `end < start`, code uniqueness.
  - The active/inactive split.
  - Reads never lock.
  - Writes release the lock before the reply is built.
  - `changePassword`: wrong current password, a short new one, and other sessions signed out.
  - `setAdminLogin`: creates, updates, and handles a missing `getUi`.
  - `normalize` handles Date and Number cells.
  - Security:
    - A session 91 days old is refused, and login prunes expired sessions.
    - The 6th failed login within 15 minutes is refused even with the right password.
    - Success, or an admin reset, clears the failure count.
    - The hash uses the row's own `rounds`.
  - Columns are found by header name, including when the columns are in a different order.

## What already exists (reused)

| Need | Existing code | Plan |
|---|---|---|
| Calendar, month switcher, day editor | `calendarHTML`, `monthNavHTML`, `dayEditorHTML` | reuse; bound to the class's dates |
| Add box with Undo, toasts, busy state | `addWords`, `toast`, `run` | reuse, renamed to minutes |
| Goal history and weekly goal records | `setGoal`, `goalOn` (already falls back to the earliest goal), `goalRecord` | move to `logic.js`; drop the base-goal special case |
| Student detail for an admin | `dashboardHTML(u, false)` | reuse |
| Class roster | `groupHTML`, `groupStats` | adapt into the admin class page |
| Admin tools | Admin tab: reset password, remove, edit entry | reuse, scoped to students |
| Refresh when the tab returns | `visibilitychange` handler | reuse; add the date-rollover check |
| Auth, sessions, hashing | `Code.gs` | reuse the logic; replace the fixed column numbers with header lookup |
| `streaks()` | rest Sundays and Savers | **rewrite** to the rules above |

## NOT in scope

- **Several classes per account, or moving students between classes:** P4 is one account per class.
- **Notes or pieces per practice session:** this tracks minutes only.
- **Deleting a class, rotating a join code, closing sign-up early:** you chose on 2026-12-06 not to track these.
- **Managing admins in the app:** P6 puts this in the Sheet menu only.
- **Playwright end-to-end tests:** 9A uses `/qa` instead.
- **A limit on streak revivals:** OV7 keeps revivals unlimited.

## Failure modes

| Path | Realistic failure | Test | Handled | User sees |
|---|---|---|---|---|
| `addMinutes` | the page is open past midnight or past the class end | yes | the server's date is used and checked against the class window; the page refetches when the date rolls over | toast naming the day, or "This class has ended." |
| `register` | a mistyped code | yes | `classByCode` fails | "That class code isn't right. Check with your teacher." |
| `register` | same email and name already in the class | yes | JOINED | "You’ve already joined… Log in with your email and password." |
| `register` | a sibling on the same email picked the same password | yes | PASSWORD | "Someone already uses that password with this email. Pick a different password." |
| `?join=` | the browser holds last term's login | manual (`/qa`) | OV3 prompt | "Log out and join …?" |
| role checks | a student posts `classData` directly | yes | `requireAdmin` | error, no data |
| reads with no lock | a read happens during a delete | no (harmless) | the next refresh fixes it | numbers are stale for a moment |
| xlsx export | the vendored file fails to load | manual (`/qa`) | try/catch on the dynamic load | "Couldn't load the report tool. Try again." |
| class dates edited | entries fall outside the range, or a goal starts after the new start | yes | entries hidden, not deleted; `goalOn` falls back | they come back if the dates are widened |
| streak | the goal type changes mid-week | yes | takes effect next Sunday | Profile shows the start date beforehand |
| `setAdminLogin` | run from the script editor | yes | the `getUi` guard | "Run this from the Sheet's Practice Tracker menu." |

No critical gaps, as long as the tests above are written.

## Parallel work

| Step | Modules | Depends on |
|---|---|---|
| A. `logic.js` and its tests | `logic.js`, `tests/logic*` | — |
| B. `Code.gs`, fake Sheet, server tests | `Code.gs`, `tests/fake*`, `tests/server*` | — |
| C. `index.html` student and admin screens, export | `index.html`, `vendor/` | A, and B's API |
| D. README and DESIGN updates | docs | C |

A and B run in parallel. C and D follow in that order.

## Implementation tasks

- [x] **T1 (P1)**: `logic.js`. Extract the date, goal and stats helpers, then write `parseDuration`, `recordStart`, `weekGoal`, segments, `periods`, `streak` and `reportRows` to the rules above. Verify with `node --test`.
- [x] **T2 (P1)**: `tests/fake-apps-script.js` (settable clock, Date and Number cells, lock order, fake `getUi`) and `server.test.js`. Verify with `node --test`.
- [x] **T3 (P1)**: `Code.gs`. Classes sheet, roles, header-based columns, `now()`, `classByCode`, the reworked `register` (`joined`, first Goals row, name hint), scoped `state`/`classes`/`classData`, class create and update, class-window checks, minutes limits, `setGoal` timing, `changePassword`, the lock rules, and the `onOpen` menu with `setAdminLogin`.
- [x] **T4 (P1)**: `index.html` student side. Join link pre-fill and the logged-in prompt, sign-up with the class preview and goal type, the hours + minutes Add row (D2) with the echo, the first-day card, the goal-met moment (D3), the at-risk line (D5), read-only after the class ends with the final card, Profile (pending goal change, type-switch warning, Voice part, Change password), and the refetch on date rollover.
- [x] **T5 (P1)**: `index.html` admin side. Classes list with the inactive toggle, New and Edit class, copy join link, class roster with Needs-a-nudge sort, phone rows and a laptop table (D2A, D8), empty states, student detail with tools, Profile with Change password.
- [x] **T6 (P2)**: xlsx export. Write `xlsx-writer.js` (see P7), lazy-load it, build the Summary and Daily log sheets from `reportRows`, handle load failure.
- [x] **T7 (P2)**: full conversion. Music and singing quotes, copy, `STUDIO_NAME` (D9), the Voice part picker (D4), removing Savers, rest days, Group and Share, and a new `TOKEN_KEY`. Reset `API_URL` to the placeholder until the new deployment exists.
- [x] **T8 (P2)**: README (fresh Sheet, confirm `TIME_ZONE`, new Apps Script deployment, the Sheet menu admin setup with the editor warning, sharing a class link) and a rewritten DESIGN.md (Warm studio tokens for light and dark, the type and numeral rule, components, states, copy voice).
- [ ] **T9 (P2)**: `/qa` against a test deployment, using `FAKE_TODAY`, then `/design-review` against the approved mockups at 320, 390 and 1280px.
- [x] **T11 (P1)**: Warm studio styling in `index.html`. Load Fraunces and Atkinson Hyperlegible, set the `:root` tokens for light and dark, add the `num()` helper used by every numeral, the three equal columns of the Add row, the below-360px card padding, and the goal-met motion with its reduced-motion fallback. Verify against `approved-A-light.png` and `approved-A-dark.png`.
- [x] **T10 (P1)**: security hardening (SEC). Session expiry and pruning, the `CacheService` login limit (with a fake `CacheService` in tests), per-row hash `rounds`. `HASH_ROUNDS` is 250: `timeHashing()` on the real deployment measured about 1 ms per round (200 rounds took 267 ms), so 250 keeps the hash near 300 ms.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Codex Review | `/codex review` | Independent 2nd opinion | 1 | ISSUES FOUND (Claude subagent) | 11 findings, all resolved with you |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | CLEAR (PLAN) | 21 issues, 0 critical gaps |
| Design Review | `/plan-design-review` | UI/UX gaps | 1 | CLEAR (FULL) | score: 4/10 → 9/10, 12 decisions |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | — |

- **VERDICT:** ENG and DESIGN CLEARED. Ready to implement. The design review changed the UI only, not the architecture, so the eng review still stands. `parseDuration` replaces `parseMinutes` and is covered in Tests.

NO UNRESOLVED DECISIONS
