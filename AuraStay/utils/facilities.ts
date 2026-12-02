import {
  Firestore,
  Timestamp,
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';

/**
 * Facility booking rules shared by the guest Facilities screen.
 *
 *   facilities/{id}            configuration (set up by staff in the admin panel)
 *   facilityBookings/{id}      one booking (whole hours, local hotel time)
 *   facilitySlots/{id_date_HH} running total of people booked in that hour,
 *                              updated in the same transaction as the booking
 *                              so two guests can't both take the last places
 */

export interface Facility {
  id: string;
  name: string;
  icon: string;
  openHour: number; // 0-23
  closeHour: number; // 1-24 (24 = midnight, i.e. open 24/7 when openHour is 0)
  capacity: number;
  unit: 'guests' | 'vehicles';
  maxHours: number;
  active: boolean;
}

export interface FacilityBookingInput {
  facility: Facility;
  date: string; // YYYY-MM-DD
  startHour: number;
  hours: number;
  partySize: number;
  guestId: string;
  guestName: string;
  roomNumber: string;
  notes?: string;
}

/** A booking rule was broken; the message is safe to show to the guest. */
export class FacilityBookingError extends Error {}

export const slotId = (facilityId: string, date: string, hour: number) =>
  `${facilityId}_${date}_${String(hour).padStart(2, '0')}`;

export const localDay = (offsetDays = 0): string => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const hourLabel = (hour: number): string => {
  const h = hour % 24;
  if (h === 0) return '12:00 AM';
  if (h === 12) return '12:00 PM';
  return h < 12 ? `${h}:00 AM` : `${h - 12}:00 PM`;
};

export const openingHoursLabel = (f: Pick<Facility, 'openHour' | 'closeHour'>) =>
  f.openHour === 0 && f.closeHour === 24 ? 'Open 24/7' : `${hourLabel(f.openHour)} – ${hourLabel(f.closeHour)}`;

const dateAt = (date: string, hour: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, hour);
};

/** Returns a message for the first rule the request breaks, or null if it's valid. */
export function validateFacilityBooking(
  input: Pick<FacilityBookingInput, 'facility' | 'date' | 'startHour' | 'hours' | 'partySize'>,
  now = new Date()
): string | null {
  const { facility, date, startHour, hours, partySize } = input;
  if (!facility.active) return `${facility.name} is not taking bookings right now.`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(dateAt(date, 0).getTime())) {
    return 'Please enter the date as YYYY-MM-DD.';
  }
  if (date < localDay(0)) return 'That date is in the past. Please choose today or a later date.';
  if (!Number.isInteger(startHour) || !Number.isInteger(hours) || hours < 1 || hours > facility.maxHours) {
    return `Bookings can be 1 to ${facility.maxHours} hour(s) long.`;
  }
  if (startHour < facility.openHour || startHour + hours > facility.closeHour) {
    return `${facility.name} is open ${openingHoursLabel(facility)}. Please pick a time within opening hours.`;
  }
  if (dateAt(date, startHour) <= now) return 'That time has already started. Please choose a later time.';
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > facility.capacity) {
    return `Party size must be between 1 and ${facility.capacity} ${facility.unit}.`;
  }
  return null;
}

/** Validates, checks the guest's own overlapping bookings and capacity, then saves. Returns the booking id. */
export async function createFacilityBooking(db: Firestore, input: FacilityBookingInput): Promise<string> {
  const invalid = validateFacilityBooking(input);
  if (invalid) throw new FacilityBookingError(invalid);

  const { facility, date, startHour, hours, partySize } = input;
  const endHour = startHour + hours;

  // The same guest can't hold two overlapping bookings for one facility
  const mine = await getDocs(query(collection(db, 'facilityBookings'), where('guestId', '==', input.guestId)));
  const clash = mine.docs
    .map((d) => d.data())
    .find(
      (b) =>
        b.facilityId === facility.id &&
        b.date === date &&
        b.status !== 'Cancelled' &&
        startHour < b.endHour &&
        b.startHour < endHour
    );
  if (clash) {
    throw new FacilityBookingError(
      `You already have a ${facility.name} booking from ${hourLabel(clash.startHour)} to ${hourLabel(clash.endHour)} that day.`
    );
  }

  const bookingRef = doc(collection(db, 'facilityBookings'));
  await runTransaction(db, async (tx) => {
    // Re-read the facility so capacity/hours changes made by staff apply immediately
    const facilitySnap = await tx.get(doc(db, 'facilities', facility.id));
    if (!facilitySnap.exists()) throw new FacilityBookingError(`${facility.name} is no longer available.`);
    const current = { ...facility, ...(facilitySnap.data() as Partial<Facility>), id: facility.id };
    const stillValid = validateFacilityBooking({ ...input, facility: current });
    if (stillValid) throw new FacilityBookingError(stillValid);

    const hoursBooked = Array.from({ length: hours }, (_, i) => startHour + i);
    const slotRefs = hoursBooked.map((h) => doc(db, 'facilitySlots', slotId(facility.id, date, h)));
    const slotSnaps = await Promise.all(slotRefs.map((ref) => tx.get(ref)));

    slotSnaps.forEach((snap, i) => {
      const booked = snap.exists() ? Number(snap.data().booked || 0) : 0;
      if (booked + partySize > current.capacity) {
        const left = Math.max(0, current.capacity - booked);
        throw new FacilityBookingError(
          left === 0
            ? `${current.name} is fully booked at ${hourLabel(hoursBooked[i])}.`
            : `Only ${left} place(s) left at ${hourLabel(hoursBooked[i])} for ${current.name}.`
        );
      }
    });

    slotSnaps.forEach((snap, i) => {
      const booked = snap.exists() ? Number(snap.data().booked || 0) : 0;
      tx.set(slotRefs[i], {
        facilityId: facility.id,
        date,
        hour: hoursBooked[i],
        booked: booked + partySize,
        capacity: current.capacity,
        // Security rules check this booking exists and accounts for exactly the added people
        lastBookingId: bookingRef.id,
      });
    });

    tx.set(bookingRef, {
      facilityId: facility.id,
      facilityName: current.name,
      guestId: input.guestId,
      guestName: input.guestName,
      roomNumber: input.roomNumber,
      date,
      startHour,
      endHour,
      start: Timestamp.fromDate(dateAt(date, startHour)),
      end: Timestamp.fromDate(dateAt(date, endHour)),
      partySize,
      status: 'Confirmed',
      notes: input.notes || '',
      createdAt: serverTimestamp(),
    });
  });

  return bookingRef.id;
}
