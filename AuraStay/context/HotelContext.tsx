import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { BookedDate, Facility, Hotel, Room, Service, VisitingPlace } from '../types/hotel';

interface HotelContextType {
  hotels: Hotel[];
  addHotel: (hotel: Hotel) => void;
  updateHotel: (hotelId: string, updates: Partial<Hotel>) => void;
  deleteHotel: (hotelId: string) => void;
  getHotelById: (hotelId: string) => Hotel | undefined;
  addRoom: (hotelId: string, room: Room) => void;
  updateRoom: (hotelId: string, roomId: string, updates: Partial<Room>) => void;
  bookRoom: (hotelId: string, roomId: string, startDate: string, endDate: string, guestName: string) => boolean;
  getAvailableRooms: (hotelId: string, startDate: string, endDate: string) => Room[];
  addService: (hotelId: string, service: Service) => void;
  addFacility: (hotelId: string, facility: Facility) => void;
  addVisitingPlace: (hotelId: string, place: VisitingPlace) => void;
}

const HotelContext = createContext<HotelContextType | undefined>(undefined);

// Hotels live in Firestore (`hotels`); this local context starts empty
const initialHotels: Hotel[] = [];

export const HotelProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [hotels, setHotels] = useState<Hotel[]>(initialHotels);

  useEffect(() => {
    loadHotels();
  }, []);

  const loadHotels = async () => {
    try {
      const storedHotels = await AsyncStorage.getItem('hotels');
      if (storedHotels) {
        setHotels(JSON.parse(storedHotels));
      }
    } catch (error) {
      console.error('Error loading hotels:', error);
    }
  };

  const saveHotels = async (updatedHotels: Hotel[]) => {
    try {
      await AsyncStorage.setItem('hotels', JSON.stringify(updatedHotels));
      setHotels(updatedHotels);
    } catch (error) {
      console.error('Error saving hotels:', error);
    }
  };

  const addHotel = (hotel: Hotel) => {
    const updatedHotels = [...hotels, hotel];
    saveHotels(updatedHotels);
  };

  const updateHotel = (hotelId: string, updates: Partial<Hotel>) => {
    const updatedHotels = hotels.map(hotel =>
      hotel.id === hotelId ? { ...hotel, ...updates } : hotel
    );
    saveHotels(updatedHotels);
  };

  const deleteHotel = (hotelId: string) => {
    const updatedHotels = hotels.filter(hotel => hotel.id !== hotelId);
    saveHotels(updatedHotels);
  };

  const getHotelById = (hotelId: string) => {
    return hotels.find(hotel => hotel.id === hotelId);
  };

  const addRoom = (hotelId: string, room: Room) => {
    const updatedHotels = hotels.map(hotel =>
      hotel.id === hotelId
        ? { ...hotel, rooms: [...hotel.rooms, room] }
        : hotel
    );
    saveHotels(updatedHotels);
  };

  const updateRoom = (hotelId: string, roomId: string, updates: Partial<Room>) => {
    const updatedHotels = hotels.map(hotel =>
      hotel.id === hotelId
        ? {
            ...hotel,
            rooms: hotel.rooms.map((room: Room) =>
              room.id === roomId ? { ...room, ...updates } : room
            )
          }
        : hotel
    );
    saveHotels(updatedHotels);
  };

  const bookRoom = (hotelId: string, roomId: string, startDate: string, endDate: string, guestName: string): boolean => {
    let bookingSuccessful = false;
    
    const updatedHotels = hotels.map(hotel => {
      if (hotel.id === hotelId) {
        return {
          ...hotel,
          rooms: hotel.rooms.map((room: Room) => {
            if (room.id === roomId) {
              const isAvailable = !room.bookedDates?.some((booking: BookedDate) =>
                (startDate >= booking.startDate && startDate < booking.endDate) ||
                (endDate > booking.startDate && endDate <= booking.endDate) ||
                (startDate <= booking.startDate && endDate >= booking.endDate)
              );
              
              if (isAvailable) {
                bookingSuccessful = true;
                return {
                  ...room,
                  bookedDates: [
                    ...(room.bookedDates || []),
                    { startDate, endDate, guestName }
                  ]
                };
              }
            }
            return room;
          })
        };
      }
      return hotel;
    });
    
    if (bookingSuccessful) {
      saveHotels(updatedHotels);
    }
    return bookingSuccessful;
  };

  const getAvailableRooms = (hotelId: string, startDate: string, endDate: string): Room[] => {
    const hotel = getHotelById(hotelId);
    if (!hotel) return [];
    
    return hotel.rooms.filter((room: Room) => {
      return !room.bookedDates?.some((booking: BookedDate) =>
        (startDate >= booking.startDate && startDate < booking.endDate) ||
        (endDate > booking.startDate && endDate <= booking.endDate) ||
        (startDate <= booking.startDate && endDate >= booking.endDate)
      );
    });
  };

  const addService = (hotelId: string, service: Service) => {
    const updatedHotels = hotels.map(hotel =>
      hotel.id === hotelId
        ? { ...hotel, services: [...hotel.services, service] }
        : hotel
    );
    saveHotels(updatedHotels);
  };

  const addFacility = (hotelId: string, facility: Facility) => {
    const updatedHotels = hotels.map(hotel =>
      hotel.id === hotelId
        ? { ...hotel, facilities: [...hotel.facilities, facility] }
        : hotel
    );
    saveHotels(updatedHotels);
  };

  const addVisitingPlace = (hotelId: string, place: VisitingPlace) => {
    const updatedHotels = hotels.map(hotel =>
      hotel.id === hotelId
        ? { ...hotel, visitingPlaces: [...hotel.visitingPlaces, place] }
        : hotel
    );
    saveHotels(updatedHotels);
  };

  return (
    <HotelContext.Provider value={{
      hotels,
      addHotel,
      updateHotel,
      deleteHotel,
      getHotelById,
      addRoom,
      updateRoom,
      bookRoom,
      getAvailableRooms,
      addService,
      addFacility,
      addVisitingPlace
    }}>
      {children}
    </HotelContext.Provider>
  );
};

export const useHotels = () => {
  const context = useContext(HotelContext);
  if (!context) {
    throw new Error('useHotels must be used within a HotelProvider');
  }
  return context;
};