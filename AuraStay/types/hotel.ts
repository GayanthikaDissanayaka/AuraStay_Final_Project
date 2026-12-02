export interface BookedDate {
  startDate: string;
  endDate: string;
  guestName: string;
}

export interface Room {
  id: string;
  roomNumber: string;
  type: 'standard' | 'deluxe' | 'suite' | string;
  pricePerNight: number;
  capacity: number;
  isAvailable: boolean;
  amenities: string[];
  images: string[];
  bookedDates?: BookedDate[];
}

export interface Service {
  id: string;
  name: string;
  description: string;
  price: number;
  isAvailable: boolean;
  icon?: string;
  category?: 'housekeeping' | 'room_service' | 'spa' | 'transport' | 'maintenance' | string;
}

export interface Facility {
  id: string;
  name: string;
  description: string;
  isFree: boolean;
  operatingHours: string;
  icon?: string;
}

export interface VisitingPlace {
  id: string;
  name: string;
  description: string;
  distance: string;
  estimatedTime: string;
  entryFee?: number;
  rating?: number;
  image?: string;
}

export interface Hotel {
  id: string;
  name: string;
  description: string;
  location: string;
  rating: number;
  images: string[];
  image?: string;
  rooms: Room[];
  services: Service[];
  facilities: Facility[];
  visitingPlaces: VisitingPlace[];
  contactNumber?: string;
  phone?: string;
  email?: string;
  checkInTime?: string;
  checkOutTime?: string;
  city?: string;
  country?: string;
  price?: number;
  minPrice?: number;
  maxPrice?: number;
  amenities?: string[];
  hotelType?: string;
  category?: string;
  currency?: string;
  totalRooms?: number;
  availableRooms?: number;
  adminName?: string;
}
