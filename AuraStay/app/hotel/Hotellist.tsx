import { router } from 'expo-router';
import { collection, getDocs } from 'firebase/firestore';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { db, ensureSignedIn } from '../../firebase/firebase';

interface Hotel {
  id: string;
  name: string;
  adminName?: string;
  city: string;
  country: string;
  location?: string;
  category: string;
  hotelType?: string;
  totalRooms: number;
  availableRooms: number;
  minPrice: number;
  maxPrice: number;
  amenities: string[];
  image?: string;
  images?: string[];
  rating?: number;
  description?: string;
}

export default function HotelListScreen() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchHotels();
  }, []);

  const fetchHotels = async () => {
    try {
      setLoading(true);
      setError(null);
      console.log('🔍 Fetching hotels...');

      // Firestore rules reject reads from signed-out users
      await ensureSignedIn();
      const snapshot = await getDocs(collection(db, 'hotels'));
      console.log('Total docs:', snapshot.docs.length);

      if (snapshot.empty) {
        console.log('⚠️ No hotels found.');
        setHotels([]);
        setLoading(false);
        return;
      }

      const data: Hotel[] = snapshot.docs.map(doc => {
        const docData = doc.data();
        return {
          id: doc.id,
          name: docData.name || docData.adminName || 'Unnamed Hotel',
          adminName: docData.adminName || '',
          city: docData.city || '',
          country: docData.country || '',
          location: docData.location || `${docData.city || ''}, ${docData.country || ''}`.trim(),
          category: docData.category || docData.hotelType || 'Standard',
          hotelType: docData.hotelType || '',
          totalRooms: docData.totalRooms || 0,
          availableRooms: docData.availableRooms || 0,
          minPrice: docData.minPrice || 0,
          maxPrice: docData.maxPrice || 0,
          amenities: docData.amenities || [],
          image: docData.image || (docData.images && docData.images.length > 0 ? docData.images[0] : ''),
          images: docData.images || [],
          rating: docData.rating || 0,
          description: docData.description || '',
        };
      });

      setHotels(data);
      console.log('✅ Hotels loaded:', data.length);
    } catch (error: any) {
      console.error('❌ Fetch error:', error);
      setError(error.message || 'Failed to load hotels.');
    } finally {
      setLoading(false);
    }
  };

  // Search filter
  const filteredHotels = hotels.filter(
    (hotel) =>
      hotel.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      hotel.city?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      hotel.country?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // ✅ FIXED: Added "as any" to fix TypeScript error
  const openHotel = (id: string) => {
    router.push(`/hotel/${id}` as any);
  };

  // --- Loading State ---
  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#667eea" />
        <Text style={styles.loadingText}>Loading hotels...</Text>
      </View>
    );
  }

  // --- Error State ---
  if (error) {
    return (
      <View style={styles.centerContainer}>
        <Text style={styles.errorText}>❌ {error}</Text>
        <TouchableOpacity onPress={fetchHotels} style={styles.retryButton}>
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // --- Main Render ---
  return (
    <View style={styles.container}>
      <Text style={styles.title}>🏨 Mid-Range Hotels</Text>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search hotels..."
          placeholderTextColor="#999"
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
      </View>

      {filteredHotels.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyText}>
            {searchQuery.trim().length > 0
              ? 'No hotels match your search.'
              : 'No hotels found. Be the first to register!'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredHotels}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.card}
              onPress={() => openHotel(item.id)}
              activeOpacity={0.9}
            >
              <View style={styles.cardHeader}>
                <Text style={styles.name}>{item.name}</Text>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{item.category}</Text>
                </View>
              </View>

              <Text style={styles.location}>📍 {item.location || `${item.city}, ${item.country}`}</Text>

              {/* Price Range */}
              <View style={styles.priceContainer}>
                <Text style={styles.priceRange}>
                  Rs. {item.minPrice.toLocaleString()} - {item.maxPrice.toLocaleString()} / night
                </Text>
              </View>

              {item.amenities && item.amenities.length > 0 && (
                <>
                  <Text style={styles.amenitiesLabel}>✨ Amenities:</Text>
                  <View style={styles.amenitiesRow}>
                    {item.amenities.slice(0, 4).map((amenity, index) => (
                      <View key={index} style={styles.amenityChip}>
                        <Text style={styles.amenityText}>{amenity}</Text>
                      </View>
                    ))}
                    {item.amenities.length > 4 && (
                      <View style={styles.amenityChip}>
                        <Text style={styles.amenityText}>+{item.amenities.length - 4} more</Text>
                      </View>
                    )}
                  </View>
                </>
              )}

              <View style={styles.cardFooter}>
                <Text style={styles.rooms}>🛏 {item.availableRooms} / {item.totalRooms} rooms</Text>
                {item.rating && item.rating > 0 && (
                  <Text style={styles.rating}>⭐ {item.rating.toFixed(1)}</Text>
                )}
              </View>
            </TouchableOpacity>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 20,
    backgroundColor: '#f0f4f8',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: '#f0f4f8',
  },
  title: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#1e3c72',
    marginBottom: 10,
  },
  searchContainer: {
    marginBottom: 15,
  },
  searchInput: {
    backgroundColor: '#fff',
    borderRadius: 25,
    paddingHorizontal: 20,
    paddingVertical: 12,
    fontSize: 16,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  listContent: {
    paddingBottom: 20,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyText: {
    fontSize: 16,
    color: '#999',
    textAlign: 'center',
  },
  card: {
    padding: 15,
    backgroundColor: '#fff',
    borderRadius: 14,
    marginBottom: 14,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  name: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1a1a1a',
    flex: 1,
  },
  badge: {
    backgroundColor: '#e8f4fd',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginLeft: 8,
  },
  badgeText: {
    color: '#1e3c72',
    fontSize: 12,
    fontWeight: '600',
  },
  location: {
    color: '#555',
    fontSize: 14,
    marginBottom: 8,
  },
  priceContainer: {
    backgroundColor: '#f0f4ff',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    alignSelf: 'flex-start',
    marginBottom: 10,
  },
  priceRange: {
    fontSize: 15,
    fontWeight: '600',
    color: '#667eea',
  },
  amenitiesLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#333',
    marginBottom: 6,
  },
  amenitiesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  amenityChip: {
    backgroundColor: '#f0f4f8',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#d0dce8',
  },
  amenityText: {
    fontSize: 12,
    color: '#444',
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#eee',
    paddingTop: 10,
  },
  rooms: {
    color: '#1e3c72',
    fontWeight: '500',
    fontSize: 13,
  },
  rating: {
    color: '#f59e0b',
    fontWeight: '600',
    fontSize: 14,
  },
  loadingText: {
    marginTop: 10,
    fontSize: 16,
    color: '#666',
  },
  errorText: {
    fontSize: 16,
    color: 'red',
    textAlign: 'center',
    marginBottom: 20,
  },
  retryButton: {
    backgroundColor: '#667eea',
    paddingHorizontal: 30,
    paddingVertical: 12,
    borderRadius: 10,
  },
  retryButtonText: {
    color: '#fff',
    fontWeight: 'bold',
  },
});