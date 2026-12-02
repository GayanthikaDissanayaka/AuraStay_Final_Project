import { router, useLocalSearchParams } from 'expo-router';
import { doc, getDoc } from 'firebase/firestore';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { auth, db, ensureSignedIn } from '../../firebase/firebase';
import { showAlert } from '../../utils/alert';
import { getSafeImageUrl } from '../../utils/cloudinary';
import { getBookedRoomNumbers, seedRoomsForHotel, type RoomOption } from '../../utils/Seedrooms';

interface HotelDetails {
  id: string;
  name: string;
  location: string;
  city: string;
  description: string;
  minPrice: number;
  maxPrice: number;
  rating: number;
  hotelType: string;
  category: string;
  currency: string;
  image: string;
  amenities: string[];
  services: string[];
  phone: string;
  email: string;
  adminName: string;
}

const localDay = (offsetDays = 0) => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export default function HotelDetailScreen() {
  const { id, source } = useLocalSearchParams<{ id: string; source?: string }>();
  const [hotel, setHotel] = useState<HotelDetails | null>(null);
  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [bookedRooms, setBookedRooms] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    const loadHotel = async () => {
      if (!id) {
        setError('Hotel not found.');
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setError('');
        await ensureSignedIn();
        const hotelSnapshot = await getDoc(doc(db, 'hotels', id));
        if (!hotelSnapshot.exists()) {
          setError('Hotel not found.');
          return;
        }

        const data = hotelSnapshot.data();
        const details: HotelDetails = {
          id: hotelSnapshot.id,
          name: data.name || 'Unnamed Hotel',
          location: data.location || `${data.city || ''}, ${data.country || ''}`.trim() || 'Unknown location',
          city: data.city || '',
          description: data.description || 'No description available.',
          minPrice: Number(data.minPrice || data.price) || 0,
          maxPrice: Number(data.maxPrice) || 0,
          rating: Number(data.rating) || 0,
          hotelType: data.hotelType || '',
          category: data.category || '',
          currency: data.currency || 'Rs. ',
          image: getSafeImageUrl(data.image || data.images?.[0]),
          amenities: Array.isArray(data.amenities) ? data.amenities : [],
          services: Array.isArray(data.services) ? data.services : [],
          phone: data.phone || 'Not provided',
          email: data.email || data.adminEmail || 'Not provided',
          adminName: data.adminName || 'Not provided',
        };
        const checkIn = localDay();
        const checkOut = localDay(1);
        const [hotelRooms, unavailable] = await Promise.all([
          seedRoomsForHotel(id, details.minPrice || 5000),
          getBookedRoomNumbers(id, checkIn, checkOut),
        ]);
        if (cancelled) return;
        setHotel(details);
        setRooms(hotelRooms.filter((room) => room.number && room.type));
        setBookedRooms(unavailable);
      } catch (loadError: any) {
        console.error('Could not load hotel details:', loadError);
        if (!cancelled) setError(loadError?.message || 'Could not load hotel details.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadHotel();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const availableRooms = rooms.filter((room) => room.available && !bookedRooms.has(room.number));
  const availableByType = new Map<string, RoomOption[]>();
  availableRooms.forEach((room) => {
    const typeRooms = availableByType.get(room.type) || [];
    typeRooms.push(room);
    availableByType.set(room.type, typeRooms);
  });

  const openComparison = () => {
    if (!hotel) return;
    router.push({
      pathname: '/compare',
      params: {
        initialHotelId: hotel.id,
        location: hotel.city || hotel.location.split(',')[0].trim(),
        ...(source ? { source } : {}),
      },
    } as any);
  };

  const openBooking = async () => {
    if (!hotel) return;
    await auth.authStateReady();
    const params = {
      hotelId: hotel.id,
      hotelName: hotel.name,
      price: String(hotel.minPrice || ''),
      image: hotel.image,
      location: hotel.location,
    };

    if (!auth.currentUser || auth.currentUser.isAnonymous) {
      showAlert('Registration required', 'Register for the app before booking hotels.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Register', onPress: () => router.push('/signup') },
      ]);
      return;
    }

    router.push({ pathname: '/booking', params } as any);
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#0f766e" />
        <Text style={styles.muted}>Loading hotel details...</Text>
      </View>
    );
  }

  if (error || !hotel) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{error || 'Hotel not found.'}</Text>
        <TouchableOpacity style={styles.secondaryButton} onPress={() => router.back()}>
          <Text style={styles.secondaryButtonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Image source={{ uri: hotel.image }} style={styles.heroImage} />
      <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
        <Text style={styles.backButtonText}>‹ Back</Text>
      </TouchableOpacity>

      <View style={styles.card}>
        <View style={styles.titleRow}>
          <Text style={styles.hotelName}>{hotel.name}</Text>
          <Text style={styles.rating}>{hotel.rating ? `★ ${hotel.rating.toFixed(1)}` : 'New'}</Text>
        </View>
        <Text style={styles.muted}>📍 {hotel.location}</Text>
        {(hotel.hotelType || hotel.category) ? (
          <Text style={styles.type}>{[hotel.hotelType, hotel.category].filter(Boolean).join(' · ')}</Text>
        ) : null}
        <Text style={styles.priceLabel}>Price per night</Text>
        <Text style={styles.price}>
          {hotel.currency}{hotel.minPrice.toLocaleString()}
          {hotel.maxPrice > hotel.minPrice ? ` - ${hotel.currency}${hotel.maxPrice.toLocaleString()}` : ''}
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Available Rooms ({availableRooms.length})</Text>
        {availableRooms.length ? (
          Array.from(availableByType.entries()).map(([type, typeRooms]) => (
            <View key={type} style={styles.roomTypeSection}>
              <Text style={styles.roomTypeTitle}>{type}</Text>
              <View style={styles.roomGrid}>
                {typeRooms.slice(0, 4).map((room) => (
                  <View key={room.id} style={styles.roomTile}>
                    <Text style={styles.roomNumber}>Room {room.number}</Text>
                    <Text style={styles.muted}>{room.capacity ? `${room.capacity} guests` : room.name}</Text>
                    <Text style={styles.roomPrice}>
                      {hotel.currency}{room.pricePerNight.toLocaleString()} / night
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ))
        ) : (
          <Text style={styles.muted}>No rooms are currently available.</Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>About This Hotel</Text>
        <Text style={styles.bodyText}>{hotel.description}</Text>
      </View>

      {hotel.amenities.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Facilities</Text>
          <Text style={styles.bodyText}>{hotel.amenities.join(' · ')}</Text>
        </View>
      )}

      {hotel.services.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Services</Text>
          <Text style={styles.bodyText}>{hotel.services.join(' · ')}</Text>
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Contact</Text>
        <Text style={styles.bodyText}>Phone: {hotel.phone}</Text>
        <Text style={styles.bodyText}>Email: {hotel.email}</Text>
        <Text style={styles.bodyText}>Hotel contact: {hotel.adminName}</Text>
      </View>

      <View style={styles.actionRow}>
        <TouchableOpacity style={styles.secondaryButton} onPress={openComparison}>
          <Text style={styles.secondaryButtonText}>Compare Hotels</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.primaryButton} onPress={openBooking}>
          <Text style={styles.primaryButtonText}>Book Now</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  content: { paddingBottom: 32 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  heroImage: { width: '100%', height: 260, backgroundColor: '#e2e8f0' },
  backButton: { position: 'absolute', top: 20, left: 16, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, backgroundColor: '#ffffffee' },
  backButtonText: { color: '#0f172a', fontWeight: '700' },
  card: { marginHorizontal: 16, marginTop: 14, padding: 16, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  hotelName: { flex: 1, fontSize: 22, fontWeight: '800', color: '#0f172a' },
  rating: { color: '#b45309', fontWeight: '700' },
  muted: { color: '#64748b', fontSize: 14 },
  type: { color: '#0f766e', fontWeight: '600' },
  priceLabel: { color: '#64748b', fontSize: 12, marginTop: 6 },
  price: { color: '#0f766e', fontSize: 20, fontWeight: '800' },
  sectionTitle: { color: '#0f172a', fontSize: 17, fontWeight: '800', marginBottom: 4 },
  roomTypeSection: { gap: 7, marginTop: 5 },
  roomTypeTitle: { color: '#0f766e', fontWeight: '700' },
  roomGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  roomTile: { width: '48%', padding: 10, borderRadius: 10, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', gap: 3 },
  roomNumber: { color: '#0f172a', fontWeight: '700' },
  roomPrice: { color: '#0f766e', fontSize: 12, fontWeight: '700' },
  bodyText: { color: '#334155', fontSize: 14, lineHeight: 21 },
  actionRow: { flexDirection: 'row', gap: 10, marginHorizontal: 16, marginTop: 16 },
  primaryButton: { flex: 1, alignItems: 'center', padding: 14, borderRadius: 12, backgroundColor: '#0f766e' },
  primaryButtonText: { color: '#fff', fontWeight: '800' },
  secondaryButton: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: '#0f766e' },
  secondaryButtonText: { color: '#0f766e', fontWeight: '700' },
  error: { color: '#b91c1c', textAlign: 'center' },
});
