# Design system

The Word Tracker is one page (`index.html`). All tokens are CSS variables on `:root` at the top of the file. Change them there, not inline.

## Principles

- **Phone first.** Most people open the tracker from a WhatsApp link right after writing. The things they need (today's progress and the Add box) are visible without scrolling at 390px wide, and everything still fits at 320px.
- **Numbers are the content.** Totals use the serif at large sizes with tabular figures. Chrome stays quiet: flat cards, thin rules, one accent colour.
- **Say it in words, not just colour.** Every coloured state also has text ("Goal met", "to go today").
- **Calm feedback.** Wins get a message and a colour change, never confetti, sound or animation.
- **Honest records.** A goal change counts from today. Past days and finished months keep the goal that applied then.

## Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#f2f4f7` | `#12161d` | Page background; input fill |
| `--sheet` | `#ffffff` | `#1a2029` | Cards, tab bar |
| `--sheet-2` | `#e8ecf2` | `#232b36` | Empty progress-bar track |
| `--ink` | `#1b2433` | `#e6eaf0` | Body text; toast background |
| `--ink-soft` | `#5a6577` | `#9aa5b5` | Secondary text, labels, hints |
| `--rule` | `#d6dce5` | `#2e3846` | Borders and dividers |
| `--blue` | `#2b4c7e` | `#8fb0e0` | The accent: buttons, progress, "goal met" days and weeks, positive numbers |
| `--blue-light` | `#c9d6ea` | `#2a3a55` | "Wrote" days, focus ring, toast action text |
| `--blue-mid` | `#7c98c4` | `#4f6c99` | Quote rule |
| `--on-blue` | `#ffffff` | `#0f1726` | Text on `--blue` |
| `--gold` | `#b07d12` | `#e0b04a` | **Today** (calendar ring) and **today's or this week's goal met** (Today bar). Never for small text in light mode (about 3.6:1 on white) |
| `--danger` | `#a3322a` | `#e98a80` | Errors and destructive buttons |

Dark mode follows `prefers-color-scheme`; every token above has a dark value.

## Type

- **Literata** (`--serif`): headings, big numbers (totals, stats, leaderboard words), the quote. Weights 400/600/700.
- **Atkinson Hyperlegible** (`--sans`): everything else. Base 16px / 1.5.
- Numbers use `font-variant-numeric: tabular-nums` so they don't jitter as they change.
- Sizes: hero total 2.75rem; your name 1.5rem; card titles, the month name and stat values 1.125rem; body and the Today count 1rem; labels and hints 0.8125–0.875rem.

## Layout

- One centred column, `max-width: 560px`, 16px side padding.
- Cards: `--sheet`, 1px `--rule` border, 12px radius, 18px padding, 14px apart.
- A fixed bottom tab bar (My progress / Group / Profile, plus Admin for the admin). The admin's four-tab bar uses 0.8125rem labels so they fit on one line from 360px. The page reserves room for it, including `scroll-padding-bottom` so focused fields aren't hidden behind it.

## Components

| Component | Class | Notes |
|---|---|---|
| Card | `.card` | The default container. Don't nest cards. |
| Month switcher | `.month-nav` | Top of My progress, Group and someone's page. Previous / next arrows (44px square) around the month name; next stops at the current month, previous at the first month. On a past month a "Back to December" link sits under the name. Hidden while there's only one month. The chosen month carries across tabs. |
| Hero card | `.card.hero` | Name, project, month total, month bar, a line with the % and goal record, then (current month only) the Today section. |
| Today section | `.hero-today` | Divider, "Today" (or "This week" for a weekly goal) / "Goal met" with "640 of 1,667", a 6px bar (`.bar.gold` once met), and on your own page the Add form. |
| Add row | `.quick` | Input and button side by side at every width; both 48px tall; button min 96px wide. |
| Progress bar | `.bar` / `.bar.gold` | Decorative (`aria-hidden`); the text next to it carries the meaning. |
| Stats | `.stats.three` | Three equal boxes. Current month: Pace (or This week), Needed / day, Streak (sub-line "3 savers"). Past month: Wrote on, Best day, Best streak. Every label, value and sub-line fits on one line at 320px; below 360px the boxes use 8px side padding and 0.75rem labels. |
| Calendar | `.cal`, `.day` | States: `none`, `partial` (wrote), `met` (daily goals only), `rest` (a Sunday without words: `--paper` fill, "Rest"), `saved` (a missed day covered by a Streak Saver: 2px `--blue-mid` border, "Saved"), `future` (dashed), `today` (gold ring), `selected` (ink outline). The legend lists every state. Days up to today are buttons on your own page, in any month. |
| Weekly goal list | `.weeks` | Under the calendar when the month has weekly-goal days. One row per Sunday–Saturday week: dates, "Goal met" (`--blue`, bold) / "Missed" / "In progress", and "3,200 of 7,000 words". |
| Day editor | `.day-editor` | Opens under the calendar for the tapped day. Sets that day's total. Escape or Close returns focus to the day. |
| Buttons | `.btn` + `secondary`, `danger`, `plain`, `small`, `block` | Min 44px tall (36px for `small`, used only in dense lists). |
| Segmented control | `.seg` | `aria-pressed` on the active option. Used for the leaderboard sort and the Daily / Weekly goal type. |
| Toast | `.toast` (+ `.has-action`) | Bottom-centre above the tabs. 2.8s plain; 6s with an action (Undo), paused while hovered or focused. |
| Field error | `.field-error` | Under the field, linked with `aria-describedby`; the field gets `aria-invalid`. |

## Patterns

- **Forms:** every input has a visible `<label>` (or `.field-label` for a group of buttons); placeholders are never the only label. The word-count fields on My progress (Add box, day editor) and the goal field in Profile are `type="text" inputmode="numeric"` and accept commas and spaces ("1,200"). The registration goal and the Admin entry box are still `type="number"`; the Admin day is `type="date"`.
- **Adding vs setting:** the Add box adds this session's words to today. Only the calendar day editor sets a day's total.
- **Months:** every page opens on the current month. Past months swap the Today section and Pace for a final result ("Reached November’s goal." or "Finished at 81% of November’s goal.").
- **Goals:** daily or weekly, set in Profile. A change counts from today; setting it again the same day replaces that day's change. Profile lists the goal history.
  - A month's goal adds up each day's target. A weekly goal counts as a seventh of itself per day, so 7,000 a week makes a 31-day month 31,000.
  - Weeks run Sunday to Saturday and can cross months; a week's words include days in both. A week is judged against the goal in effect on its last day (or today, for the current week), and is listed in each month where at least one of its days had a weekly goal.
  - The goal record reads "met on 12 of 14 days" or "met in 1 of 2 weeks". Today, and the current week, count only once they're met.
- **Pace is today only** (this week, for a weekly goal). It never shows the month's ahead/behind number; Needed / day covers the month.

  | Situation | Label | Value | Sub-line |
  |---|---|---|---|
  | Before the start date | Pace | — | starts Nov 1 |
  | Below the goal | Pace / This week | 1,027 | to go today / to go |
  | Exactly at the goal | Pace / This week | Done (`--blue`) | goal met |
  | Past the goal | Pace / This week | +113 (`--blue`) | over goal |

- **Streaks** run across months and are worked out from the entries, walking each day from the start date, so editing an old day recalculates everything after it.
  - A day with words adds 1, Sundays included.
  - A Sunday without words is a rest day: it neither breaks nor extends the streak.
  - A missed Monday–Saturday uses a **Streak Saver** if there's a streak going (a Saver keeps the streak alive but doesn't add to it). With no Savers left, or no streak to save, the streak ends.
  - Everyone starts with 3 Streak Savers. Every 6 days written earns 1 more, up to 12 banked. On Dec 6, 2026 (the launch), anyone below 3 was topped up to 3; anyone above kept theirs. Profile explains the rules and shows your count and your longest streak ever; the Streak box and the leaderboard show everyone's count.
  - Not having logged today yet keeps the current streak alive.
  - A past month's Best streak counts only that month's days, under the same rules.
- **Saving:** the button reads "Adding…" or "Saving…" and every button is disabled while a request runs. On error the typed value stays and a toast explains.
- **Undo over confirmation** for quick, reversible actions (Add). Use `confirm()` only for deleting entries or users.
- **Goal met:** the message "Daily goal met! 1,780 of 1,667" (or "Weekly goal met!"), the Today bar turns gold, and the row reads "Goal met" for the rest of the day or week.
- **Copy:** short and plain, in sentence case. The exceptions are the app's name, **Word Tracker**, and **Streak Saver**: always title case. The Streak box shortens it to "savers" for space. Numbers use thousands separators. Use the curly apostrophe (’).
