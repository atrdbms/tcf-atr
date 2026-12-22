# TCF Scheme – Amrabad Tiger Reserve

A web app for the Tiger Conservation Foundation Scheme's finance records: **Action Plan of Operations (APO)**, **Expenditure**, **Receipts**, **Cheques Issued** and **Estimates**. **Activities** and **Revenue Items** are its master lists.

Live site: https://atrdbms.github.io/tcf-atr/

- Older expenditure entries are linked to APO works, with the APO amount, amount spent and balance.
- Receipts are recorded against Revenue Items.
- Expenditure is entered against a sanctioned estimate (one with an SO No) and cannot go above the estimate amount. Older entries stay linked to their APO work.
- **Upload scanned vouchers** (Expenditure) reads one scan or a whole folder with Google Drive's OCR. Each voucher is matched to a sanctioned estimate by its SO No, supported by a name match of 50% or more. All vouchers are listed and only the ticked ones are saved. Voucher numbers run for each SO No (DFO07 gives DFO007-001, DFO007-002) and the date is the upload date unless changed. The scans are not kept; the file name is saved in Remarks, which is how a repeated scan is recognised. Needs the `ocrVoucher` action in `Code.gs`.
- An estimate has several items of work (one sheet row per item; rows of one estimate share `Estimate_Ref`). Uploading the scanned estimate copy fills the form: name, division, range, items (Qty, Rate → Unit cost, Per → Physical, Amount → Financial) and the DSO No, read with Google Drive's OCR by the Apps Script. The copy is kept in the Drive folder "TCF estimate copies". Always check the filled rows.
- Estimates can only use components approved in the APO for that division and year. The app warns when a component's estimates go above its APO amount. Emergency works approved by the PCCF are entered as "Out of APO (PCCF approved)" with the approval letter number, date and an uploaded copy (saved to the Drive folder "TCF PCCF approval letters").

## Logins and roles
- **Admin**: user name and password are set in `Code.gs` (`ADMIN_USER`, `ADMIN_PASSWORD`). Admin creates the other logins on the **Users & logins** page.
- **Technical (records verify)**: add, edit and delete records. Cannot create users.
- **Data entry**: add and edit records only.
- **Deleting a record takes two steps**: first a screen with the record's details, then the password of the signed-in user. The Apps Script checks the password (its `login` action), so a record cannot be deleted while the script can't be reached.
- Sign-in is checked by the Apps Script, which also refuses deletes from Data entry logins. Users are kept in the script's properties, not in a sheet. A sign-in lasts 7 days.
- There is no separate site password. The page holds no records: data loads from the sheets only after a valid sign-in, and signing out removes the copy from the browser.
- The Summary page shows totals, component utilisation, a division summary and monthly charts.

## Data and automatic sync
- With `Code.gs` deployed as a Google Apps Script web app, sync is automatic. Every save or delete is written to the matching sheet row. The site loads the latest sheet data when it opens and every 5 minutes after that. Changes made while offline are queued and sent later.
- Expenditure rows get an **APO ID** column and receipts get a **Revenue Item ID** column, so the links survive the trip through the sheets.
- **Import CSV** never adds an entry that is already saved. Rows are matched by ID first, then by their details (receipts: date, revenue item, amount and receipt no). A check screen lists new, changed and skipped rows before anything is saved, and a skipped row can be ticked if it is really a separate entry. If the latest sheet data cannot be loaded, the import stops and offers "Try again". **Replace all** in the same window deletes every saved record that is not in the file, so it first lists the records that would be lost and then asks for the password, like deleting a record.

- **Component names** are compared with the Activities master list. **Check component names** (Expenditure) lists the saved entries with a name that is not in the list, with the likely right name, and an entry changes only when Correct is pressed. The import check screen does the same for the rows of a CSV file before they are saved.

### One-time setup
1. At script.google.com, signed in as the owner of the sheets, create a New project and paste `Code.gs`. Then set `TOKEN` and `ADMIN_PASSWORD`. (To update an existing script: paste the new `Code.gs`, then Deploy → Manage deployments → Edit → Version: New version → Deploy, so the `/exec` URL stays the same.)
2. Choose Deploy → New deployment → Web app. Set Execute as to **Me** and Who has access to **Anyone**, then copy the `/exec` URL.
3. Put the URL and token in `sheetsUrl` and `sheetsToken` near the top of `index.html`. This switches sync on for everyone. (The site no longer has a settings panel for this, so it is the only way.)

The whole app is the single file `index.html`, with no build step.
