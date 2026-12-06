# Word Tracker: setup

Two parts:

- **Code.gs** runs in Google Apps Script and stores all data in a Google Sheet you own.
- **index.html** is the page your friends use. It's hosted on GitHub Pages.

## 1. Set up the Google Sheet and backend

1. Create a new Google Sheet. Name it something like "Word tracker data."
2. Open **Extensions > Apps Script**.
3. Delete the starter code in `Code.gs` and paste in the contents of this repo's `Code.gs`.
4. Check the settings at the top of the file. The time zone is set to `America/Chicago` (Central Time). Change it if your group is in a different time zone.
5. Click **Save**.
6. In the function dropdown at the top, select `setup` and click **Run**. Approve the permission prompts. This creates the Users, Entries, Sessions, and Goals tabs in your sheet.
7. Click **Deploy > New deployment**.
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
8. Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

## 2. Set up the page on GitHub

1. Create a new GitHub repository (for example, `word-tracker`).
2. Open `index.html`, find this line near the top of the script, and paste in your web app URL:
   ```js
   const API_URL = 'PASTE_YOUR_APPS_SCRIPT_URL_HERE';
   ```
3. Upload `index.html` to the repository.
4. Go to **Settings > Pages**. Under "Build and deployment," choose **Deploy from a branch**, branch **main**, folder **/ (root)**, and save.
5. After a minute or two, the page is live at `https://<your-username>.github.io/<repo-name>/`.

## 3. Make yourself admin

1. Open the page and create your account.
2. In the Google Sheet, open the **Users** tab and type `TRUE` in the **isAdmin** column on your row.
3. Refresh the page. An **Admin** tab appears.

Register before you share the link, so no one else can take your username.

## 4. Share it

Pin the page link in the WhatsApp group. People can register through **November 1** (`REGISTRATION_DEADLINE` in `Code.gs`). After that, registration closes.

The tracker keeps running month after month from `START_DATE` (November 1, 2026). Every page opens on the current month, and the arrows at the top step back through earlier months.

To let someone new join later, set `REGISTRATION_DEADLINE` to a date that hasn't passed yet and publish a new version (see "Updating" below). Set it back afterward to close registration again.

## Updating

The two parts update separately. Pushing to GitHub doesn't change `Code.gs` in Apps Script.

- **Page only** (`index.html`): push to `main`. GitHub Pages updates in a minute or two. People may need to refresh.
- **Backend** (`Code.gs`): in Apps Script, replace the code with the new `Code.gs`, click **Save**, then **Deploy > Manage deployments > Edit (pencil icon) > Version: New version > Deploy**. The URL stays the same.
- **Both:** publish the backend first, then push the page. The new page expects the new backend. New sheet tabs (like Goals) are created automatically, so there's no need to run `setup()` again.

## Testing with a different date

Entries can be logged for any day from `START_DATE` up to today. To see how the page looks on another day:

1. In `Code.gs`, set `FAKE_TODAY = '2026-12-05'` (any date on or after `START_DATE`).
2. Publish the change: **Deploy > Manage deployments > Edit (pencil icon) > Version: New version > Deploy**. The URL stays the same.
3. Test on the page.
4. When done, delete the test rows from the **Users**, **Entries**, **Sessions**, and **Goals** tabs (keep the header row), set `FAKE_TODAY = ''`, and publish a new version again.

Any edit to `Code.gs` only takes effect after you publish a new version this way.

## Notes

- Passwords are stored as salted hashes, not plain text. This is still a hobby project, so tell everyone not to reuse a password from another site.
- There's no email, so forgotten passwords are reset from the Admin tab.
- The Google Sheet is the full record. You can open it anytime to check or back up the data. If you edit it directly, keep dates in `2026-11-05` format.
- Free GitHub Pages repositories are public, so the backend URL is visible in the code. Every action except registering requires a login, and registration closes after November 1.
- Everyone sets a daily or weekly goal on the **Profile** tab. A change counts from the day it's made, so earlier days and months keep the goal that applied then. The **Goals** tab in the sheet holds each change; the goal someone registered with stays in **Users**.
- Streaks forgive Sundays (rest days) and use Streak Savers to cover other missed days. Everyone starts with 3, earns 1 for every 6 days written, and can hold up to 12. Savers launched on Dec 6, 2026, after November's misses had already used up everyone's starting 3, so that day anyone below 3 was topped back up to 3 (`SAVER_TOP_UP`). The numbers are `SAVER_START`, `SAVER_EVERY`, `SAVER_CAP` and `SAVER_TOP_UP` near the top of the script in `index.html`. Streaks are worked out from the entries, so changing these only needs a push, not an Apps Script update.
- A month's goal is the sum of each day's goal. A weekly goal counts as a seventh of itself per day, so 7,000 a week makes a 31-day month 31,000. Weeks run Sunday to Saturday.
