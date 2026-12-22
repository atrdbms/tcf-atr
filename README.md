# TCF Scheme – Amrabad Tiger Reserve

A web app for the Tiger Conservation Foundation Scheme's finance records: **Action Plan of Operations (APO)**, **Expenditure**, **Receipts**, **Cheques Issued** and **Estimates**. **Activities** and **Revenue Items** are its master lists.

Live site: https://atrdbms.github.io/tcf-atr/

- Older expenditure entries are linked to APO works, with the APO amount, amount spent and balance.
- Receipts are recorded against Revenue Items.
- Expenditure is entered against a sanctioned estimate (one with an SO No) and one of its items of work. It cannot go above the amount left on that item or on the whole estimate; the site then shows "Excess expenditure, cannot enter the voucher" and does not save it. This applies to typed entries, Import CSV and scanned vouchers. Older entries stay linked to their APO work, and entries made before items were asked for count against the estimate total only.
- **Import CSV** (Expenditure) finds the estimate by **Name of the work** (the estimate name) and **SO No** within the row's year and division, then the **Item of work**. Rows are added up in file order, and excess rows are left out. A row with no estimate or item found can be given one on the check screen, or ticked to be imported without an estimate.
- **Import CSV** (Estimates) refuses the whole file when a row has no estimate name, SO No or item of work. Rows with the same estimate name and SO No become the items of one estimate. (Receipts) refuses the file when a row has no date, revenue item from the master list, or amount; depositor and receipt no may be empty. (Cheques Issued) the same for division, cheque no, date or amount, and (APO) for year, division, component, activity, name of the work or amount.
- An item of work that has vouchers cannot be removed from its estimate, and amounts cannot be cut below what is already spent.
- **Upload scanned vouchers** (Expenditure) reads one scan or a whole folder with Google Drive's OCR. Each voucher is matched to a sanctioned estimate by its SO No, supported by a name match of 50% or more. All vouchers are listed and only the ticked ones are saved. Voucher numbers run for each SO No (DFO07 gives DFO007-001, DFO007-002) and the date is the upload date unless changed. The scans are not kept; the file name is saved in Remarks, which is how a repeated scan is recognised. A voucher with the same SO No, estimate, date and amount as a saved one is shown as **Already entered** with the saved records, and is saved only if the user presses **Different voucher** (also when typed by hand). Needs the `ocrVoucher` action in `Code.gs`.
- An estimate has several items of work (one sheet row per item; rows of one estimate share `Estimate_Ref`). Uploading the scanned estimate copy fills the form: name, division, range, items (Qty, Rate → Unit cost, Per → Physical, Amount → Financial) and the DSO No, read with Google Drive's OCR by the Apps Script. The copy is kept in the Drive folder "TCF estimate copies". Always check the filled rows.
- Estimates can only use components approved in the APO for that division and year. The app warns when a component's estimates go above its APO amount. Emergency works approved by the PCCF are entered as "Out of APO (PCCF approved)" with the approval letter number, date and an uploaded copy (saved to the Drive folder "TCF PCCF approval letters").

## Logins and roles
- **Admin**: user name and password are set in `Code.gs` (`ADMIN_USER`, `ADMIN_PASSWORD`). Admin creates the other logins on the **Users & logins** page.
- **Technical (records verify)**: add, edit and delete records. Cannot create users.
- **Data entry**: add and edit records only.
- **Change password**: Data entry and Technical users can change their own password with the button beside Sign out, after typing the present one. Other devices signed in with that login then have to sign in again, also when the Admin resets a password. The Admin password is changed in `Code.gs`.
- **Division logins**: on Users & logins the Admin can tie a Data entry or Technical login to one division (Amrabad, Achampet or Nagarjunasagar). The Apps Script then sends only that division's rows and refuses any change to another division's record, so the summary, reports, exports and imports hold that division only. Cheques to "Self" and rows with no division are seen only by logins for all divisions. The Activities list is shared, so a division login can read it but not change it. Changing a login's division keeps its password and ends its sign-in.
- Each division login numbers its new records in its own series (100001 onwards, 200001 onwards, ...), because it cannot see which IDs the other divisions have used. Logins for all divisions use IDs below 100000. The list of divisions is in both `Code.gs` (`DIVISIONS`) and `index.html` (`CFG.divisions`).
- **Deleting a record takes two steps**: first a screen with the record's details, then the password of the signed-in user. The Apps Script checks the password (its `login` action), so a record cannot be deleted while the script can't be reached.
- Sign-in is checked by the Apps Script, which also refuses deletes from Data entry logins. Users are kept in the script's properties, not in a sheet. A sign-in lasts 7 days.
- There is no separate site password. The page holds no records: data loads from the sheets only after a valid sign-in, and signing out removes the copy from the browser.
- The Summary page shows totals, component utilisation, a division summary and monthly charts.

## Data and automatic sync
- With `Code.gs` deployed as a Google Apps Script web app, sync is automatic. Every save or delete is written to the matching sheet row. The site loads the latest sheet data when it opens and every 5 minutes after that. Changes made while offline are queued and sent later.
- Expenditure rows get **APO ID**, **Estimate ID**, **Estimate Item ID** and **Item of work** columns and receipts get a **Revenue Item ID** column (added to the sheet on the first save), so the links survive the trip through the sheets.
- **Import CSV** never adds an entry that is already saved. Rows are matched by ID first, then by their details (receipts: date, revenue item, amount and receipt no). There are two choices. **Add new entries** lists new and skipped rows before anything is saved, and a skipped row can be ticked if it is really a separate entry; saved entries are not changed. **Change saved entries that I edited in the exported CSV** finds the entries by ID, shows only those with other details (old and new values), runs the checks of the entry forms, and saves the ticked ones after the signed-in user's password. Rows with an unknown ID are left out. If the latest sheet data cannot be loaded, the import stops and offers "Try again". Importing never deletes a record.

- **Component and activity names** are compared with the Activities master list. **Check spelling** (Expenditure) lists the saved entries with a name that is not in the list, with the likely right name, and an entry changes only when Correct is pressed. The import check screen does the same for the rows of a CSV file before they are saved.

### One-time setup
1. At script.google.com, signed in as the owner of the sheets, create a New project and paste `Code.gs`. Then set `TOKEN` and `ADMIN_PASSWORD`. (To update an existing script: paste the new `Code.gs`, then Deploy → Manage deployments → Edit → Version: New version → Deploy, so the `/exec` URL stays the same.)
2. Choose Deploy → New deployment → Web app. Set Execute as to **Me** and Who has access to **Anyone**, then copy the `/exec` URL.
3. Put the URL and token in `sheetsUrl` and `sheetsToken` near the top of `index.html`. This switches sync on for everyone. (The site no longer has a settings panel for this, so it is the only way.)

The whole app is the single file `index.html`, with no build step.
