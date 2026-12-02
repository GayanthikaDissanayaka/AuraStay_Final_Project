import { router, useLocalSearchParams } from 'expo-router';
import { collection, getDocs } from 'firebase/firestore';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { db, ensureSignedIn } from '../firebase/firebase';
import { getSafeImageUrl } from '../utils/cloudinary';

export interface HotelItem {
  id: string;
  name: string;
  location: string;
  city: string;
  rating: number;
  minPrice: number;
  maxPrice: number;
  currency: string;
  image: string;
  images?: string[];
  amenities: string[];
  facilities?: string[];
  roomTypes?: string[];
  availableRooms?: number;
  totalRooms?: number;
  services?: string[];
  foodOptions?: string[];
  description?: string;
  checkInTime?: string;
  checkOutTime?: string;
  hotelType?: string;
}

// Local calendar day as "YYYY-MM-DD", the format bookedRooms uses
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const ACTIVE_STATUSES = ['Confirmed', 'confirmed', 'checked_in', 'pending', 'Pending'];

// Hotels are only ever compared with others in the same city
const hotelsIn = (loc: string, hotelList: HotelItem[]) =>
  hotelList.filter(
    (h) => h.city.toLowerCase() === loc.toLowerCase() || h.location.toLowerCase().includes(loc.toLowerCase())
  );

// Values a hotel has not entered are shown as a dash, never made up
const orDash = (value?: string | number | null) =>
  value === undefined || value === null || value === '' || value === 0 ? '—' : String(value);
const priceRange = (h: HotelItem) =>
  h.minPrice > 0
    ? `${h.currency}${h.minPrice.toLocaleString()}${h.maxPrice > h.minPrice ? ` - ${h.currency}${h.maxPrice.toLocaleString()}` : ''}`
    : '—';

export default function CompareScreen() {
  const params = useLocalSearchParams<{ initialHotelId?: string; location?: string; source?: string }>();
  const isBrowseOnly = params.source === 'browse';
  const initialHotelId = params.initialHotelId;
  const requestedLocation = params.location;
  const [allHotels, setAllHotels] = useState<HotelItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  // Why the requested hotel/city can't be compared (e.g. it is the only hotel in its city)
  const [notice, setNotice] = useState('');

  // Active Location Filter (Primary Constraint: compare hotels in SAME location)
  const [selectedLocation, setSelectedLocation] = useState<string>('');
  const [availableLocations, setAvailableLocations] = useState<string[]>([]);

  // Selected Hotels to Compare in current location
  const [hotelA, setHotelA] = useState<HotelItem | null>(null);
  const [hotelB, setHotelB] = useState<HotelItem | null>(null);

  // Modal for swapping hotel
  const [selectingSlot, setSelectingSlot] = useState<'A' | 'B' | null>(null);

  const setupComparisonForLocation = useCallback((loc: string, hotelList: HotelItem[], preselectedA?: HotelItem) => {
    const inLocation = loc ? hotelsIn(loc, hotelList) : [];

    if (inLocation.length >= 2) {
      const first = preselectedA && inLocation.some((h) => h.id === preselectedA.id) ? preselectedA : inLocation[0];
      setHotelA(first);
      setHotelB(inLocation.find((h) => h.id !== first.id) || null);
    } else {
      setHotelA(null);
      setHotelB(null);
    }
  }, []);

  const fetchHotelsFromFirestore = useCallback(async () => {
    try {
      setLoading(true);
      // Firestore rules reject reads from signed-out users
      await ensureSignedIn();
      const [snap, roomsSnap, bookedSnap] = await Promise.all([
        getDocs(collection(db, 'hotels')),
        getDocs(collection(db, 'hotelRooms')),
        getDocs(collection(db, 'bookedRooms')),
      ]);

      // Rooms each hotel listed in Admin > Hotel Management, and today's booked ones
      const today = localToday();
      const roomsByHotel = new Map<string, { number: string; type: string }[]>();
      roomsSnap.docs.forEach((d) => {
        const r = d.data();
        const list = roomsByHotel.get(r.hotelId) || [];
        list.push({ number: String(r.number), type: r.type || '' });
        roomsByHotel.set(r.hotelId, list);
      });
      const bookedToday = new Set(
        bookedSnap.docs
          .map((d) => d.data())
          .filter((b) => ACTIVE_STATUSES.includes(b.status) && b.checkIn <= today && today < b.checkOut)
          .map((b) => `${b.hotelId}_${b.roomNumber}`)
      );

      // Only real hotels, with only the details they actually entered
      const list: HotelItem[] = snap.docs.map((d) => {
        const data = d.data();
        const city = (data.city || data.location?.split(',')[0] || '').trim();
        const rooms = roomsByHotel.get(d.id) || [];
        return {
          id: d.id,
          name: data.name || 'Unnamed Hotel',
          location: data.location || city,
          city,
          rating: Number(data.rating) || 0,
          minPrice: Number(data.minPrice || data.price) || 0,
          maxPrice: Number(data.maxPrice) || 0,
          currency: 'Rs. ',
          image: getSafeImageUrl(data.image || (data.images && data.images[0])),
          images: data.images || [],
          amenities: Array.isArray(data.amenities) ? data.amenities : [],
          facilities: Array.isArray(data.facilities) ? data.facilities : [],
          roomTypes:
            rooms.length > 0
              ? Array.from(new Set(rooms.map((r) => r.type).filter(Boolean)))
              : Array.isArray(data.roomTypes) ? data.roomTypes : [],
          availableRooms:
            rooms.length > 0
              ? rooms.filter((r) => !bookedToday.has(`${d.id}_${r.number}`)).length
              : Number(data.availableRooms) || 0,
          totalRooms: rooms.length > 0 ? rooms.length : Number(data.totalRooms) || 0,
          services: Array.isArray(data.services) ? data.services : [],
          foodOptions: Array.isArray(data.foodOptions) ? data.foodOptions : [],
          description: data.description || '',
          checkInTime: data.checkInTime || '',
          checkOutTime: data.checkOutTime || '',
          hotelType: data.hotelType || data.category || '',
        };
      });

      setAllHotels(list);

      // Only cities with at least two hotels can be compared
      const locs = Array.from(new Set(list.map((h) => h.city))).filter(
        (c) => c && hotelsIn(c, list).length >= 2
      );
      setAvailableLocations(locs);

      // Start in the requested hotel's city; never fall back to a different city
      const initialA = initialHotelId ? list.find((h) => h.id === initialHotelId) : undefined;
      const wantedLoc = initialA?.city || requestedLocation || '';
      let initialLoc = '';
      if (wantedLoc) {
        if (hotelsIn(wantedLoc, list).length >= 2) {
          initialLoc = wantedLoc;
        } else {
          setNotice(
            initialA
              ? `${initialA.name} is the only hotel listed in ${wantedLoc} right now, so there is no other hotel to compare it with yet.`
              : `${wantedLoc} doesn't have two or more hotels listed yet, so there is nothing to compare.`
          );
        }
      } else if (locs.length > 0) {
        initialLoc = locs[0];
      }

      setSelectedLocation(initialLoc);
      setupComparisonForLocation(initialLoc, list, initialA);
    } catch (e) {
      console.log('Error fetching hotels for comparison:', e);
      setLoadError('Could not load hotels. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [initialHotelId, requestedLocation, setupComparisonForLocation]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) return fetchHotelsFromFirestore();
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [fetchHotelsFromFirestore]);

  const handleLocationChange = (loc: string) => {
    setNotice('');
    setSelectedLocation(loc);
    setupComparisonForLocation(loc, allHotels);
  };

  // Candidates for the slot being changed: hotels in the current filter, minus the other slot's hotel
  const otherSlotId = selectingSlot === 'A' ? hotelB?.id : hotelA?.id;
  const locationHotels = hotelsIn(selectedLocation, allHotels).filter((h) => h.id !== otherSlotId);

  const inPlace = ` in ${selectedLocation}`;

  const handleSelectHotel = (hotel: HotelItem) => {
    if (selectingSlot === 'A') {
      setHotelA(hotel);
    } else if (selectingSlot === 'B') {
      setHotelB(hotel);
    }
    setSelectingSlot(null);
  };

  const hasAmenity = (hotel: HotelItem | null, amenity: string) =>
    !!hotel?.amenities?.some((a) => a.toLowerCase() === amenity.toLowerCase());

  // Compare the amenities the two hotels actually list
  const amenitiesToCompare = Array.from(
    new Map(
      [...(hotelA?.amenities || []), ...(hotelB?.amenities || [])].map((a) => [a.toLowerCase(), a])
    ).values()
  );

  // Comparison insight, only from figures both hotels have entered
  const getComparisonInsight = () => {
    if (!hotelA || !hotelB || hotelA.id === hotelB.id) return null;
    const bothPriced = hotelA.minPrice > 0 && hotelB.minPrice > 0;

    if (bothPriced && hotelA.minPrice !== hotelB.minPrice) {
      const [cheaper, other] = hotelA.minPrice < hotelB.minPrice ? [hotelA, hotelB] : [hotelB, hotelA];
      const ratingNote =
        cheaper.rating > 0 && cheaper.rating >= other.rating ? ` with an equal or higher rating (${cheaper.rating.toFixed(1)}⭐)` : '';
      return `💡 Value Tip: ${cheaper.name} starts Rs. ${(other.minPrice - cheaper.minPrice).toLocaleString()} cheaper per night${ratingNote}${inPlace}.`;
    }
    const diff = (hotelB.amenities?.length || 0) - (hotelA.amenities?.length || 0);
    if (Math.abs(diff) > 2) {
      const more = diff > 0 ? hotelB : hotelA;
      return `✨ Amenity Advantage: ${more.name} lists ${Math.abs(diff)} more amenities for your stay${inPlace}.`;
    }
    return null;
  };

  const bestChoice = hotelA && hotelB ? (() => {
    const locationMatches = (hotel: HotelItem) =>
      `${hotel.city} ${hotel.location}`.toLowerCase().includes(selectedLocation.toLowerCase());
    const amenityMaximum = Math.max(hotelA.amenities.length, hotelB.amenities.length, 1);
    const priceMaximum = Math.max(hotelA.minPrice, hotelB.minPrice, 1);
    const score = (hotel: HotelItem) =>
      (hotel.minPrice > 0 ? (1 - hotel.minPrice / priceMaximum) * 0.3 : 0.15) +
      (hotel.rating > 0 ? Math.min(hotel.rating, 5) / 5 * 0.35 : 0.175) +
      (hotel.amenities.length / amenityMaximum) * 0.25 +
      (locationMatches(hotel) ? 0.1 : 0);
    const scoreA = score(hotelA);
    const scoreB = score(hotelB);
    const winner =
      scoreA === scoreB
        ? hotelA.rating !== hotelB.rating
          ? hotelA.rating > hotelB.rating ? hotelA : hotelB
          : hotelA.minPrice <= hotelB.minPrice ? hotelA : hotelB
        : scoreA > scoreB ? hotelA : hotelB;
    const other = winner.id === hotelA.id ? hotelB : hotelA;
    const reasons = [];
    if (winner.minPrice > 0 && other.minPrice > 0 && winner.minPrice !== other.minPrice) {
      reasons.push(
        winner.minPrice < other.minPrice
          ? `lower starting price by Rs. ${(other.minPrice - winner.minPrice).toLocaleString()} per night`
          : `higher price is balanced by its other advantages`
      );
    }
    if (winner.rating > other.rating) reasons.push(`higher guest rating (${winner.rating.toFixed(1)} vs ${other.rating.toFixed(1)})`);
    if (winner.amenities.length > other.amenities.length) {
      reasons.push(`${winner.amenities.length - other.amenities.length} more listed amenities`);
    }
    if (locationMatches(winner) && !locationMatches(other)) reasons.push(`a closer match to ${selectedLocation}`);
    else reasons.push(`matches your selected destination, ${selectedLocation}`);
    if (reasons.length === 1) {
      reasons.unshift("offers the strongest overall balance of price, rating and amenities");
    }
    return { hotel: winner, reason: reasons.slice(0, 3).join('; ') };
  })() : null;

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator size="large" color="#0f766e" />
        <Text style={{ marginTop: 12, color: '#64748b' }}>Loading hotels for comparison...</Text>
      </SafeAreaView>
    );
  }

  if (!hotelA || !hotelB) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={{ fontSize: 40, marginBottom: 8 }}>🏨</Text>
        <Text style={{ color: '#0f172a', fontWeight: '700', fontSize: 16 }}>Nothing to compare yet</Text>
        <Text style={{ marginTop: 6, color: '#64748b', textAlign: 'center', paddingHorizontal: 24 }}>
          {loadError ||
            notice ||
            'Hotels can only be compared with others in the same city, and no city has two or more hotels listed yet.'}
        </Text>
        {!loadError && availableLocations.length > 0 && (
          <View style={{ marginTop: 16, alignItems: 'center' }}>
            <Text style={styles.locationSectionTitle}>Cities you can compare:</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
              {availableLocations.map((loc) => (
                <TouchableOpacity key={loc} style={styles.locationChip} onPress={() => handleLocationChange(loc)}>
                  <Text style={styles.locationChipText}>📍 {loc}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
        <TouchableOpacity style={[styles.bookNowBtn, { marginTop: 16, paddingHorizontal: 20 }]} onPress={() => router.back()}>
          <Text style={styles.bookNowText}>Go Back</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Text style={styles.backButtonText}>←</Text>
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Hotel Comparison</Text>
          <Text style={styles.headerSubtitle}>Comparing hotels in {selectedLocation}</Text>
        </View>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {/* Same-Location Selector Tabs */}
        <View style={styles.locationSelectorSection}>
          <Text style={styles.locationSectionTitle}>📍 Compare hotels in the same destination:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.locationChipsRow}>
            {availableLocations.map((loc) => (
              <TouchableOpacity
                key={loc}
                style={[
                  styles.locationChip,
                  selectedLocation.toLowerCase() === loc.toLowerCase() && styles.locationChipActive,
                ]}
                onPress={() => handleLocationChange(loc)}
              >
                <Text
                  style={[
                    styles.locationChipText,
                    selectedLocation.toLowerCase() === loc.toLowerCase() && styles.locationChipTextActive,
                  ]}
                >
                  📍 {loc}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {bestChoice && <View style={styles.bestChoiceCard}>
          <Text style={styles.bestChoiceEyebrow}>RECOMMENDED · BEST CHOICE</Text>
          <Text style={styles.bestChoiceName}>{bestChoice.hotel.name}</Text>
          <Text style={styles.bestChoiceReason}>{bestChoice.reason}</Text>
        </View>}

        {/* AI / Value Comparison Insight Banner */}
        {getComparisonInsight() && (
          <View style={styles.insightBanner}>
            <Text style={styles.insightText}>{getComparisonInsight()}</Text>
          </View>
        )}

        {/* Side-by-side Hotel Cards */}
        <View style={styles.vsContainer}>
          {/* Hotel A */}
          <View style={styles.hotelColumn}>
            <TouchableOpacity style={styles.changeHotelBtn} onPress={() => setSelectingSlot('A')}>
              <Text style={styles.changeHotelText}>Change hotel ▾</Text>
            </TouchableOpacity>

            <Image source={{ uri: hotelA.image }} style={styles.hotelImage} resizeMode="cover" />
            <Text style={styles.hotelName} numberOfLines={2}>{hotelA.name}</Text>
            <Text style={styles.hotelLocation}>📍 {hotelA.location}</Text>

            <View style={styles.ratingBadge}>
              <Text style={styles.ratingStar}>★</Text>
              <Text style={styles.ratingText}>{hotelA.rating > 0 ? hotelA.rating.toFixed(1) : 'New'}</Text>
            </View>

            <Text style={styles.priceText}>
              {hotelA.minPrice > 0 ? `${hotelA.currency}${hotelA.minPrice.toLocaleString()}` : 'Price —'}
              <Text style={styles.priceSub}> / nt</Text>
            </Text>

            <View style={styles.availableRoomsBadge}>
              <Text style={styles.availableRoomsText}>🟢 {hotelA.availableRooms ?? 0} rooms available</Text>
            </View>

            <TouchableOpacity
              style={styles.bookNowBtn}
              onPress={() =>
                router.push({
                  pathname: '/hotel/[id]',
                  params: { id: hotelA.id, ...(params.source ? { source: params.source } : {}) },
                })
              }
            >
              <Text style={styles.bookNowText}>{isBrowseOnly ? 'View Details' : 'View / Book'}</Text>
            </TouchableOpacity>
          </View>

          {/* VS Divider */}
          <View style={styles.vsDivider}>
            <View style={styles.vsCircle}>
              <Text style={styles.vsText}>VS</Text>
            </View>
          </View>

          {/* Hotel B */}
          <View style={styles.hotelColumn}>
            <TouchableOpacity style={styles.changeHotelBtn} onPress={() => setSelectingSlot('B')}>
              <Text style={styles.changeHotelText}>Change hotel ▾</Text>
            </TouchableOpacity>

            <Image source={{ uri: hotelB.image }} style={styles.hotelImage} resizeMode="cover" />
            <Text style={styles.hotelName} numberOfLines={2}>{hotelB.name}</Text>
            <Text style={styles.hotelLocation}>📍 {hotelB.location}</Text>

            <View style={styles.ratingBadge}>
              <Text style={styles.ratingStar}>★</Text>
              <Text style={styles.ratingText}>{hotelB.rating > 0 ? hotelB.rating.toFixed(1) : 'New'}</Text>
            </View>

            <Text style={styles.priceText}>
              {hotelB.minPrice > 0 ? `${hotelB.currency}${hotelB.minPrice.toLocaleString()}` : 'Price —'}
              <Text style={styles.priceSub}> / nt</Text>
            </Text>

            <View style={styles.availableRoomsBadge}>
              <Text style={styles.availableRoomsText}>🟢 {hotelB.availableRooms ?? 0} rooms available</Text>
            </View>

            <TouchableOpacity
              style={[styles.bookNowBtn, styles.bookNowBtnAlt]}
              onPress={() =>
                router.push({
                  pathname: '/hotel/[id]',
                  params: { id: hotelB.id, ...(params.source ? { source: params.source } : {}) },
                })
              }
            >
              <Text style={styles.bookNowText}>{isBrowseOnly ? 'View Details' : 'View / Book'}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Pricing & Key Metrics Comparison Table */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>💰 Pricing & Room Details</Text>
          <View style={styles.tableCard}>
            <View style={styles.tableRow}>
              <Text style={styles.tableValueLeft}>{priceRange(hotelA)}</Text>
              <Text style={styles.tableLabel}>Price Range</Text>
              <Text style={styles.tableValueRight}>{priceRange(hotelB)}</Text>
            </View>

            <View style={[styles.tableRow, styles.tableRowAlt]}>
              <Text style={styles.tableValueLeft}>{orDash(hotelA.hotelType)}</Text>
              <Text style={styles.tableLabel}>Hotel Type</Text>
              <Text style={styles.tableValueRight}>{orDash(hotelB.hotelType)}</Text>
            </View>

            <View style={styles.tableRow}>
              <Text style={styles.tableValueLeft}>{hotelA.totalRooms ? `${hotelA.availableRooms ?? 0} of ${hotelA.totalRooms}` : '—'}</Text>
              <Text style={styles.tableLabel}>Available Rooms</Text>
              <Text style={styles.tableValueRight}>{hotelB.totalRooms ? `${hotelB.availableRooms ?? 0} of ${hotelB.totalRooms}` : '—'}</Text>
            </View>

            <View style={[styles.tableRow, styles.tableRowAlt]}>
              <Text style={styles.tableValueLeft}>{orDash(hotelA.roomTypes?.join(', '))}</Text>
              <Text style={styles.tableLabel}>Room Types</Text>
              <Text style={styles.tableValueRight}>{orDash(hotelB.roomTypes?.join(', '))}</Text>
            </View>

            <View style={styles.tableRow}>
              <Text style={styles.tableValueLeft}>{orDash(hotelA.checkInTime)} / {orDash(hotelA.checkOutTime)}</Text>
              <Text style={styles.tableLabel}>Check In / Out</Text>
              <Text style={styles.tableValueRight}>{orDash(hotelB.checkInTime)} / {orDash(hotelB.checkOutTime)}</Text>
            </View>
          </View>
        </View>

        {/* Amenities Comparison */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>✨ Amenities & Facilities</Text>
          <View style={styles.tableCard}>
            {amenitiesToCompare.length === 0 && (
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Neither hotel has listed amenities yet.</Text>
              </View>
            )}
            {amenitiesToCompare.map((amenity, index) => {
              const hasA = hasAmenity(hotelA, amenity);
              const hasB = hasAmenity(hotelB, amenity);

              return (
                <View key={amenity} style={[styles.tableRow, index % 2 === 1 && styles.tableRowAlt]}>
                  <View style={styles.checkWrap}>
                    <Text style={hasA ? styles.checkYes : styles.checkNo}>{hasA ? '✓ Included' : '✕ No'}</Text>
                  </View>

                  <View style={styles.amenityLabelWrap}>
                    <Text style={styles.amenityName} numberOfLines={1}>{amenity}</Text>
                  </View>

                  <View style={styles.checkWrap}>
                    <Text style={hasB ? styles.checkYes : styles.checkNo}>{hasB ? '✓ Included' : '✕ No'}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      </ScrollView>

      {/* Hotel Selection Modal — hotels from the current filter */}
      <Modal
        visible={selectingSlot !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectingSlot(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                Select Hotel{inPlace} (Slot {selectingSlot})
              </Text>
              <TouchableOpacity onPress={() => setSelectingSlot(null)}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 380 }}>
              {locationHotels.map((h) => (
                <TouchableOpacity
                  key={h.id}
                  style={styles.modalHotelItem}
                  onPress={() => handleSelectHotel(h)}
                >
                  <Image source={{ uri: h.image }} style={styles.modalHotelThumb} />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={styles.modalHotelName}>{h.name}</Text>
                    <Text style={styles.modalHotelCity}>📍 {h.location}</Text>
                    <Text style={styles.modalHotelPrice}>
                      {h.rating > 0 ? `★ ${h.rating.toFixed(1)}` : 'New'}
                      {h.minPrice > 0 ? ` · From ${h.currency}${h.minPrice.toLocaleString()}/night` : ''}
                      {h.totalRooms ? ` · ${h.availableRooms ?? 0} rms left` : ''}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  backButtonText: {
    fontSize: 22,
    color: '#0f766e',
    fontWeight: '700',
  },
  headerCenter: {
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#0f766e',
    fontWeight: '600',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  locationSelectorSection: {
    marginBottom: 14,
  },
  locationSectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 8,
  },
  locationChipsRow: {
    gap: 8,
    paddingBottom: 4,
  },
  locationChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    marginRight: 6,
  },
  locationChipActive: {
    backgroundColor: '#0f766e',
    borderColor: '#0f766e',
  },
  locationChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  locationChipTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  insightBanner: {
    backgroundColor: '#f0fdfa',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#ccfbf1',
  },
  insightText: {
    fontSize: 13,
    color: '#0f766e',
    fontWeight: '600',
    lineHeight: 18,
  },
  bestChoiceCard: {
    marginHorizontal: 16,
    marginTop: 16,
    padding: 16,
    borderRadius: 16,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#86efac',
  },
  bestChoiceEyebrow: {
    color: '#047857',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  bestChoiceName: {
    marginTop: 5,
    color: '#064e3b',
    fontSize: 18,
    fontWeight: '800',
  },
  bestChoiceReason: {
    marginTop: 4,
    color: '#166534',
    fontSize: 13,
    lineHeight: 19,
  },
  vsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'stretch',
    marginBottom: 20,
  },
  hotelColumn: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 4,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  changeHotelBtn: {
    backgroundColor: '#f0fdfa',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    marginBottom: 8,
    alignSelf: 'stretch',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#ccfbf1',
  },
  changeHotelText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#0f766e',
  },
  hotelImage: {
    width: '100%',
    height: 95,
    borderRadius: 10,
    marginBottom: 8,
  },
  hotelName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'center',
    minHeight: 36,
  },
  hotelLocation: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
    textAlign: 'center',
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    backgroundColor: '#fef3c7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  ratingStar: {
    color: '#f59e0b',
    fontSize: 12,
    marginRight: 3,
  },
  ratingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#b45309',
  },
  priceText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f766e',
    marginTop: 6,
  },
  priceSub: {
    fontSize: 10,
    fontWeight: '400',
    color: '#64748b',
  },
  availableRoomsBadge: {
    marginTop: 4,
    backgroundColor: '#f0fdf4',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  availableRoomsText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#166534',
  },
  bookNowBtn: {
    backgroundColor: '#0f766e',
    width: '100%',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 10,
  },
  bookNowBtnAlt: {
    backgroundColor: '#0369a1',
  },
  bookNowText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  vsDivider: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  vsCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#0f172a',
    justifyContent: 'center',
    alignItems: 'center',
  },
  vsText: {
    color: '#ffffff',
    fontWeight: '800',
    fontSize: 11,
  },
  section: {
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 10,
  },
  tableCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 8,
  },
  tableRowAlt: {
    backgroundColor: '#f8fafc',
  },
  tableValueLeft: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#0f172a',
    textAlign: 'center',
  },
  tableLabel: {
    width: 95,
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
    textAlign: 'center',
  },
  tableValueRight: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#0f172a',
    textAlign: 'center',
  },
  amenityLabelWrap: {
    width: 140,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  amenityName: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },
  checkWrap: {
    flex: 1,
    alignItems: 'center',
  },
  checkYes: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  checkNo: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94a3b8',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  modalClose: {
    fontSize: 20,
    color: '#94a3b8',
    fontWeight: '700',
    padding: 4,
  },
  modalHotelItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  modalHotelThumb: {
    width: 55,
    height: 55,
    borderRadius: 8,
  },
  modalHotelName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  modalHotelCity: {
    fontSize: 11,
    color: '#64748b',
  },
  modalHotelPrice: {
    fontSize: 11,
    color: '#0f766e',
    fontWeight: '600',
    marginTop: 2,
  },
});
