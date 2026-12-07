# Design system: Warm studio

The Practice Tracker is one page (`index.html`) for a singing teacher's students, many of them kids, and for the teacher. All tokens are CSS variables on `:root` at the top of the file. Change them there, not inline.

The approved reference mockups (light, dark at risk, 320px) are listed in `docs/designs/practice-tracker-plan.md`.

## Principles

- **Phone first.** Students open the tracker right after singing. Today's progress and the Add row are visible without scrolling at 390px, and everything fits at 320px.
- **Numbers are the content.** Minutes and streaks are set large in Fraunces. Chrome stays quiet: flat cards, thin rules, one accent colour (plum).
- **Encourage, never scold.** Copy is warm and short. It never says "failed" or "missed" to a student.
- **Say it in words, not just colour.** Every coloured state also has text ("Goal met", "Practice today to keep…").
- **One moment of delight.** Only the goal-met moment moves. Everything else is still.
- **Honest records.** A change of amount counts from today; a switch between daily and weekly starts on Sunday. Past days keep the goal that applied then.

## Colour

Every text pair was checked against WCAG AA; ratios are on `--sheet`.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#faf5ef` cream | `#1a1420` aubergine | Page background; input fill |
| `--sheet` | `#ffffff` | `#231b2a` | Cards, tab bar |
| `--ink` | `#2b2130` (14.2:1) | `#f3ecf2` (15.5:1) | Text; toast background |
| `--soft` | `#6e6372` (5.3:1) | `#b3a6b6` (7.2:1) | Labels, hints, secondary text |
| `--rule` | `#eadfd6` | `#3a2f42` | Borders and dividers |
| `--track` | `#f1e7ee` | `#33283b` | Empty progress bar; running chip |
| `--plum` | `#7a2e64` (8.7:1) | `#e3a6cf` (8.4:1) | The one accent: buttons, goal met, active tab, focus ring |
| `--plum-light` | `#eed6e6` | `#4a2a42` | Days practiced under the goal; hints; upcoming chip |
| `--plum-mid` | `#c98bb5` | `#8a4a76` | Quote rule; join-link border |
| `--on-plum` | `#ffffff` | `#1f1020` | Text on `--plum` |
| `--coral` | `#d4673e` (UI only) | `#f09a72` | The Today ring; the goal-met bar flash. Never for text in light mode |
| `--coral-text` | `#b4532c` (5.0:1) | `#f09a72` (7.6:1) | The at-risk line; "days since practice" for admins; goal-switch note |
| `--danger` | `#b3261e` (6.5:1) | `#f2a097` (8.1:1) | Errors, destructive buttons |

Dark mode follows `prefers-color-scheme`. There's one palette; the teacher can't pick themes.

## Type

- **Fraunces** (serif, Google Fonts): headings, the studio name, the quote, and **every numeral**.
- **Atkinson Hyperlegible** (Google Fonts): all other text. It was chosen for young and struggling readers.
- **The numeral rule.** Atkinson draws slashed zeros, so no digit is ever shown in it. In the script, `num(n)` wraps a number in `<span class="num">`, and `t(text)` escapes text and wraps every run of digits in it. All dynamic text goes through one of the two. `.num` uses `font-variant-numeric: tabular-nums lining-nums`. Number inputs use the class `n` for the same look.
- **Sizes:** base 16px / 1.5. Today's count 1.7rem, the student's name 1.5rem, stat values 1.3rem, labels 0.85rem.

## Shape and spacing

- Cards: 14px radius, 1px `--rule` border, 18px padding (14px below 360px).
- Inputs and buttons: 10px radius, 48px tall; 52px in the Add row.
- Calendar days: 9px radius. Touch targets are at least 44px.
- The student column is at most 560px wide. The admin class page widens to 960px from 720px up.
- Logo: a single ♪ note in `--plum`, then `STUDIO_NAME`, which truncates with an ellipsis on one line. The status badge ("Week 3 of 12") hides below 360px.

## Components

- **Quote.** A public-domain line about music or singing, one per day, at the top of My practice and the login page.
- **Hero card.** The student's first name (the teacher sees the full name) and "voice part · class", then Today (or This week) with "20 of 30 min", the bar, and one line under it: what's left to go, the goal-met message, or the coral at-risk line. Then the Add row.
- **Add row.** A `fieldset` with the legend "Add practice": hours, minutes, Add, in three equal columns (`repeat(3, minmax(0, 1fr))`, 10px gap). The labels are visible, not placeholders. Minutes over 59 are fine, and the echo line under the row shows "= 1 h 30 min". The day editor uses the same row.
- **Stat tiles.** Exactly two: Streak (sub-line "best N") and This month (sub-line "of N min").
- **Calendar.** Month switcher limited to the class's months. Day states: met (plum), practiced (plum-light), none (white), future (dashed), outside the class (faded, not tappable), today (coral ring), selected (plum outline). Each day has a full `aria-label` ("Thu, Mar 18: 20 min, today"). For weekly goals, a list of weeks sits under the calendar with "(short week)" on scaled weeks.
- **Toast.** A `role="status"` live region at the bottom, with an optional action (Undo after Add).
- **Admin chips.** "Starts in 5 days", "Week 3 of 12", "Finished".
- **Roster.** Defaults to "Needs a nudge": never practiced first, then the most days since practice, then by last name. The roster shows full names. Under 720px each student is a two-line row; from 720px it's a table with sortable headers.

## Motion

Only the goal-met moment moves, once per day (or once per week for a weekly goal):

- The bar's fill flashes from `--coral` to `--plum` over 400 ms.
- Four small ♪ rise about 24px from the bar's end and fade out (600 ms).
- The line under the bar reads "Goal met! 32 of 30 min. Bravo, Maya."

There's no sound. Under `prefers-reduced-motion` the notes don't appear and the toast doesn't slide.

## Copy

| Moment | Text |
|---|---|
| To go | "10 more minutes to meet today’s goal." / "…this week’s goal." |
| Goal met | "Goal met! 32 of 30 min. Bravo, Maya." |
| At risk | "Practice today to keep your 14-day streak going." / "Practice this week to keep your 3-week streak going." |
| After a reset | "New streak starts today. 10 more minutes to meet today’s goal." |
| First day | "Sing a little today and add your minutes here." |
| Class ended | "Spring Voice is finished. You practiced 1,240 minutes, and your longest streak was 21 days. Bravo!" |
| Already joined | "You’ve already joined Spring Voice with this email. Log in with your email and password." |
| Shared email, same password | "Someone already uses that password with this email. Pick a different password." |
| Join link while logged in | "You’re logged in as Emma (Spring Voice, ended). Log out and join Fall Voice?" |

## Accessibility

- Focus ring: 3px `--plum` with a 2px offset.
- At-risk and goal-met states are always text, never colour alone.
- Number fields use `inputmode="numeric"` and `enterkeyhint="done"`; Enter submits.
- Checked at 320, 390 and 1280px, in light and dark.
