# Practice Tracker: setup

A practice log for a singing studio. Students join a class with a link, log the minutes they practise, set a daily or weekly goal, and keep a streak. Admins (the teacher) create classes, see every student at a glance, and download an Excel report per class.

There are two parts:

- **Code.gs** runs in Google Apps Script and keeps all data in a Google Sheet you own.
- **index.html** (with `logic.js` and `xlsx-writer.js`) is the page students and admins use. It's hosted on GitHub Pages.

Use a **fresh Google Sheet** for this app. Don't reuse the old Word Tracker sheet or its web app URL.

## 1. Set up the Google Sheet and backend

1. Create a new Google Sheet. Name it something like "Practice tracker data."
2. Open **Extensions > Apps Script**.
3. Delete the starter code in `Code.gs` and paste in the contents of this repo's `Code.gs`.
4. Check the settings at the top of the file:
   - `STUDIO_NAME`: shown in the page header and the browser tab, for example `'Ms. Hall’s Voice Studio'`.
   - `TIME_ZONE`: every date follows it. It's `America/Chicago` (Central Time). **Change it to the teacher's time zone** if that's different, for example `America/New_York`.
5. Click **Save**.
6. Reload the Google Sheet. A **Practice Tracker** menu appears next to Help. (The first time, Google asks you to approve permissions.)
7. Choose **Practice Tracker > Set up sheets**. This creates the Classes, Users, Entries, Goals and Sessions tabs.
8. Back in Apps Script, click **Deploy > New deployment**:
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
9. Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

## 2. Set up the page on GitHub

1. Open `index.html`, find this line near the top of the script, and paste in your web app URL:
   ```js
   const API_URL = 'PASTE_YOUR_WEB_APP_URL_HERE';
   ```
2. Push `index.html`, `logic.js` and `xlsx-writer.js` to the repository's `main` branch. All three must sit side by side.
3. Go to **Settings > Pages**. Under "Build and deployment," choose **Deploy from a branch**, branch **main**, folder **/ (root)**, and save.
4. After a minute or two the page is live at `https://<your-username>.github.io/<repo-name>/`.

## 3. Create the admin logins

Admins are created **only from the Sheet menu**, never from the page.

1. In the Google Sheet, choose **Practice Tracker > Set admin login**.
2. Enter a name and a password (at least 6 characters). Run it again with the same name to change that admin's password; this also logs them out everywhere.
3. Do this for yourself first, then for the teacher. Give the teacher her password privately; she can change it on the page under **Profile > Change password**.

Run it from the Sheet's menu, not the script editor. The script editor can't show the prompts, so it stops with "Run this from the Sheet’s Practice Tracker menu."

**Anyone who can edit the Sheet can make themselves an admin and can read every student's data.** Share the Sheet only with admins. To remove an admin, delete their row in the **Users** tab.

## 4. Create a class and share the link

1. Log in on the page as an admin. With no classes yet, the **New class** form is already open.
2. Enter the class name, start date and end date, then **Create class**.
3. Click **Copy join link** and send it to the students (by email, a class group chat, or printed as a QR code). The link looks like `…/?join=K7P2QX`. Students can also type the 6-character code on the login page.

Students choose their name, a password, a daily or weekly goal, and (optionally) their voice part. They can sign up before the class starts. Sign-up closes when the class's end date has passed.

Each account belongs to one class. Next term, students join the new class with a new account; if their old name is taken they're offered "Emma 2", or they can add a last initial.

A class counts as **active** (upcoming or running) until its end date has passed. Finished classes move under **Show inactive** on the Classes page, and students see a read-only summary.

## How the app counts

- **Goals.** A change to the amount applies today. A switch between daily and weekly starts the next Sunday (or today, on a Sunday), so the current week finishes under the old goal; the switch starts a new streak. Before a student's first counted day, any change applies from that day.
- **Weeks** run Sunday to Saturday. A week cut short by the class start, the student's join date or the class end has its goal scaled down: `ceil(goal × days ÷ 7)`.
- **Streaks.** Meeting the goal grows the streak by 1. One missed day (or week) is forgiven if the next one is met. Two misses in a row start a new streak. Today, or this week, never breaks a streak while it's still going. A class can end while a streak is at risk; the count stands.
- **Late joiners.** Counting starts on the day a student joins (or the class start, if later). They can still add practice for earlier class days, which counts in their totals but never against their streak.
- **Limits.** A day holds at most 12 hours (720 minutes). Daily goals go up to 720 minutes, weekly goals up to 5,040.

## The report

On a class page, **Download report** saves `<class name> report <date>.xlsx` with two sheets:

- **Summary**: one row per student. Student, Voice part, Joined, Current goal, Total minutes, Days practised, Avg min per practice day, Days met, Weeks met, Goal met %, Current streak, Longest streak, Last practised.
- **Daily log**: one row per student per day practised.

The file is built in the browser by `xlsx-writer.js`; nothing extra is downloaded.

## Updating

The two parts update separately. Pushing to GitHub doesn't change `Code.gs` in Apps Script.

- **Page only** (`index.html`, `logic.js`, `xlsx-writer.js`): push to `main`. GitHub Pages updates in a minute or two. People may need to refresh.
- **Backend** (`Code.gs`): in Apps Script, replace the code with the new `Code.gs`, click **Save**, then **Deploy > Manage deployments > Edit (pencil icon) > Version: New version > Deploy**. The URL stays the same.
- **Both:** publish the backend first, then push the page.

## Trying it on your computer

`npm run dev` runs the page at http://localhost:8080 with `Code.gs` working on an in-memory copy of the Sheet, filled with demo classes and students. Nothing touches Google. Log in as `Ms Hall` / `teacher1` (admin) or `Maya R.` / `secret1` (student). `TODAY=2027-05-25 npm run dev` pretends it's another day. This needs [Node.js](https://nodejs.org) 22 or later and nothing else.

`npm test` runs the tests (the counting rules, the backend against a fake Sheet, and the Excel writer).

## Testing the live app on a different date

1. In `Code.gs`, set `FAKE_TODAY = '2027-03-18'`.
2. Publish a new version (see "Updating").
3. Test on the page.
4. When done, delete your test rows from the Sheet (keep the header rows), set `FAKE_TODAY = ''`, and publish a new version again.

## Security notes

- Passwords are stored as salted, repeated SHA-256 hashes, never as plain text. Tell students not to reuse a password from another site.
- After 5 wrong passwords for one name in 15 minutes, that name is locked for 15 minutes. An admin can reset a student's password from the student's page, which also clears the lock and logs them out everywhere.
- Logins last 90 days (`SESSION_DAYS`).
- **Tune the hash strength once after deploying:** in Apps Script, pick `timeHashing` in the function dropdown and click **Run**, then open the execution log. Set `HASH_ROUNDS` to the largest value that stays under about 300 ms, and publish a new version. Existing passwords keep the rounds they were made with; new and changed passwords use the new value.
- Students see only their own practice. Every class, student and report is visible only to admins.
- Free GitHub Pages repositories are public, so the web app URL is visible in the code. Every action except joining with a valid class code needs a login.
- The Google Sheet is the full record. You can open it anytime to check or back up the data. If you edit it by hand, keep dates in `2027-03-18` format.
