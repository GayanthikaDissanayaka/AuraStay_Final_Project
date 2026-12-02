import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../firebase/firebase';

const ACTIVE_STATUSES = ['confirmed', 'checked_in', 'pending'];
const SCANNED_STAY_KEY = 'aurastay.scannedStay';

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// The room a guest is staying in, from their own booking or a scanned room pass
export interface CurrentStay {
  bookingDocId: string;
  bookingId: string;
  hotelId: string;
  hotelName: string;
  roomNumber: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
}

const toStay = (id: string, b: any): CurrentStay => ({
  bookingDocId: id,
  bookingId: b.bookingId || id,
  hotelId: b.hotelId || '',
  hotelName: b.hotelName || '',
  roomNumber: String(b.roomNumber || ''),
  guestName: b.guestName || '',
  checkIn: String(b.checkIn || '').slice(0, 10),
  checkOut: String(b.checkOut || '').slice(0, 10),
});

const isOpenStay = (b: any) =>
  !!b.roomNumber &&
  ACTIVE_STATUSES.includes(String(b.status || '').toLowerCase()) &&
  (!b.checkOut || String(b.checkOut).slice(0, 10) > localToday());

// --- Room pass QR code ---------------------------------------------------
// The pass encodes the booking's document id and its booking code, so a
// scanned code only opens the booking when both match.
export const roomPassQrValue = (bookingDocId: string, bookingId: string) =>
  `aurastay:stay:${bookingDocId}:${bookingId}`;

// Finds the booking behind a scanned pass, or a typed booking reference (BK-XXXXXX)
export async function findStayFromPass(scanned: string): Promise<CurrentStay> {
  const text = scanned.trim();
  const qr = /^aurastay:stay:([A-Za-z0-9]+):(.+)$/.exec(text);
  let found: { id: string; data: any } | null = null;

  if (qr) {
    const snap = await getDoc(doc(db, 'bookings', qr[1]));
    if (snap.exists() && (snap.data().bookingId || snap.id) === qr[2]) {
      found = { id: snap.id, data: snap.data() };
    }
  } else if (/^BK-[A-Z0-9]{6}$/i.test(text)) {
    const snap = await getDocs(
      query(collection(db, 'bookings'), where('bookingId', '==', text.toUpperCase()), limit(1))
    );
    if (!snap.empty) found = { id: snap.docs[0].id, data: snap.docs[0].data() };
  } else {
    throw new Error('This is not an AuraStay room pass. Scan the QR code on your booking pass.');
  }

  if (!found) throw new Error('No booking matches this room pass.');
  if (!isOpenStay(found.data)) {
    throw new Error('This booking is cancelled or already checked out, so it no longer opens the room.');
  }
  return toStay(found.id, found.data);
}

// --- Scanned stay, remembered on this device ------------------------------
export async function saveScannedStay(stay: CurrentStay) {
  try {
    await AsyncStorage.setItem(SCANNED_STAY_KEY, JSON.stringify(stay));
  } catch (e) {
    console.log('Could not remember the scanned stay:', e);
  }
}

export async function getScannedStay(): Promise<CurrentStay | null> {
  try {
    const raw = await AsyncStorage.getItem(SCANNED_STAY_KEY);
    if (!raw) return null;
    const stay = JSON.parse(raw) as CurrentStay;
    // A pass stops working on the check-out day
    if (stay.checkOut && stay.checkOut <= localToday()) {
      await AsyncStorage.removeItem(SCANNED_STAY_KEY);
      return null;
    }
    return stay;
  } catch (e) {
    console.log('Could not read the scanned stay:', e);
    return null;
  }
}

// Current stay: a scanned room pass first, otherwise the guest's own current
// (or next upcoming) booking. Null when there is none, so the guest types the room in.
export async function getCurrentStay(uid: string): Promise<CurrentStay | null> {
  const scanned = await getScannedStay();
  if (scanned) return scanned;
  try {
    const snap = await getDocs(query(collection(db, 'bookings'), where('userId', '==', uid)));
    const today = localToday();
    const stays = snap.docs
      .filter((d) => isOpenStay(d.data()))
      .sort((a, b) => String(a.data().checkIn || '').localeCompare(String(b.data().checkIn || '')));
    const current = stays.find((d) => !d.data().checkIn || String(d.data().checkIn).slice(0, 10) <= today) || stays[0];
    return current ? toStay(current.id, current.data()) : null;
  } catch (e) {
    console.log('Could not look up the current stay:', e);
    return null;
  }
}

export async function getCurrentRoomNumber(uid: string): Promise<string> {
  return (await getCurrentStay(uid))?.roomNumber || '';
}
