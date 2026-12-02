import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { collection, getDocs } from 'firebase/firestore';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Brand } from '../constants/brand';
import { auth, db, ensureSignedIn } from '../firebase/firebase';
import { showAlert } from '../utils/alert';

// Local room type + defaults (same prices as the booking screen creates),
// so this screen does not depend on utils/Seedrooms
interface RoomOption {
  id: string;
  hotelId: string;
  number: string;
  type: string;
  pricePerNight: number;
  capacity: number;
  features: string[];
}

const buildDefaultRooms = (hotelId: string, basePrice: number): RoomOption[] => [
  { id: `${hotelId}_101`, hotelId, number: '101', type: 'Standard', pricePerNight: basePrice, capacity: 2, features: [] },
  { id: `${hotelId}_201`, hotelId, number: '201', type: 'Deluxe', pricePerNight: Math.round(basePrice * 1.5), capacity: 3, features: [] },
  { id: `${hotelId}_301`, hotelId, number: '301', type: 'Suite', pricePerNight: Math.round(basePrice * 2), capacity: 4, features: [] },
];

const FALLBACK_IMAGE = 'https://images.unsplash.com/photo-1566073771259-6a8506099945?w=500';

// Facilities shown on a card before "+N more"
const FACILITY_PREVIEW = 4;

interface Hotel {
  id: string;
  name: string;
  location: string;
  price: number;
  minPrice?: number;
  maxPrice?: number;
  rating: number;
  image: string;
  description: string;
  amenities?: string[];
  city?: string;
  country?: string;
  images?: string[];
  currency: string;
}

interface ServiceItem {
  id: string;
  title: string;
  icon: string;
}

// --- Image Carousel Component ---
function HotelImageCarousel({ images }: { images: string[] }) {
  const [activeIndex, setActiveIndex] = useState(0);
  // Measure the card rather than assuming the window width
  const [slideWidth, setSlideWidth] = useState(0);

  const displayImages = images && images.length > 0 ? images : [FALLBACK_IMAGE];

  const handleScroll = (event: any) => {
    if (!slideWidth) return;
    const slide = Math.round(event.nativeEvent.contentOffset.x / slideWidth);
    if (slide !== activeIndex) setActiveIndex(slide);
  };

  return (
    <View style={styles.carousel} onLayout={(e) => setSlideWidth(e.nativeEvent.layout.width)}>
      {slideWidth > 0 && (
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          nestedScrollEnabled
          directionalLockEnabled
        >
          {displayImages.map((uri, index) => (
            <Image key={index} source={{ uri }} style={[styles.hotelImage, { width: slideWidth }]} />
          ))}
        </ScrollView>
      )}
      {displayImages.length > 1 && (
        <View style={styles.dotsContainer}>
          {displayImages.map((_, index) => (
            <View
              key={index}
              style={[styles.dot, index === activeIndex ? styles.dotActive : styles.dotInactive]}
            />
          ))}
        </View>
      )}
    </View>
  );
}

export default function BrowseHotelScreen() {
  const insets = useSafeAreaInsets();
  // Guest home passes ?q= from its search box and ?location= from destination tiles
  const params = useLocalSearchParams<{ q?: string; location?: string; source?: string }>();
  const discoverySource = params.source === 'guest' ? 'guest' : 'browse';
  const browseMode = discoverySource === 'browse';

  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [roomsByHotel, setRoomsByHotel] = useState<Record<string, RoomOption[]>>({});
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState(params.q || params.location || '');
  // Only one card is expanded at a time to keep the list short
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Rooms are read-only here. Failures never block the hotel list.
  const loadRooms = async () => {
    try {
      const snap = await getDocs(collection(db, 'hotelRooms'));
      const grouped: Record<string, RoomOption[]> = {};
      snap.docs.forEach((d) => {
        const r = d.data();
        const hotelId = String(r.hotelId || '');
        const type = String(r.type || r.roomType || '');
        const pricePerNight = Number(r.pricePerNight ?? r.price ?? r.rate) || 0;
        if (!hotelId || !type || pricePerNight <= 0) return;
        if (!grouped[hotelId]) grouped[hotelId] = [];
        grouped[hotelId].push({
          id: d.id,
          hotelId,
          number: String(r.number || r.roomNumber || ''),
          type,
          pricePerNight,
          capacity: Number(r.capacity) || 0,
          features: Array.isArray(r.features)
            ? r.features
            : Array.isArray(r.amenities)
              ? r.amenities
              : [],
        });
      });
      setRoomsByHotel(grouped);
    } catch (e: any) {
      console.log('Could not load rooms for browsing:', e?.code || e);
    }
  };

  // Services the hotel offers (serviceCatalog), titles only
  const loadServices = async () => {
    try {
      const snap = await getDocs(collection(db, 'serviceCatalog'));
      const list: ServiceItem[] = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) }))
        .map((s) => ({ ...s, title: s.title || s.name || s.serviceName }))
        .filter((s) => s.title && s.active !== false && s.isActive !== false)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((s) => ({ id: s.id, title: String(s.title), icon: s.icon || '' }));
      setServices(list);
    } catch (e: any) {
      console.log('Could not load services for browsing:', e?.code || e);
    }
  };

  const fetchHotels = async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      console.log('🔍 Fetching hotels...');

      // Try to sign in (anonymous) first. If that is not allowed, still try the
      // read: it works when your rules allow public reads on `hotels`.
      try {
        await ensureSignedIn();
      } catch (signInError: any) {
        console.log('Anonymous sign-in skipped:', signInError?.code || signInError);
      }

      const hotelSnapshot = await getDocs(collection(db, 'hotels'));
      setError(null);

      if (hotelSnapshot.empty) {
        console.log('⚠️ No hotels found in Firestore.');
        setHotels([]);
        return;
      }

      console.log(`✅ Found ${hotelSnapshot.size} hotels.`);

      const hotelList: Hotel[] = hotelSnapshot.docs.map((doc) => {
        const data = doc.data();

        // Compute a representative price (use minPrice if available, else fallback)
        const minPrice = Number(data.minPrice) || 0;
        const maxPrice = Number(data.maxPrice) || 0;
        const price = maxPrice > 0 ? (minPrice + maxPrice) / 2 : minPrice;

        // Get primary image: use 'image' field, or first from 'images' array, or fallback
        let image = data.image || '';
        if (!image && data.images && data.images.length > 0) {
          image = data.images[0];
        }
        if (!image) {
          image = FALLBACK_IMAGE;
        }

        // Build location string
        const location =
          data.location || `${data.city || ''}, ${data.country || ''}`.trim() || 'Unknown location';

        return {
          id: doc.id,
          name: data.name || 'Unnamed Hotel',
          location: location,
          price: price,
          minPrice: minPrice,
          maxPrice: maxPrice,
          rating: Number(data.rating) || 0,
          image: image,
          description: data.description || 'No description available.',
          amenities: data.amenities || [],
          city: data.city || '',
          country: data.country || '',
          images: data.images || [],
          currency: data.currency || 'LKR',
        };
      });

      setHotels(hotelList);
      console.log('✅ Hotels loaded:', hotelList.length);

      // Extra read-only info for public browsing (never blocks the hotel list)
      if (browseMode) {
        void loadRooms();
        void loadServices();
      }
    } catch (error: any) {
      console.error('❌ Error fetching hotels:', error);
      setError(error.message || 'Failed to load hotels.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) fetchHotels();
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Search filter
  const search = searchQuery.trim().toLowerCase();
  const filteredHotels = hotels.filter(
    (hotel) =>
      hotel.name?.toLowerCase().includes(search) ||
      hotel.location?.toLowerCase().includes(search) ||
      hotel.city?.toLowerCase().includes(search)
  );

  const handleHotelPress = (hotel: Hotel) => {
    router.push({
      pathname: '/hotel/[id]',
      params: { id: hotel.id, source: discoverySource },
    } as any);
  };

  const handleBookNow = async (hotel: Hotel) => {
    await auth.authStateReady();
    if (!auth.currentUser || auth.currentUser.isAnonymous) {
      showAlert('Registration required', 'Register for the app before booking hotels.');
      return;
    }

    router.push({
      pathname: '/booking',
      params: {
        hotelId: hotel.id,
        hotelName: hotel.name,
        price: String(hotel.minPrice || hotel.price || ''),
        image: hotel.image,
        location: hotel.location,
      },
    } as any);
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/landing');
    }
  };

  // Room types with their lowest nightly price. Hotels with no saved rooms yet
  // show the same defaults the booking screen would create.
  const roomTypesFor = (hotel: Hotel) => {
    const rooms = roomsByHotel[hotel.id] ?? buildDefaultRooms(hotel.id, hotel.minPrice || 5000);
    const byType: Record<string, { type: string; from: number; count: number }> = {};
    rooms.forEach((r) => {
      const entry = byType[r.type];
      if (!entry) {
        byType[r.type] = { type: r.type, from: r.pricePerNight, count: 1 };
      } else {
        entry.from = Math.min(entry.from, r.pricePerNight);
        entry.count += 1;
      }
    });
    return Object.values(byType);
  };

  const renderHotelCard = ({ item }: { item: Hotel }) => {
    const roomTypes = browseMode ? roomTypesFor(item) : [];
    const amenities = item.amenities ?? [];
    const expanded = expandedId === item.id;
    const toggleExpanded = () => setExpandedId(expanded ? null : item.id);

    // Public browsing: short preview, expandable. Guest view: first 3 as before.
    const visibleAmenities = browseMode
      ? expanded
        ? amenities
        : amenities.slice(0, FACILITY_PREVIEW)
      : amenities.slice(0, 3);
    const hiddenCount = amenities.length - visibleAmenities.length;

    return (
      <View style={styles.hotelCard}>
        {/* Carousel is NOT inside a TouchableOpacity, so swipe gestures are free */}
        <View>
          <HotelImageCarousel
            images={item.images && item.images.length > 0 ? item.images : [item.image]}
          />
          <View style={styles.ratingPill} pointerEvents="none">
            <Ionicons name="star" size={12} color={Brand.star} />
            <Text style={styles.ratingText}>{item.rating > 0 ? item.rating.toFixed(1) : 'New'}</Text>
          </View>
        </View>

        {/* Info area is tappable on its own, separate from the carousel's touch zone */}
        <View style={styles.hotelInfo}>
          <Text style={styles.hotelName} numberOfLines={1}>
            {item.name}
          </Text>
          <View style={styles.locationRow}>
            <Ionicons name="location-outline" size={14} color={Brand.muted} />
            <Text style={styles.hotelLocation} numberOfLines={1}>
              {item.location}
            </Text>
          </View>

          {/* Facilities */}
          {amenities.length > 0 && (
            <>
              {browseMode && <Text style={styles.sectionLabel}>Facilities</Text>}
              <View style={[styles.amenities, browseMode && styles.amenitiesTight]}>
                {visibleAmenities.map((amenity, index) => (
                  <View key={`${amenity}-${index}`} style={styles.amenityChip}>
                    <Text style={styles.amenityText}>{amenity}</Text>
                  </View>
                ))}
                {browseMode && hiddenCount > 0 && (
                  <TouchableOpacity style={styles.moreChip} onPress={toggleExpanded} activeOpacity={0.7}>
                    <Text style={styles.moreChipText}>+{hiddenCount} more</Text>
                  </TouchableOpacity>
                )}
                {browseMode && expanded && amenities.length > FACILITY_PREVIEW && (
                  <TouchableOpacity style={styles.moreChip} onPress={toggleExpanded} activeOpacity={0.7}>
                    <Text style={styles.moreChipText}>Show less</Text>
                  </TouchableOpacity>
                )}
                {!browseMode && hiddenCount > 0 && (
                  <View style={styles.amenityChip}>
                    <Text style={styles.amenityText}>+{hiddenCount}</Text>
                  </View>
                )}
              </View>
            </>
          )}

          {/* Rooms: one swipeable row instead of a tall wrapped list */}
          {browseMode && roomTypes.length > 0 && (
            <>
              <Text style={styles.sectionLabel}>Rooms</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                nestedScrollEnabled
                style={styles.roomScroll}
                contentContainerStyle={styles.roomRow}
              >
                {roomTypes.map((rt) => (
                  <View key={rt.type} style={styles.roomChip}>
                    <Text style={styles.roomChipType}>
                      {rt.type} · {rt.count} {rt.count === 1 ? 'room' : 'rooms'}
                    </Text>
                    <Text style={styles.roomChipPrice}>From Rs. {rt.from.toLocaleString()}</Text>
                  </View>
                ))}
              </ScrollView>
            </>
          )}

          <Text style={styles.hotelDescription} numberOfLines={expanded ? undefined : 2}>
            {item.description}
          </Text>

          <View style={styles.cardFooter}>
            <View>
              <Text style={styles.priceLabel}>From</Text>
              <Text style={styles.hotelPrice}>
                Rs. {Math.round(item.minPrice || item.price).toLocaleString()}
                <Text style={styles.perNight}> / night</Text>
              </Text>
            </View>

            <TouchableOpacity
              style={styles.detailsButton}
              onPress={() => handleHotelPress(item)}
              activeOpacity={0.8}
            >
              <Text style={styles.detailsButtonText}>View Details</Text>
              <Ionicons name="arrow-forward" size={16} color={Brand.primaryDark} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.bookNowButton}
              onPress={() => void handleBookNow(item)}
              activeOpacity={0.8}
            >
              <Text style={styles.bookNowButtonText}>Book Now</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  };

  // Hotel services: one swipeable row at the top of the list (public browsing only)
  const renderServicesHeader = () => {
    if (!browseMode || services.length === 0) return null;
    return (
      <View style={styles.servicesCard}>
        <Text style={styles.servicesTitle}>Hotel Services</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          nestedScrollEnabled
          contentContainerStyle={styles.servicesRow}
        >
          {services.map((s) => (
            <View key={s.id} style={styles.serviceChip}>
              <Text style={styles.serviceChipText}>
                {s.icon ? `${s.icon} ` : ''}
                {s.title}
              </Text>
            </View>
          ))}
        </ScrollView>
      </View>
    );
  };

  const renderBody = () => {
    if (loading) {
      return (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={Brand.primary} />
          <Text style={styles.stateText}>Loading hotels...</Text>
        </View>
      );
    }

    if (error) {
      return (
        <View style={styles.centerContainer}>
          <Ionicons name="cloud-offline-outline" size={44} color={Brand.subtle} />
          <Text style={styles.stateTitle}>Could not load hotels</Text>
          <Text style={styles.stateText}>{error}</Text>
          <TouchableOpacity
            onPress={() => {
              setLoading(true);
              setError(null);
              fetchHotels();
            }}
            style={styles.stateButton}
          >
            <Text style={styles.stateButtonText}>Try again</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (filteredHotels.length === 0) {
      return (
        <View style={styles.centerContainer}>
          <Ionicons name="bed-outline" size={44} color={Brand.subtle} />
          <Text style={styles.stateTitle}>
            {search ? 'No hotels match your search' : 'No hotels available yet'}
          </Text>
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} style={styles.stateButton}>
              <Text style={styles.stateButtonText}>Clear search</Text>
            </TouchableOpacity>
          )}
        </View>
      );
    }

    return (
      <FlatList
        data={filteredHotels}
        renderItem={renderHotelCard}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={renderServicesHeader}
        contentContainerStyle={[styles.listContainer, { paddingBottom: insets.bottom + 24 }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchHotels(true)}
            tintColor={Brand.primary}
            colors={[Brand.primary]}
          />
        }
      />
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      <LinearGradient
        colors={[Brand.primaryDeep, Brand.primary]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: insets.top + 12 }]}
      >
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={handleBack} style={styles.iconButton} accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={20} color={Brand.surface} />
          </TouchableOpacity>
          <View style={styles.headerText}>
            <Text style={styles.headerTitle}>Discover Hotels</Text>
            <Text style={styles.headerSubtitle}>
              {loading
                ? 'Finding stays for you...'
                : `${filteredHotels.length} ${filteredHotels.length === 1 ? 'stay' : 'stays'} available`}
            </Text>
          </View>
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={Brand.muted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search hotel, city or location"
            placeholderTextColor={Brand.subtle}
            value={searchQuery}
            onChangeText={setSearchQuery}
            returnKeyType="search"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8} accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={18} color={Brand.subtle} />
            </TouchableOpacity>
          )}
        </View>
      </LinearGradient>

      {renderBody()}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Brand.canvas,
  },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
  },
  headerTitle: {
    color: Brand.surface,
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  headerSubtitle: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 13,
    marginTop: 2,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Brand.surface,
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 13,
    fontSize: 15,
    color: Brand.ink,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    gap: 8,
  },
  stateTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Brand.ink,
    textAlign: 'center',
    marginTop: 4,
  },
  stateText: {
    fontSize: 14,
    color: Brand.muted,
    textAlign: 'center',
  },
  stateButton: {
    marginTop: 12,
    backgroundColor: Brand.primaryDark,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  stateButtonText: {
    color: Brand.accentSoft,
    fontWeight: '700',
  },
  listContainer: {
    padding: 16,
    gap: 16,
  },
  // Hotel services strip
  servicesCard: {
    backgroundColor: Brand.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: Brand.border,
  },
  servicesTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: Brand.ink,
    marginBottom: 10,
  },
  servicesRow: {
    gap: 6,
    paddingRight: 4,
  },
  serviceChip: {
    backgroundColor: '#F0FDFA',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  serviceChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: Brand.primary,
  },
  hotelCard: {
    backgroundColor: Brand.surface,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Brand.border,
    shadowColor: Brand.ink,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
  },
  carousel: {
    height: 210,
    backgroundColor: Brand.border,
  },
  hotelImage: {
    height: 210,
  },
  dotsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    position: 'absolute',
    bottom: 10,
    left: 0,
    right: 0,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginHorizontal: 3,
  },
  dotActive: {
    backgroundColor: Brand.surface,
  },
  dotInactive: {
    backgroundColor: 'rgba(255,255,255,0.5)',
  },
  ratingPill: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.95)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  ratingText: {
    fontSize: 12,
    fontWeight: '700',
    color: Brand.ink,
  },
  hotelInfo: {
    padding: 16,
  },
  hotelName: {
    fontSize: 18,
    fontWeight: '800',
    color: Brand.ink,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  hotelLocation: {
    flex: 1,
    fontSize: 13,
    color: Brand.muted,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: Brand.ink,
    marginTop: 12,
  },
  amenities: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 12,
  },
  amenitiesTight: {
    marginTop: 8,
  },
  amenityChip: {
    backgroundColor: '#F0FDFA',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  amenityText: {
    fontSize: 11,
    fontWeight: '600',
    color: Brand.primary,
  },
  moreChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Brand.primary,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  moreChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: Brand.primary,
  },
  roomScroll: {
    marginTop: 8,
  },
  roomRow: {
    gap: 8,
    paddingRight: 4,
  },
  roomChip: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Brand.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  roomChipType: {
    fontSize: 12,
    fontWeight: '700',
    color: Brand.ink,
  },
  roomChipPrice: {
    fontSize: 11,
    color: Brand.muted,
    marginTop: 1,
  },
  hotelDescription: {
    marginTop: 10,
    color: Brand.muted,
    fontSize: 13,
    lineHeight: 19,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  priceLabel: {
    fontSize: 11,
    color: Brand.subtle,
    fontWeight: '600',
  },
  hotelPrice: {
    fontSize: 18,
    fontWeight: '800',
    color: Brand.primaryDark,
    marginTop: 1,
  },
  perNight: {
    fontSize: 12,
    fontWeight: '500',
    color: Brand.muted,
  },
  detailsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Brand.primaryDark,
  },
  bookNowButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: Brand.primaryDark,
  },
  bookNowButtonText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 13,
  },
  detailsButtonText: {
    color: Brand.primaryDark,
    fontWeight: '700',
    fontSize: 13,
  },
});