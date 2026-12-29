/* Removes from the admin panel every shop owner and team member whose account no longer exists in Firebase Authentication.
   Needs the same setup as backfill-shopindex.js (firebase-admin + service account key, kept OFF git / hosting).
   Preview (changes nothing):  GOOGLE_APPLICATION_CREDENTIALS=./serviceAccount.json node cleanup-deleted.js
   Apply:                      GOOGLE_APPLICATION_CREDENTIALS=./serviceAccount.json node cleanup-deleted.js --apply
   Deleted owners: the list entry is removed and the public store is switched off. Shop data under shops/ is kept.
   Deleted team members: removed from the list and from the shop's team. */
const admin = require("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://pos-system-b20e2-default-rtdb.firebaseio.com" });
const db = admin.database(), apply = process.argv.includes("--apply");
(async () => {
  const idx = (await db.ref("shopIndex").once("value")).val() || {}, live = new Set(); let tok;
  do { const r = await admin.auth().listUsers(1000, tok); r.users.forEach(u => live.add(u.uid)); tok = r.pageToken } while (tok);
  if (!live.size) throw new Error("No Authentication users found. Check that the key belongs to the right project. Nothing was changed.");
  const up = {}; let shops = 0, staff = 0;
  for (const [id, s] of Object.entries(idx)) {
    if (!live.has(id)) {
      shops++; console.log(`shop:  ${s.name || "(no name)"}  ${s.email || id}`);
      up[`shopIndex/${id}`] = null;
      if ((await db.ref(`publicMenu/${id}/settings`).once("value")).exists()) up[`publicMenu/${id}/settings/enabled`] = false;
      continue;
    }
    for (const [sid, m] of Object.entries(s.staff || {})) if (!live.has(sid)) {
      staff++; console.log(`staff: ${m.name || "—"}  ${m.email || sid}  (shop: ${s.name || id})`);
      up[`shopIndex/${id}/staff/${sid}`] = null; up[`shops/${id}/staff/${sid}`] = null;
    }
  }
  console.log(`\nDeleted accounts still listed: ${shops} shop(s), ${staff} team member(s).`);
  if (!apply) console.log("Preview only. Run again with --apply to remove them.");
  else if (shops + staff) { await db.ref().update(up); console.log("Removed.") }
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1) });
