/**
 * One-off: create bookedRooms/{bookingId} for bookings made before bookedRooms existed,
 * so room availability keeps working once the stricter rules (firestore.proposed.rules)
 * stop guests reading other guests' bookings. Run it BEFORE deploying those rules.
 *
 * PowerShell (from the AuraStay folder):
 *   $env:STAFF_EMAIL = "staff@example.com"; $env:STAFF_PASSWORD = "..."
 *   node --env-file=.env scripts/backfill-booked-rooms.mjs --dry-run   # report only
 *   node --env-file=.env scripts/backfill-booked-rooms.mjs             # write
 *
 * Firebase settings come from the EXPO_PUBLIC_FIREBASE_* variables. Set
 * FIREBASE_EMULATOR=1 to run against the local emulators instead.
 * Only creates missing bookedRooms documents; never changes or deletes bookings.
 */
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';

const dryRun = process.argv.includes('--dry-run');
const env = process.env;

const app = initializeApp({
  apiKey: env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  appId: env.EXPO_PUBLIC_FIREBASE_APP_ID,
});
const auth = getAuth(app);
const db = getFirestore(app);
if (env.FIREBASE_EMULATOR === '1') {
  connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, 'localhost', 8080);
}

const ACTIVE = ['Confirmed', 'confirmed', 'checked_in', 'pending', 'Pending'];
const day = (v) =>
  typeof v === 'string' ? v.slice(0, 10) : v?.toDate ? v.toDate().toISOString().slice(0, 10) : null;

if (!env.STAFF_EMAIL || !env.STAFF_PASSWORD) {
  console.error('Set STAFF_EMAIL and STAFF_PASSWORD first.');
  process.exit(1);
}
await signInWithEmailAndPassword(auth, env.STAFF_EMAIL, env.STAFF_PASSWORD);

const bookings = await getDocs(collection(db, 'bookings'));
let created = 0;
let present = 0;
let skipped = 0;
for (const b of bookings.docs) {
  const data = b.data();
  const checkIn = day(data.checkIn || data.checkInDate);
  const checkOut = day(data.checkOut || data.checkOutDate);
  if (!data.hotelId || !data.roomNumber || !checkIn || !checkOut || !ACTIVE.includes(data.status)) {
    skipped++; // admin-created (no hotelId), incomplete, or cancelled
    continue;
  }
  const ref = doc(db, 'bookedRooms', b.id);
  if ((await getDoc(ref)).exists()) {
    present++;
    continue;
  }
  if (!dryRun) {
    await setDoc(ref, {
      hotelId: data.hotelId,
      roomNumber: String(data.roomNumber),
      checkIn,
      checkOut,
      status: data.status,
      createdAt: serverTimestamp(),
    });
  }
  created++;
}
console.log(
  `${dryRun ? '[dry run] would create' : 'Created'} ${created} bookedRooms document(s); ` +
    `${present} already present; ${skipped} booking(s) skipped.`
);
process.exit(0);
