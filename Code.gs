/**
 * TCF Scheme – Amrabad Tiger Reserve
 * Google Sheets sync, logins and roles for the TCF finance website.
 *
 * Update an existing deployment (keeps the same /exec URL):
 *   Deploy > Manage deployments > (pencil) Edit > Version: New version > Deploy.
 * Execute as: Me. Who has access: Anyone. Approve the Google Drive permission when asked
 * (needed to save uploaded PCCF approval letters).
 */
const TOKEN = 'atr-tcf-2026';   // must match the token in the website

/* Admin login. Change ADMIN_PASSWORD to your own password before deploying.
   The Admin creates the Data entry and Technical logins on the website (Users & logins). */
const ADMIN_USER = 'admin';
const ADMIN_PASSWORD = 'CHANGE-THIS-PASSWORD';
const SESSION_DAYS = 7;                                // a sign-in lasts this many days
const LETTER_FOLDER = 'TCF PCCF approval letters';     // Drive folder for uploaded letters
const ESTIMATE_FOLDER = 'TCF estimate copies';          // Drive folder for uploaded estimate copies
const VOUCHER_FOLDER = 'TCF voucher scans';             // Drive folder for voucher scans: a folder for each division, in it one for each month. Not shared by link

/* What each role may do. Data entry: add, and edit until a record is verified. Technical: add, edit, delete and verify. Admin: all, plus users. */
const ROLES = { admin: { del: true, verify: true, users: true }, technical: { del: true, verify: true }, dataentry: {} };

/* A login can be limited to deleting in these sheets only, whatever its role (Users & logins > Can delete).
   It then cannot delete a verified record either, until the verification is undone. DELETE_SOME_USERS have this until the Admin changes it there. */
const DELETE_SOME = ['expenditure', 'estimates'];
const DELETE_SOME_USERS = ['fdoachampet', 'fdoamrabad', 'fdosagar'];

/* Sheets whose records are verified. The Verified column (added on the first verification) says when and by whom; empty = pending. */
const VERIFY = ['apo', 'expenditure', 'receipts', 'cheques', 'estimates'];

/* A login can be tied to one of these divisions (Users & logins). It then gets, and can change, only that division's rows. */
const DIVISIONS = ['Amrabad', 'Achampet', 'Nagarjunasagar'];
const DIV_ALIAS = { nsagar: 'nagarjunasagar', nagarjunsagar: 'nagarjunasagar' };
const SHARED = ['activities'];   // master lists without a division: every login reads them, a division login cannot change them

const SHEETS = {
  apo:          { id: '15QT66wIIJFqDNzHnRN4LzcXQdGV33sUphaGLBxuym3c', tab: 'APO' },
  expenditure:  { id: '1UNxY_Z8896wg-vpiekG54xjDqgpAyZ-jQcdMUoPh4ck', tab: 'Expenditure' },
  receipts:     { id: '1iF8TdiHyS5DlUNoB0gZZhc5IPqwcLOx-Lkfcc-8RSm0', tab: 'Sheet1' },
  cheques:      { id: '1vMnB8Emik7lpqz9ky9SarVDyvTNVo94d9K3V8TwXQcU', tab: 'cheques' },
  estimates:    { id: '14eKCEe6QtaWvCCDtGhvaen9dQ1TepiBN-YML4pqYR4M', tab: 'Sheet1' },
  activities:   { id: '1nlClTyRfrTsOisQzIvBD_U3G63JUYIjNaCmcuMcyvVo', tab: 'activities' },
  revenueItems: { id: '1Cc3MeWrpNVErpwOzzfPEiBQ74k5f3ZN1Oj8aJhL-Nng', tab: 'revenueactivities' },
};

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
/** Header or division name in one spelling, so "N.Sagar" and "Nagarjunasagar" are the same division */
function normHead_(s) { return String(s).trim().toLowerCase().replace(/[_\s]+/g, ' '); }
function normDiv_(s) { const k = String(s === undefined || s === null ? '' : s).toLowerCase().replace(/[^a-z]/g, ''); return DIV_ALIAS[k] || k; }
function sameDiv_(a, b) { return normDiv_(a) !== '' && normDiv_(a) === normDiv_(b); }
function denied_(msg) { return out_({ ok: false, auth: true, error: msg }); }

/* ---------- users (kept in Script Properties, not in any sheet) ---------- */
const PROPS = PropertiesService.getScriptProperties();
function users_() { try { return JSON.parse(PROPS.getProperty('users') || '{}'); } catch (e) { return {}; } }
function saveUsers_(u) { PROPS.setProperty('users', JSON.stringify(u)); }
function secret_() {
  let s = PROPS.getProperty('secret');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); PROPS.setProperty('secret', s); }
  return s;
}
function hash_(salt, pass) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + pass, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function b64_(s) { return Utilities.base64EncodeWebSafe(s, Utilities.Charset.UTF_8); }
function sign_(payload) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, secret_())); }

function makeSession_(user, role, division, passAt) {
  const exp = Date.now() + SESSION_DAYS * 86400000;
  const payload = user + '|' + role + '|' + exp + '|' + (division || '') + '|' + (passAt || '');
  return { session: b64_(payload) + '.' + sign_(payload), exp: exp };
}
/** 'some' = deletes only in DELETE_SOME, '' = as the role allows */
function delRule_(user, u) { return u.del !== undefined ? u.del : DELETE_SOME_USERS.indexOf(user) >= 0 ? 'some' : ''; }
/** The sheets (keys of SHEETS) in which a login may delete */
function delSheets_(user, u) { return delRule_(user, u) === 'some' ? DELETE_SOME : ROLES[u.role].del ? Object.keys(SHEETS) : []; }

/** Returns { user, role, division, del } for a valid session, or null. A removed user, or a changed role, division or password, ends old sessions. */
function checkSession_(token) {
  if (!token || String(token).indexOf('.') < 0) return null;
  const parts = String(token).split('.');
  let payload;
  try { payload = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString(); } catch (e) { return null; }
  if (sign_(payload) !== parts[1]) return null;
  const p = payload.split('|');
  if (+p[2] < Date.now()) return null;
  if (p[0] === ADMIN_USER) return p[1] === 'admin' ? { user: p[0], role: 'admin', division: '', del: Object.keys(SHEETS) } : null;
  const u = users_()[p[0]];
  if (!u || u.role !== p[1] || (u.division || '') !== (p[3] || '') || String(u.passAt || '') !== (p[4] || '')) return null;
  return { user: p[0], role: p[1], division: u.division || '', del: delSheets_(p[0], u), delSome: delRule_(p[0], u) === 'some' };
}

function login_(body) {
  const user = String(body.user || '').trim().toLowerCase(), pass = String(body.pass || '');
  if (user === ADMIN_USER && ADMIN_PASSWORD !== 'CHANGE-THIS-PASSWORD' && pass === ADMIN_PASSWORD) {
    const s = makeSession_(user, 'admin');
    return out_({ ok: true, user: user, name: 'Admin', role: 'admin', session: s.session, exp: s.exp });
  }
  const u = users_()[user];
  if (u && hash_(u.salt, pass) === u.hash) {
    const s = makeSession_(user, u.role, u.division, u.passAt);
    return out_({ ok: true, user: user, name: u.name || user, role: u.role, division: u.division || '', series: u.series || 0, del: delSheets_(user, u), mustChange: !!u.given || !u.passAt, session: s.session, exp: s.exp });
  }
  Utilities.sleep(1500);   // slow down password guessing
  if (user === ADMIN_USER && ADMIN_PASSWORD === 'CHANGE-THIS-PASSWORD') return out_({ ok: false, error: 'Set ADMIN_PASSWORD in the Apps Script and deploy a new version first.' });
  return out_({ ok: false, error: 'Wrong user name or password.' });
}

/** A signed-in user changes their own password. The Admin's password is ADMIN_PASSWORD above and is changed there. */
function changePassword_(who, body) {
  if (who.user === ADMIN_USER) return out_({ ok: false, error: 'The Admin password is changed in the Apps Script (ADMIN_PASSWORD).' });
  const pass = String(body.pass || '');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const all = users_(), u = all[who.user];
    if (!u || hash_(u.salt, String(body.old || '')) !== u.hash) { Utilities.sleep(1500); return out_({ ok: false, error: 'The present password is wrong.' }); }
    if (pass.length < 6) return out_({ ok: false, error: 'Password must be at least 6 characters.' });
    if (pass === String(body.old)) return out_({ ok: false, error: 'The new password is the same as the present one.' });
    setPassword_(u, pass); delete u.given; saveUsers_(all);
    const s = makeSession_(who.user, u.role, u.division, u.passAt);   // this browser stays signed in, others have to sign in again
    return out_({ ok: true, session: s.session, exp: s.exp });
  } finally { lock.releaseLock(); }
}
function setPassword_(u, pass) { u.salt = Utilities.getUuid(); u.hash = hash_(u.salt, pass); u.passAt = Date.now(); }

/* ---------- Pull: every sheet as rows of displayed values (first row = headers) ---------- */
function doGet(e) {
  if ((e.parameter.token || '') !== TOKEN) return out_({ ok: false, error: 'Wrong token' });
  const who = checkSession_(e.parameter.session);
  if (!who) return denied_('Please sign in again.');
  const data = {};
  Object.keys(SHEETS).forEach(function (k) {
    const sh = SpreadsheetApp.openById(SHEETS[k].id).getSheetByName(SHEETS[k].tab);
    data[k] = sh.getDataRange().getDisplayValues()
      .filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
    if (who.division && SHARED.indexOf(k) < 0) data[k] = ownRows_(data[k], who.division);
  });
  return out_({ ok: true, data: data, verify: true, del: who.del });
}

/** The header row and the rows of one division. A sheet without a Division column gives no rows. */
function ownRows_(rows, division) {
  if (!rows.length) return rows;
  const c = rows[0].map(normHead_).indexOf('division');
  return rows.filter(function (r, i) { return i === 0 || (c >= 0 && sameDiv_(r[c], division)); });
}

/** Row-by-row changes sent automatically by the website on every save / delete.
 *  Returns the positions of the changes left out because the record is verified and the login may not verify. */
function applyOps_(ops, who) {
  const norm = normHead_, refused = [];
  ops.forEach(function (o, n) {
    const cfg = SHEETS[o.t];
    if (!cfg) return;
    if (o.del && who.del.indexOf(o.t) < 0) throw new Error('Your login cannot delete records in ' + cfg.tab + '.');
    if (who.division && SHARED.indexOf(o.t) >= 0) throw new Error('Your login is for ' + who.division + ' division only and cannot change the ' + cfg.tab + ' list.');
    const sh = SpreadsheetApp.openById(cfg.id).getSheetByName(cfg.tab);
    const head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0].map(String);
    const idCol = head.map(norm).findIndex(function (h) { return h === 'id' || h === 'id no'; });
    if (idCol < 0) throw new Error('No ID column in ' + cfg.tab);
    const last = sh.getLastRow();
    const ids = last > 1 ? sh.getRange(2, idCol + 1, last - 1, 1).getDisplayValues().map(function (r) { return String(r[0]).trim(); }) : [];
    const at = ids.indexOf(String(o.id).trim());
    if (who.division) {                        // both the saved row and the new details must be of the login's division
      const dc = head.map(norm).indexOf('division'), nc = (o.headers || []).map(norm).indexOf('division');
      if (dc < 0 || (at >= 0 && !sameDiv_(sh.getRange(at + 2, dc + 1).getDisplayValues()[0][0], who.division)) ||
          (!o.del && (nc >= 0 || at < 0) && !sameDiv_(nc >= 0 ? o.row[nc] : '', who.division)))
        throw new Error('Your login is for ' + who.division + ' division only. Record ' + o.id + ' in ' + cfg.tab + ' was not changed.');
    }
    if (o.del && at < 0) return;               // already deleted
    const vc = VERIFY.indexOf(o.t) >= 0 ? head.map(norm).indexOf('verified') : -1;
    let stamp = '';                            // of this record, or of the estimate that a new item of work belongs to
    if (vc >= 0 && at >= 0) stamp = String(sh.getRange(at + 2, vc + 1).getDisplayValues()[0][0]).trim();
    else if (vc >= 0 && o.t === 'estimates' && last > 1) {
      const rc = head.map(norm).indexOf('estimate ref'), ref = String(o.row[o.headers.map(norm).indexOf('estimate ref')] || '').trim();
      if (rc >= 0 && ref) sh.getRange(2, 1, last - 1, head.length).getDisplayValues().forEach(function (r) {
        if (String(r[rc]).trim() === ref || String(r[idCol]).trim() === ref) stamp = stamp || String(r[vc]).trim();
      });
    }
    if (stamp && (!ROLES[who.role].verify || (o.del && who.delSome))) { refused.push(n); return; }
    if (o.del) { sh.deleteRow(at + 2); return; }
    const vi = o.headers.map(norm).indexOf('verified');   // only verify_ writes this column
    if (vi >= 0) { o.headers = o.headers.filter(function (h, i) { return i !== vi; }); o.row = o.row.filter(function (v, i) { return i !== vi; }); }
    o.headers.forEach(function (h) {           // add any new column (e.g. APO ID) to the header row
      if (head.map(norm).indexOf(norm(h)) < 0) { head.push(h); sh.getRange(1, head.length).setValue(h); }
    });
    const keys = head.map(norm);
    const row = at >= 0 ? sh.getRange(at + 2, 1, 1, head.length).getValues()[0] : head.map(function () { return ''; });
    o.headers.forEach(function (h, i) { row[keys.indexOf(norm(h))] = o.row[i]; });
    if (at < 0 && stamp) row[vc] = stamp;
    if (at >= 0) sh.getRange(at + 2, 1, 1, head.length).setValues([row]);
    else sh.appendRow(row);
  });
  return refused;
}

/** Marks records as verified, or as pending again (body.off).
 *  The first call has no sig: it returns the saved rows and their sig, and changes nothing. The second call sends that sig back,
 *  and the rows are marked only if they are still the same. All items of work of an estimate are marked together. */
function verify_(body, who) {
  const cfg = VERIFY.indexOf(body.t) >= 0 && SHEETS[body.t];
  if (!cfg) return { ok: false, error: 'These records are not verified.' };
  if (!ROLES[who.role].verify) return { ok: false, error: 'Only a Technical login or the Admin can verify records.' };
  const sh = SpreadsheetApp.openById(cfg.id).getSheetByName(cfg.tab);
  const all = sh.getDataRange().getDisplayValues(), keys = all[0].map(normHead_), text = function (v) { return String(v).trim(); };
  const idCol = keys.findIndex(function (h) { return h === 'id' || h === 'id no'; });
  if (idCol < 0) throw new Error('No ID column in ' + cfg.tab);
  const rc = body.t === 'estimates' ? keys.indexOf('estimate ref') : -1;
  const group = function (r) { return (rc >= 0 && text(r[rc])) || text(r[idCol]); };
  const ids = {}, groups = {};
  (body.ids || []).forEach(function (id) { ids[text(id)] = true; });
  all.forEach(function (r, i) { if (i && ids[text(r[idCol])]) groups[group(r)] = true; });
  const at = [];
  all.forEach(function (r, i) { if (i && text(r[idCol]) && groups[group(r)]) at.push(i); });
  if (!at.length) return { ok: false, error: 'The record is no longer in the ' + cfg.tab + ' sheet.' };
  const dc = keys.indexOf('division');
  if (who.division && at.some(function (i) { return dc < 0 || !sameDiv_(all[i][dc], who.division); })) return { ok: false, error: 'Your login is for ' + who.division + ' division only.' };

  let vc = keys.indexOf('verified');
  const rows = at.map(function (i) { return all[i]; });
  const sig = hash_('verify', JSON.stringify(rows.map(function (r) { return r.filter(function (v, c) { return c !== vc; }); })));
  if (!body.off && body.sig !== sig) return { ok: true, changed: true, rows: [all[0]].concat(rows), sig: sig };

  if (vc < 0) {
    if (body.off) return { ok: true };
    vc = keys.length; sh.getRange(1, vc + 1).setValue('Verified');
  }
  const name = who.user === ADMIN_USER ? 'Admin' : ((users_()[who.user] || {}).name || who.user);
  const stamp = body.off ? '' : 'Verified ' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm') + ' by ' + name + (name === who.user || who.user === ADMIN_USER ? '' : ' (' + who.user + ')');
  const first = at[0], col = [];
  for (let i = first; i <= at[at.length - 1]; i++) col.push([all[i][vc] || '']);
  at.forEach(function (i) { col[i - first][0] = body.off ? '' : col[i - first][0] || stamp; });
  sh.getRange(first + 1, vc + 1, col.length, 1).setValues(col);
  return { ok: true, stamp: stamp };
}

function folder_(name) {
  name = name || LETTER_FOLDER;
  const it = DriveApp.getFoldersByName(name);
  return it.hasNext() ? it.next() : DriveApp.createFolder(name);
}

/** The folder for voucher scans, made beside the estimate copies folder the first time */
function voucherFolder_() {
  const it = DriveApp.getFoldersByName(VOUCHER_FOLDER);
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) return f; }
  const up = folder_(ESTIMATE_FOLDER).getParents();
  return (up.hasNext() ? up.next() : DriveApp).createFolder(VOUCHER_FOLDER);
}
function subFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) return f; }
  return parent.createFolder(name);
}
/** Keeps the scan of a voucher as division / month / voucher number, e.g. Achampet / December-26 / DFO007-001.pdf. With body.file, a scan kept earlier only gets its new voucher number. */
function voucherScan_(body, who) {
  const division = DIVISIONS.filter(function (d) { return sameDiv_(d, body.division); })[0];
  if (!division || !/^(January|February|March|April|May|June|July|August|September|October|November|December)-\d{2}$/.test(body.month || '')) return { ok: false, error: 'The division or month of the voucher is missing.' };
  if (who.division && !sameDiv_(who.division, division)) return { ok: false, error: 'Your login is for ' + who.division + ' division only.' };
  const name = String(body.voucherNo || 'voucher').replace(/[\\\/:*?"<>|]/g, '-').slice(0, 80);
  const lock = LockService.getScriptLock();   // two uploads together must not make the same folder twice
  lock.waitLock(30000);
  let dir;
  try { dir = subFolder_(subFolder_(voucherFolder_(), division), body.month); } finally { lock.releaseLock(); }
  let f;
  if (body.file) {
    f = DriveApp.getFileById(String(body.file));
    const up = f.getParents();
    if (!up.hasNext() || up.next().getId() !== dir.getId()) return { ok: false, error: 'That scan is not in the voucher folder.' };
    f.setName(name + (/\.\w+$/.exec(f.getName()) || [''])[0]);
  } else {
    const ext = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/bmp': '.bmp', 'image/tiff': '.tif' }[body.mime];
    if (!ext) return { ok: false, error: 'Only PDF and photo files can be kept.' };
    f = dir.createFile(Utilities.newBlob(Utilities.base64Decode(body.data), body.mime, name + ext));
  }
  return { ok: true, url: f.getUrl(), file: f.getId() };
}

/** Reads the text of a scanned PDF or photo with Google Drive's OCR: a temporary Google Doc copy is made, read and deleted. */
function ocrText_(blob) {
  const token = ScriptApp.getOAuthToken();
  const boundary = 'tcfocr' + Date.now();
  const meta = JSON.stringify({ name: 'TCF OCR temp ' + Date.now(), mimeType: 'application/vnd.google-apps.document' });
  const head = Utilities.newBlob('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n--' + boundary + '\r\nContent-Type: ' + blob.getContentType() + '\r\n\r\n').getBytes();
  const tail = Utilities.newBlob('\r\n--' + boundary + '--').getBytes();
  const res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&ocrLanguage=en', {
    method: 'post', contentType: 'multipart/related; boundary=' + boundary, payload: head.concat(blob.getBytes()).concat(tail),
    headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  const id = (JSON.parse(res.getContentText() || '{}') || {}).id;
  if (!id) throw new Error('Google could not read the file: ' + res.getContentText().slice(0, 200));
  try {
    return DocumentApp.openById(id).getBody().getText();
  } finally {
    UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + id, { method: 'delete', headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  }
}

function doPost(e) {
  const body = JSON.parse(e.postData.contents);
  if (body.action === 'login') return login_(body);
  if (body.token !== TOKEN) return out_({ ok: false, error: 'Wrong token' });
  const who = checkSession_(body.session);
  if (!who) return denied_('Your sign-in has expired. Please sign in again.');

  if (body.action === 'upload') {           // PCCF approval letter → Drive, viewable by anyone with the link
    const blob = Utilities.newBlob(Utilities.base64Decode(body.data), body.mime || 'application/octet-stream',
      Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HHmm') + ' ' + String(body.name || 'letter'));
    const f = folder_().createFile(blob);
    f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return out_({ ok: true, url: f.getUrl() });
  }

  if (body.action === 'ocr') {              // estimate copy → Drive, and its text for filling the Estimates form
    try {
      const blob = Utilities.newBlob(Utilities.base64Decode(body.data), body.mime || 'application/pdf',
        Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HHmm') + ' ' + String(body.name || 'estimate'));
      const f = folder_(ESTIMATE_FOLDER).createFile(blob);
      f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      return out_({ ok: true, url: f.getUrl(), text: ocrText_(blob) });
    } catch (err) { return out_({ ok: false, error: String(err.message || err) }); }
  }

  if (body.action === 'ocrVoucher') {       // text of a scanned voucher, for filling Expenditure (the scan is kept only when the voucher is saved: voucherScan)
    try {
      return out_({ ok: true, text: ocrText_(Utilities.newBlob(Utilities.base64Decode(body.data), body.mime || 'application/pdf', String(body.name || 'voucher'))) });
    } catch (err) { return out_({ ok: false, error: String(err.message || err) }); }
  }

  if (body.action === 'voucherScan') {      // scan of a voucher being saved → Drive; not shared by link
    try { return out_(voucherScan_(body, who)); } catch (err) { return out_({ ok: false, error: String(err.message || err) }); }
  }

  if (body.action === 'passChange') return changePassword_(who, body);

  if (body.action === 'users' || body.action === 'userSave' || body.action === 'userDelete') {
    if (!ROLES[who.role].users) return out_({ ok: false, error: 'Only the Admin can manage users.' });
    const all = users_();
    if (body.action === 'userSave') {
      const user = String(body.user || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,30}$/.test(user) || user === ADMIN_USER) return out_({ ok: false, error: 'Choose a different user name.' });
      if (body.role !== 'dataentry' && body.role !== 'technical') return out_({ ok: false, error: 'Unknown role.' });
      if (body.isNew && all[user]) return out_({ ok: false, error: 'That user name is already taken.' });
      if (body.division && DIVISIONS.indexOf(body.division) < 0) return out_({ ok: false, error: 'Unknown division.' });
      const u = all[user] || { created: new Date().toISOString() };
      u.name = String(body.name || '').slice(0, 80); u.role = body.role;
      if (body.pass) {
        if (String(body.pass).length < 6) return out_({ ok: false, error: 'Password must be at least 6 characters.' });
        setPassword_(u, String(body.pass));
        u.given = true;                       // set by the Admin: the user is asked for an own password at sign-in
      }
      if (!u.hash) return out_({ ok: false, error: 'A password is required.' });
      if (body.del !== undefined) u.del = body.del === 'some' ? 'some' : '';
      if (body.division !== undefined) u.division = body.division || '';
      if (u.division && !u.series) {          // own number series for new records (1 = 100001 onwards), as a division login cannot see which numbers the others used
        u.series = 1 + Number(PROPS.getProperty('lastSeries') || 0);
        PROPS.setProperty('lastSeries', String(u.series));
      }
      all[user] = u; saveUsers_(all);
    }
    if (body.action === 'userDelete') { delete all[String(body.user || '')]; saveUsers_(all); }
    return out_({ ok: true, admin: ADMIN_USER, divisions: DIVISIONS, delRules: true, users: Object.keys(all).sort().map(function (k) { return { user: k, name: all[k].name, role: all[k].role, division: all[k].division || '', del: delRule_(k, all[k]), created: all[k].created }; }) });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (body.action === 'ops') return out_({ ok: true, refused: applyOps_(body.ops || [], who) });
    if (body.action === 'verify') return out_(verify_(body, who));
    if (body.action !== 'push' || !ROLES[who.role].users) return out_({ ok: false, error: 'Not allowed.' });
    const stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HHmmss');
    Object.keys(SHEETS).forEach(function (k) {
      const rows = body.data[k];
      if (!rows || !rows.length) return;
      const ss = SpreadsheetApp.openById(SHEETS[k].id);
      const sh = ss.getSheetByName(SHEETS[k].tab);
      sh.copyTo(ss).setName(SHEETS[k].tab + ' backup ' + stamp);   // delete old backup tabs from time to time
      const width = Math.max.apply(null, rows.map(function (r) { return r.length; }));
      const values = rows.map(function (r) { const a = r.slice(); while (a.length < width) a.push(''); return a; });
      sh.clearContents();
      sh.getRange(1, 1, values.length, width).setValues(values);
    });
    return out_({ ok: true });
  } catch (err) {
    return out_({ ok: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

/** Run this once from the editor (select "authorize" at the top, then Run) to give the script
 *  the permissions it needs for reading estimate copies. Then deploy a New version. */
function authorize() {
  UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/about?fields=user', { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  DriveApp.getFileById(DocumentApp.create('tcf-permission-test').getId()).setTrashed(true);
  DriveApp.getRootFolder();
  const f = voucherFolder_();
  Logger.log('Permissions are OK. Voucher scans are kept in the folder "' + f.getName() + '": ' + f.getUrl());
}
