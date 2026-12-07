/* One-time repair: list EVERY shop owner from Firebase Authentication and add the missing ones to shopIndex,
   so the admin panel shows them. Staff accounts (displayName "S:<shopId>") are skipped. Existing records are never overwritten.
   1) npm i firebase-admin
   2) Firebase Console > Project settings > Service accounts > Generate new private key (keep it OFF git / hosting)
   3) Preview:  GOOGLE_APPLICATION_CREDENTIALS=./serviceAccount.json node backfill-shopindex.js --dry
      Apply:    GOOGLE_APPLICATION_CREDENTIALS=./serviceAccount.json node backfill-shopindex.js */
const admin = require("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://pos-system-b20e2-default-rtdb.firebaseio.com" });
const db = admin.database(), dry = process.argv.includes("--dry");
(async () => {
  let users = [], tok; do { const r = await admin.auth().listUsers(1000, tok); users.push(...r.users); tok = r.pageToken } while (tok);
  const idx = (await db.ref("shopIndex").once("value")).val() || {}; let added = 0, ok = 0, staff = 0;
  for (const u of users) {
    if ((u.displayName || "").startsWith("S:")) { staff++; continue }
    const cur = idx[u.uid] || {};
    if (cur.created) { ok++; continue }
    const name = String((await db.ref(`shops/${u.uid}/settings/name`).once("value")).val() || "").slice(0, 60), rec = { created: Date.parse(u.metadata.creationTime) || Date.now() };
    if (cur.name === undefined) rec.name = name; if (cur.email === undefined) rec.email = u.email || ""; if (cur.phone === undefined) rec.phone = "";
    const ls = Date.parse(u.metadata.lastSignInTime); if (cur.lastSeen === undefined && ls) rec.lastSeen = ls;
    console.log((dry ? "[dry] would add " : "added ") + (u.email || u.uid) + (u.emailVerified ? "" : "  (e-mail NOT verified)")); added++;
    if (!dry) await db.ref("shopIndex/" + u.uid).update(rec);
  }
  console.log(`\nAuth users: ${users.length} | shops already listed: ${ok} | staff skipped: ${staff} | ${dry ? "missing (not written)" : "added"}: ${added}`); process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1) });
