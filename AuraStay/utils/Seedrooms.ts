import { collection, doc, getDocs, query, where, writeBatch } from 'firebase/firestore';
import { db } from '../firebase/firebase';

export type RoomOption = {
  id: string;
  hotelId: string;
  name: string;
  number: string;
  type: string;
  pricePerNight: number;
  capacity: number;
  description: string;
  amenities: string[];
  features: string[];
  image?: string;
  available: boolean;
  status?: string;
};

const ROOMS_COLLECTION = 'hotelRooms';
const ROOMS_PER_TYPE = 4;
const ACTIVE_ROOM_STATUSES = new Set([
  'booked',
  'checked-in',
  'checked_in',
  'confirmed',
  'occupied',
  'pending',
  'reserved',
]);
const CANCELLED_BOOKING_STATUSES = new Set([
  'cancelled',
  'canceled',
  'declined',
  'rejected',
  'expired',
]);

export const normalizeRoomNumber = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .replace(/^room\s*#?\s*/i, '')
    .trim();

const DEFAULT_ROOM_TYPES = [
  {
    name: 'Standard Room',
    type: 'Standard',
    firstRoomNumber: 101,
    priceMultiplier: 1,
    capacity: 2,
    description: 'Comfortable room with a double bed, air conditioning and Wi-Fi.',
    features: ['Wi-Fi', 'Air conditioning', 'TV', 'Hot water'],
  },
  {
    name: 'Deluxe Room',
    type: 'Deluxe',
    firstRoomNumber: 201,
    priceMultiplier: 1.5,
    capacity: 3,
    description: 'Larger room with a balcony and a seating area.',
    features: ['Wi-Fi', 'Air conditioning', 'TV', 'Balcony', 'Mini fridge'],
  },
  {
    name: 'Family Suite',
    type: 'Suite',
    firstRoomNumber: 301,
    priceMultiplier: 2,
    capacity: 4,
    description: 'Two-bedroom suite with a living area, ideal for families.',
    features: ['Wi-Fi', 'Air conditioning', 'TV', 'Living area', 'Mini fridge'],
  },
] as const;

const normalizeRoomType = (value: unknown) => {
  const type = String(value || '').trim().toLowerCase();
  if (type.includes('standard')) return 'standard';
  if (type.includes('deluxe')) return 'deluxe';
  if (type.includes('suite')) return 'suite';
  return type;
};

const mapRoom = (id: string, value: Record<string, any>, hotelId: string): RoomOption => {
  const features = Array.isArray(value.features)
    ? value.features
    : Array.isArray(value.amenities)
      ? value.amenities
      : [];
  const status = typeof value.status === 'string' ? value.status.trim().toLowerCase() : undefined;
  const availability = String(value.available ?? '').trim().toLowerCase();

  return {
    id,
    hotelId,
    name: String(value.name || value.roomName || value.type || value.roomType || 'Room'),
    number: String(value.number || value.roomNumber || ''),
    type: String(value.type || value.roomType || ''),
    pricePerNight: Number(value.pricePerNight ?? value.price ?? value.rate) || 0,
    capacity: Number(value.capacity) || 0,
    description: String(value.description || ''),
    amenities: Array.isArray(value.amenities) ? value.amenities : features,
    features,
    image: typeof value.image === 'string' ? value.image : undefined,
    status,
    available:
      value.available !== false &&
      availability !== 'false' &&
      !ACTIVE_ROOM_STATUSES.has(status || '') &&
      !['maintenance', 'unavailable'].includes(status || ''),
  };
};

const toDayString = (value: any): string | null => {
  if (!value) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  const date = value.toDate ? value.toDate() : value instanceof Date ? value : null;
  return date ? date.toISOString().slice(0, 10) : null;
};

export const isRoomBookedStatus = (value: unknown) => {
  const status = String(value || '').trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (
    CANCELLED_BOOKING_STATUSES.has(status) ||
    /cancel|declin|reject|expir/.test(status)
  ) {
    return false;
  }
  return /^(booked|booking|checked-in|confirmed|occupied|pending|reserved|active)(?:$|-)/.test(status);
};

export const getBookedRoomNumbers = async (
  hotelId: string,
  checkIn: string,
  checkOut: string
): Promise<Set<string>> => {
  const [bookedRooms, bookings, reservations] = await Promise.all([
    getDocs(query(collection(db, 'bookedRooms'), where('hotelId', '==', hotelId))),
    getDocs(query(collection(db, 'bookings'), where('hotelId', '==', hotelId))).catch((error) => {
      console.error('Could not read legacy hotel bookings for room availability:', error);
      return null;
    }),
    getDocs(query(collection(db, 'reservations'), where('hotelId', '==', hotelId))).catch((error) => {
      console.error('Could not read hotel reservations for room availability:', error);
      return null;
    }),
  ]);
  const bookedNumbers = new Set<string>();

  [bookedRooms, bookings, reservations].forEach((snapshot) => {
    snapshot?.docs.forEach((bookingDoc) => {
      const booking = bookingDoc.data();
      const status = String(booking.status || '').trim().toLowerCase().replace(/\s+/g, '-');
      const bookedCheckIn = toDayString(booking.checkIn || booking.checkInDate || booking.check_in);
      const bookedCheckOut = toDayString(booking.checkOut || booking.checkOutDate || booking.check_out);
      const roomNumber = normalizeRoomNumber(
        booking.roomNumber ??
          booking.room_number ??
          booking.room ??
          booking.roomNo ??
          booking.assignedRoom
      );
      const isBookedRoomRecord = snapshot === bookedRooms;
      const isActive = isBookedRoomRecord
        ? !status || isRoomBookedStatus(status)
        : isRoomBookedStatus(status);

      if (
        isActive &&
        bookedCheckIn &&
        bookedCheckOut &&
        !(checkOut <= bookedCheckIn || checkIn >= bookedCheckOut) &&
        roomNumber
      ) {
        bookedNumbers.add(roomNumber);
      }
    });
  });

  return bookedNumbers;
};

export const seedRoomsForHotel = async (
  hotelId: string,
  basePrice = 15000
): Promise<RoomOption[]> => {
  const roomsRef = collection(db, ROOMS_COLLECTION);
  const snapshot = await getDocs(query(roomsRef, where('hotelId', '==', hotelId)));
  const existingRooms = snapshot.docs.map((roomDoc) =>
    mapRoom(roomDoc.id, roomDoc.data(), hotelId)
  );
  const existingByType = new Map<string, number>();
  const usedNumbers = new Set(existingRooms.map((room) => room.number));

  existingRooms.forEach((room) => {
    const type = normalizeRoomType(room.type);
    existingByType.set(type, (existingByType.get(type) || 0) + 1);
  });

  const roomsToCreate: RoomOption[] = [];
  DEFAULT_ROOM_TYPES.forEach((roomType) => {
    let count = existingByType.get(normalizeRoomType(roomType.type)) || 0;
    let candidate = roomType.firstRoomNumber;

    while (count < ROOMS_PER_TYPE) {
      const number = String(candidate++);
      if (usedNumbers.has(number)) continue;
      usedNumbers.add(number);
      roomsToCreate.push({
        id: `${hotelId}_${number}`,
        hotelId,
        name: roomType.name,
        number,
        type: roomType.type,
        pricePerNight: Math.round(basePrice * roomType.priceMultiplier),
        capacity: roomType.capacity,
        description: roomType.description,
        amenities: [...roomType.features],
        features: [...roomType.features],
        available: true,
      });
      count += 1;
    }
  });

  if (roomsToCreate.length > 0) {
    const batch = writeBatch(db);
    roomsToCreate.forEach((room) => batch.set(doc(roomsRef, room.id), room));
    await batch.commit();
  }

  return [...existingRooms, ...roomsToCreate].sort((a, b) =>
    a.number.localeCompare(b.number, undefined, { numeric: true })
  );
};
