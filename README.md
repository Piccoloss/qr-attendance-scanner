# QR Attendance Prototype

A static attendance prototype for GitHub Pages, with **Teacher** and **Student** role tabs plus an in-site sign-up page. It reads public Google Sheets CSVs and submits sign-up and attendance answers through public Google Forms. It uses no OAuth, Apps Script, or application server.

## Data setup

Use one spreadsheet with:

### Accounts tab

Add these headers to the first row:

`email`, `password`, `account name`, `active`

Add only disposable test accounts. The app reads this tab from its published CSV URL. An optional `location` column is ignored. Publishing a CSV makes every cell in that tab visible to anyone; do not put real passwords or personal data there.

In Google Sheets, use **File → Share → Publish to web**, select the `accounts` tab and **Comma-separated values (.csv)**, then publish it. The app hard-codes the supplied accounts CSV URL (`gid=1897615540`).

The **Sign up** page collects Email, Password, Full Name, and Location, then posts those answers to the supplied **QR Attendance - Account Sign Up** Google Form in a hidden frame. Users stay on the site. The page confirms that a request was sent, but browser cross-origin rules prevent it from confirming that Google saved the response. Check the Form response sheet, then allow the published accounts CSV to refresh before signing in. The account form's field IDs are hard-coded in `app.js`; keep them in sync if the Google Form questions change.

### Attendance Google Form

The supplied **Attendance Logger** form has `Date`, `Location`, `Name`, and `Section` questions. Link its responses to the same spreadsheet. The app fills the `Section` answer with `account-email|QR-time`; the response sheet's automatic `Timestamp` records when the form was submitted. Do not remove or recreate those questions because the app uses their current Google Forms entry IDs.

Use the form's **responder URL** (ending in `/viewform`), not an editor URL.

### Attendance response CSV

The published attendance response tab (`gid=362139628`) should have the headers `Timestamp,Date,Location,Name,Section`. Form responses populate it after submissions; publishing can take a short time to reflect a new row.

## Hard-coded data sources

The URLs are hard-coded at the top of `app.js`:

- Accounts CSV: the supplied `pub?gid=1897615540&single=true&output=csv` URL.
- Attendance response CSV: the published response tab at `pub?gid=362139628&single=true&output=csv`.
- Attendance Form: the supplied public responder URL.
- Account sign-up Form: the supplied public responder URL.

No data-source values need to be entered in the web pages. The app checks both CSV headers on page load. Students sign in and generate a QR from the **Student** tab; teachers use the **Teacher** tab to scan it. The scanner compares account email and date with the published responses before submitting Date, Location, Name, and `email|QR-time` through the Attendance Logger Form.

When generating a QR, the browser's Geolocation API captures latitude/longitude coordinates (rounded to five decimal places). No reverse-geocoding service is used. Browsers require location permission; the app does not ask for a typed location. If permission is denied or location is unavailable, generation stops with an error. QR codes therefore contain precise device location data.

If a sheet or Form is replaced, update the corresponding constant in `app.js`. To publish the site, enable GitHub Pages for the repository and use its HTTPS URL; camera and geolocation require a secure context such as HTTPS.

## Limitations

This design intentionally avoids OAuth and a backend by making the account CSV and response sheet public and using a public Google Form for writes. Anyone can view the published accounts (including passwords) and can submit the form. QR data is not signed. Duplicate checks depend on the published CSV refresh and can race across scanners. This is for throwaway prototype data only, not production attendance.
