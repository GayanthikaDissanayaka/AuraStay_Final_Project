import { router } from 'expo-router';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  getDocs,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import React, { useEffect, useState } from 'react';
import {
  Dimensions,
  Image,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { auth, db, ensureSignedIn, toMillis } from '../firebase/firebase';
import { getSafeImageUrl } from '../utils/cloudinary';

const { width } = Dimensions.get('window');

interface ActiveBooking {
  id: string;
  hotelName: string;
  roomType?: string;
  roomNumber?: string;
  checkIn: string;
  checkOut: string;
  status: string;
}

// Built from the hotels in Firestore: one card per city, with the real hotel count
interface DestinationCard {
  name: string;
  image: string;
  hotelsCount: number;
}

const ACTIVE_STATUSES = ['confirmed', 'checked_in', 'pending'];

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function GuestHomeScreen() {
  const [searchQuery, setSearchQuery] = useState('');
  const [guestName, setGuestName] = useState('Guest');
  const [activeBookings, setActiveBookings] = useState<ActiveBooking[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(true);
  const [destinations, setDestinations] = useState<DestinationCard[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Firestore rules reject reads from signed-out users
        await ensureSignedIn();
        const snap = await getDocs(collection(db, 'hotels'));
        const byCity = new Map<string, DestinationCard>();
        snap.docs.forEach((d) => {
          const h = d.data();
          const city = (h.city || String(h.location || '').split(',')[0] || '').trim();
          if (!city) return;
          const card = byCity.get(city) || { name: city, image: '', hotelsCount: 0 };
          card.hotelsCount += 1;
          card.image ||= h.image || (Array.isArray(h.images) ? h.images[0] : '') || '';
          byCity.set(city, card);
        });
        if (!cancelled) {
          setDestinations(Array.from(byCity.values()).sort((a, b) => b.hotelsCount - a.hotelsCount));
        }
      } catch (e) {
        console.log('Error loading destinations:', e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      if (user?.displayName) {
        setGuestName(user.displayName.split(' ')[0]);
      }

      if (!user) {
        setActiveBookings([]);
        setLoadingBookings(false);
        return;
      }

      // Filter by user only and sort locally: userId + orderBy(createdAt)
      // would need a composite index, and none are deployed.
      const q = query(collection(db, 'bookings'), where('userId', '==', user.uid));

      const unsubBookings = onSnapshot(
        q,
        (snapshot) => {
          const today = localToday();
          setActiveBookings(
            snapshot.docs
              .map((d) => ({ id: d.id, data: d.data() }))
              // Only stays that are still going on or coming up, not cancelled or past ones
              .filter(
                ({ data }) =>
                  ACTIVE_STATUSES.includes(String(data.status || '').toLowerCase()) &&
                  (!data.checkOut || String(data.checkOut).slice(0, 10) >= today)
              )
              .sort((a, b) => toMillis(b.data.createdAt) - toMillis(a.data.createdAt))
              .slice(0, 3)
              .map(({ id, data }) => ({
                id,
                hotelName: data.hotelName || '',
                roomType: data.roomType,
                roomNumber: data.roomNumber,
                checkIn: data.checkIn || '',
                checkOut: data.checkOut || '',
                status: data.status || '',
              }))
          );
          setLoadingBookings(false);
        },
        () => setLoadingBookings(false)
      );

      return unsubBookings;
    });

    return unsubAuth;
  }, []);

  const handleSearch = () => {
    router.push({
      pathname: '/browsehotel',
      params: searchQuery.trim()
        ? { q: searchQuery.trim(), source: 'guest' }
        : { source: 'guest' },
    } as any);
  };

  const handleDestinationTap = (destName: string) => {
    router.push({
      pathname: '/browsehotel',
      params: { location: destName, source: 'guest' },
    } as any);
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {/* Header Bar */}
        <View style={styles.header}>
          <View>
            <Text style={styles.greeting}>Ayubowan, {guestName} 👋</Text>
            <Text style={styles.subGreeting}>Discover your next Sri Lankan getaway</Text>
          </View>
          <TouchableOpacity style={styles.profileBtn} onPress={() => router.push('/profile')}>
            <Text style={{ fontSize: 18 }}>👤</Text>
          </TouchableOpacity>
        </View>

        {/* Global Search Bar */}
        <View style={styles.searchBar}>
          <Text style={styles.searchIcon}>🔍</Text>
          <TextInput
            style={styles.searchInput}
            placeholder="Search by city (e.g. Ella, Galle, Kandy)..."
            placeholderTextColor="#94a3b8"
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={handleSearch}
            returnKeyType="search"
          />
          <TouchableOpacity style={styles.searchBtn} onPress={handleSearch}>
            <Text style={styles.searchBtnText}>Search</Text>
          </TouchableOpacity>
        </View>

        {/* Active Booking Banner / Pass */}
        {!loadingBookings && activeBookings.length > 0 && (
          <View style={styles.bookingSection}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Your Active Stay</Text>
              <Text style={styles.sectionBadge}>Pass Ready</Text>
            </View>
            {activeBookings.map((b) => (
              <TouchableOpacity
                key={b.id}
                style={styles.bookingCard}
                onPress={() =>
                  router.push({
                    pathname: '/home',
                    params: { bookingId: b.id, hotelName: b.hotelName, roomNumber: b.roomNumber },
                  } as any)
                }
              >
                <View style={styles.bookingHeader}>
                  <View>
                    <Text style={styles.bookingHotel}>{b.hotelName}</Text>
                    <Text style={styles.bookingRoom}>
                      🚪 Room {b.roomNumber || '—'}{b.roomType ? ` · ${b.roomType}` : ''}
                    </Text>
                  </View>
                  <View style={styles.bookingStatusPill}>
                    <Text style={styles.bookingStatusText}>✓ {b.status}</Text>
                  </View>
                </View>

                <View style={styles.bookingDatesRow}>
                  <Text style={styles.bookingDates}>📅 {b.checkIn} ➔ {b.checkOut}</Text>
                  <Text style={styles.viewPassLink}>View QR Key Pass →</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Same-Location Comparison Hero Banner (Req 3) */}
        <TouchableOpacity
          style={styles.compareBanner}
          onPress={() => router.push({ pathname: '/compare', params: { source: 'guest' } } as any)}
        >
          <View style={styles.compareTextCol}>
            <View style={styles.compareBadge}>
              <Text style={styles.compareBadgeText}>⚖️ Smart Comparison</Text>
            </View>
            <Text style={styles.compareTitle}>Compare Our Hotels</Text>
            <Text style={styles.compareSub}>
              Evaluate side-by-side amenities, room availability, and prices across all listed hotels or within one city.
            </Text>
          </View>
          <Text style={styles.compareArrow}>➔</Text>
        </TouchableOpacity>

        {/* Popular Destinations Carousel (cities that have hotels) */}
        {destinations.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>🌴 Popular Destinations</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.destCarousel}
          >
            {destinations.map((dest) => (
              <TouchableOpacity
                key={dest.name}
                style={styles.destCard}
                onPress={() => handleDestinationTap(dest.name)}
              >
                <Image
                  source={{ uri: getSafeImageUrl(dest.image) }}
                  style={styles.destImage}
                  resizeMode="cover"
                />
                <View style={styles.destOverlay}>
                  <Text style={styles.destName}>{dest.name}</Text>
                  <Text style={styles.destCount}>
                    {dest.hotelsCount} {dest.hotelsCount === 1 ? 'Hotel' : 'Hotels'}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
        )}

        {/* Quick Action Grid */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>✨ In-Stay & Travel Hub</Text>
          <View style={styles.grid}>
            <TouchableOpacity
              style={styles.gridCard}
              onPress={() => router.push({ pathname: '/browsehotel', params: { source: 'guest' } } as any)}
            >
              <View style={[styles.gridIconWrap, { backgroundColor: '#fce7f3' }]}>
                <Text style={styles.gridIcon}>🏨</Text>
              </View>
              <Text style={styles.gridTitle}>Browse Hotels</Text>
              <Text style={styles.gridSub}>All locations & resorts</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.gridCard}
              onPress={() => router.push('/chat')}
            >
              <View style={[styles.gridIconWrap, { backgroundColor: '#e0e7ff' }]}>
                <Text style={styles.gridIcon}>🤖</Text>
              </View>
              <Text style={styles.gridTitle}>AI Tour Guide</Text>
              <Text style={styles.gridSub}>ML Place Recommendations</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.gridCard}
              onPress={() => router.push('/menu')}
            >
              <View style={[styles.gridIconWrap, { backgroundColor: '#fef3c7' }]}>
                <Text style={styles.gridIcon}>🍽️</Text>
              </View>
              <Text style={styles.gridTitle}>Food & Dining</Text>
              <Text style={styles.gridSub}>Room delivery & menu</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.gridCard}
              onPress={() => router.push('/services')}
            >
              <View style={[styles.gridIconWrap, { backgroundColor: '#ccfbf1' }]}>
                <Text style={styles.gridIcon}>🛎️</Text>
              </View>
              <Text style={styles.gridTitle}>Guest Services</Text>
              <Text style={styles.gridSub}>Housekeeping & support</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.gridCard}
              onPress={() => router.push('/facilities' as any)}
            >
              <View style={[styles.gridIconWrap, { backgroundColor: '#dbeafe' }]}>
                <Text style={styles.gridIcon}>🏊</Text>
              </View>
              <Text style={styles.gridTitle}>Facilities</Text>
              <Text style={styles.gridSub}>Book pool, gym, spa & more</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  content: {
    padding: 16,
    paddingTop: 16,
    paddingBottom: 40,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  greeting: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0f172a',
  },
  subGreeting: {
    fontSize: 13,
    color: '#64748b',
    marginTop: 2,
  },
  profileBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingHorizontal: 14,
    marginBottom: 20,
  },
  searchIcon: {
    fontSize: 16,
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 12,
    fontSize: 14,
    color: '#0f172a',
  },
  searchBtn: {
    backgroundColor: '#0f766e',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  searchBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 12,
  },
  bookingSection: {
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  sectionBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0f766e',
    backgroundColor: '#f0fdfa',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  bookingCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#ccfbf1',
  },
  bookingHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  bookingHotel: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  bookingRoom: {
    fontSize: 12,
    color: '#0f766e',
    fontWeight: '600',
    marginTop: 2,
  },
  bookingStatusPill: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  bookingStatusText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803d',
  },
  bookingDatesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  bookingDates: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '600',
  },
  viewPassLink: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f766e',
  },
  compareBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0f172a',
    borderRadius: 16,
    padding: 16,
    marginBottom: 22,
  },
  compareTextCol: {
    flex: 1,
    marginRight: 12,
  },
  compareBadge: {
    backgroundColor: '#1e293b',
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 6,
  },
  compareBadgeText: {
    color: '#5eead4',
    fontSize: 11,
    fontWeight: '700',
  },
  compareTitle: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  compareSub: {
    color: '#94a3b8',
    fontSize: 11,
    lineHeight: 16,
  },
  compareArrow: {
    color: '#5eead4',
    fontSize: 20,
    fontWeight: '700',
  },
  section: {
    marginBottom: 22,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 12,
  },
  destCarousel: {
    gap: 12,
    paddingBottom: 4,
  },
  destCard: {
    width: 170,
    height: 190,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  destImage: {
    width: '100%',
    height: '100%',
  },
  destOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
  },
  destName: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  destTagline: {
    color: '#cbd5e1',
    fontSize: 10,
    marginTop: 1,
  },
  destCount: {
    color: '#5eead4',
    fontSize: 10,
    fontWeight: '700',
    marginTop: 3,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  gridCard: {
    width: (width - 44) / 2,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  gridIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  gridIcon: {
    fontSize: 20,
  },
  gridTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 2,
  },
  gridSub: {
    fontSize: 11,
    color: '#64748b',
  },
});
