import { router } from 'expo-router';
import { collection, onSnapshot } from 'firebase/firestore';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { db, ensureSignedIn } from '../firebase/firebase';

interface FoodItem {
  id: string;
  name: string;
  category?: string;
  description?: string;
  foodType?: string;
  allergens?: string[];
  spice?: string;
  prepTime?: string;
  price: string | number;
  status?: string;
  image?: string;
}

interface CartItem extends FoodItem {
  quantity: number;
}

// Prices may be stored as text such as "Rs. 1,800", so keep only the number
const parsePrice = (value: unknown) => Number(String(value ?? '').replace(/[^0-9.]/g, '').replace(/^\.+|\.+$/g, '')) || 0;

// "Nuts", " nuts " and "NUTS" count as the same allergen
const allergenKey = (value: unknown) => String(value ?? '').trim().toLowerCase();

export default function MenuScreen() {
  // Only the dishes the hotel added in Admin > Menu Management
  const [foods, setFoods] = useState<FoodItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  // Allergens the guest wants to avoid (lowercase keys)
  const [avoidAllergens, setAvoidAllergens] = useState<string[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;

    const showError = (error: unknown) => {
      console.log('Firebase Menu Error:', error);
      setLoadError('Could not load the menu. Please check your connection.');
      setLoading(false);
    };

    // Firestore rules reject reads from signed-out users
    ensureSignedIn()
      .then(() => {
        if (cancelled) return;
        unsubscribe = onSnapshot(
          collection(db, 'menuItems'),
          (snapshot) => {
            const data: FoodItem[] = snapshot.docs
              .map((docSnap) => {
                const item = docSnap.data();
                return {
                  id: docSnap.id,
                  name: String(item.name || '').trim(),
                  category: item.category || '',
                  description: item.description || '',
                  foodType: item.foodType || '',
                  allergens: Array.isArray(item.allergens) ? item.allergens : [],
                  spice: item.spice || '',
                  prepTime: item.prepTime || '',
                  price: parsePrice(item.price),
                  status: item.status || 'Available',
                  image: typeof item.image === 'string' ? item.image : '',
                };
              })
              // A dish without a name or price cannot be ordered, so it is not listed
              .filter((item) => item.name && Number(item.price) > 0);
            setFoods(data);
            setLoadError('');
            setLoading(false);
          },
          showError
        );
      })
      .catch(showError);

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  // Build chips from the data so they match the categories set in the admin panel
  const categories = [
    'All',
    ...Array.from(new Set(foods.map((item) => item.category).filter((c): c is string => !!c))),
  ];

  // Allergen chips come from the dishes themselves (de-duplicated, A to Z)
  const allergenOptions = Array.from(
    new Map(
      foods
        .flatMap((item) => item.allergens ?? [])
        .map((a) => String(a).trim())
        .filter(Boolean)
        .map((label) => [allergenKey(label), label] as [string, string])
    ).entries()
  )
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const toggleAllergen = (key: string) =>
    setAvoidAllergens((current) =>
      current.includes(key) ? current.filter((k) => k !== key) : [...current, key]
    );

  const matchingFoods = foods.filter((item) => {
    const matchesCategory =
      selectedCategory === 'All' ||
      item.category?.toLowerCase() === selectedCategory.toLowerCase();
    const matchesSearch =
      item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.description?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  // Hide dishes that contain any allergen the guest wants to avoid
  const filteredFoods = matchingFoods.filter(
    (item) =>
      avoidAllergens.length === 0 ||
      !(item.allergens ?? []).some((a) => avoidAllergens.includes(allergenKey(a)))
  );
  const hiddenByAllergy = matchingFoods.length - filteredFoods.length;
  const cartCount = cart.reduce((total, item) => total + item.quantity, 0);
  const cartSubtotal = cart.reduce((total, item) => total + Number(item.price) * item.quantity, 0);

  const addToCart = (food: FoodItem) => {
    setCart((current) => {
      const existing = current.find((item) => item.id === food.id);
      if (existing) {
        return current.map((item) =>
          item.id === food.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [...current, { ...food, quantity: 1 }];
    });
  };

  const openCart = () => {
    if (cart.length === 0) return;
    router.push({ pathname: '/order', params: { cart: JSON.stringify(cart) } });
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Text style={styles.backButtonText}>←</Text>
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Hotel Dining & Menu</Text>
          <Text style={styles.headerSubtitle}>Fresh Gourmet In-Room & Table Dining</Text>
        </View>
        <TouchableOpacity
          style={styles.servicesBtn}
          onPress={() => router.push('/services')}
        >
          <Text style={styles.servicesBtnText}>Services 🛎️</Text>
        </TouchableOpacity>
      </View>

      {/* Search Input */}
      <View style={styles.searchSection}>
        <View style={styles.searchContainer}>
          <Text style={styles.searchIcon}>🔍</Text>
          <TextInput
            style={styles.searchInput}
            placeholder="Search curries, breakfast, drinks..."
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholderTextColor="#94a3b8"
          />
          {searchQuery ? (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Text style={styles.clearSearch}>✕</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Category Horizontal Filter */}
      <View style={{ height: 46 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryContainer}
        >
          {categories.map((cat) => (
            <TouchableOpacity
              key={cat}
              style={[
                styles.categoryChip,
                selectedCategory === cat && styles.categoryChipActive,
              ]}
              onPress={() => setSelectedCategory(cat)}
            >
              <Text
                style={[
                  styles.categoryText,
                  selectedCategory === cat && styles.categoryTextActive,
                ]}
              >
                {cat}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Allergy Filter: tap an allergen to hide dishes that contain it */}
      {allergenOptions.length > 0 && (
        <View style={styles.allergySection}>
          <View style={styles.allergyHeader}>
            <Text style={styles.allergyLabel}>🚫 Avoid allergens</Text>
            {avoidAllergens.length > 0 && (
              <TouchableOpacity onPress={() => setAvoidAllergens([])} hitSlop={8}>
                <Text style={styles.allergyClear}>Clear ({avoidAllergens.length})</Text>
              </TouchableOpacity>
            )}
          </View>
          <View style={{ height: 38 }}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.allergyChips}
            >
              {allergenOptions.map((opt) => {
                const active = avoidAllergens.includes(opt.key);
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.allergyChip, active && styles.allergyChipActive]}
                    onPress={() => toggleAllergen(opt.key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.allergyChipText, active && styles.allergyChipTextActive]}>
                      {active ? '✓ ' : ''}
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
          {avoidAllergens.length > 0 && (
            <Text style={styles.allergyNote}>
              Hiding {hiddenByAllergy} {hiddenByAllergy === 1 ? 'dish' : 'dishes'} with your selected
              allergens. Allergen details come from the menu list, so please confirm with our staff
              when ordering.
            </Text>
          )}
        </View>
      )}

      {cartCount > 0 && (
        <TouchableOpacity style={styles.cartSummary} onPress={openCart} activeOpacity={0.85}>
          <View>
            <Text style={styles.cartSummaryTitle}>
              Cart · {cartCount} {cartCount === 1 ? 'item' : 'items'}
            </Text>
            <Text style={styles.cartSummaryAmount}>Rs. {cartSubtotal.toLocaleString()}</Text>
          </View>
          <Text style={styles.cartSummaryAction}>Review & Confirm →</Text>
        </TouchableOpacity>
      )}

      {/* Foods List */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#0f766e" />
          <Text style={{ marginTop: 12, color: '#64748b' }}>Loading fresh dishes...</Text>
        </View>
      ) : filteredFoods.length === 0 ? (
        <View style={styles.center}>
          <Text style={{ fontSize: 44, marginBottom: 8 }}>🍽️</Text>
          <Text style={styles.noFoodsTitle}>
            {loadError ? 'Menu unavailable' : foods.length === 0 ? 'Menu not published yet' : 'No dishes found'}
          </Text>
          <Text style={styles.noFoodsSub}>
            {loadError ||
              (foods.length === 0
                ? 'The restaurant has not added any dishes yet.'
                : avoidAllergens.length > 0
                  ? 'Try removing an allergen filter or searching for something else'
                  : 'Try searching for something else')}
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredFoods}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => (
            <View style={styles.card}>
              {item.image && item.image.startsWith('http') ? (
                <Image source={{ uri: item.image }} style={styles.image} resizeMode="cover" />
              ) : (
                <View style={styles.placeholder}>
                  <Text style={{ fontSize: 36 }}>🍽️</Text>
                </View>
              )}

              <View style={styles.info}>
                <View style={styles.cardTopRow}>
                  <Text style={styles.categoryBadge}>{item.category}</Text>
                  {item.spice && (
                    <Text style={styles.spiceBadge}>
                      {item.spice === 'Spicy' || item.spice === 'Extra Hot'
                        ? `🌶 ${item.spice}`
                        : item.spice}
                    </Text>
                  )}
                </View>

                <Text style={styles.name}>{item.name}</Text>
                {item.description ? (
                  <Text style={styles.description} numberOfLines={2}>
                    {item.description}
                  </Text>
                ) : null}

                <View style={styles.metaRow}>
                  {item.prepTime ? <Text style={styles.prepTime}>⏱ {item.prepTime}</Text> : null}
                  {item.allergens && item.allergens.length > 0 ? (
                    <Text style={styles.allergens} numberOfLines={1}>
                      ⚠ {item.allergens.join(', ')}
                    </Text>
                  ) : null}
                </View>

                <View style={styles.cardFooter}>
                  <Text style={styles.price}>
                    Rs. {Number(item.price).toLocaleString()}
                  </Text>

                  {item.status === 'Out of Stock' ? (
                    <View style={[styles.orderButton, { backgroundColor: '#94a3b8' }]}>
                      <Text style={styles.orderText}>Out of stock</Text>
                    </View>
                  ) : (
                  <TouchableOpacity
                    style={styles.orderButton}
                    activeOpacity={0.8}
                    onPress={() => addToCart(item)}
                  >
                    <Text style={styles.orderText}>
                      {cart.find((cartItem) => cartItem.id === item.id)
                        ? `Add Another (${cart.find((cartItem) => cartItem.id === item.id)?.quantity})`
                        : 'Add to Cart 🛒'}
                    </Text>
                  </TouchableOpacity>
                  )}
                </View>
              </View>
            </View>
          )}
        />
      )}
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
    paddingHorizontal: 24,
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
    flex: 1,
    marginLeft: 12,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#64748b',
  },
  servicesBtn: {
    backgroundColor: '#f0fdfa',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#ccfbf1',
  },
  servicesBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f766e',
  },
  searchSection: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    backgroundColor: '#ffffff',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
  },
  searchIcon: {
    fontSize: 16,
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#0f172a',
  },
  clearSearch: {
    fontSize: 16,
    color: '#94a3b8',
    padding: 4,
  },
  categoryContainer: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    gap: 8,
  },
  categoryChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginRight: 8,
    justifyContent: 'center',
  },
  categoryChipActive: {
    backgroundColor: '#0f766e',
    borderColor: '#0f766e',
  },
  categoryText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  categoryTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  // Allergy filter
  allergySection: {
    paddingBottom: 4,
  },
  allergyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 4,
  },
  allergyLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  allergyClear: {
    fontSize: 12,
    fontWeight: '700',
    color: '#dc2626',
  },
  allergyChips: {
    paddingHorizontal: 16,
    paddingVertical: 4,
    gap: 8,
  },
  allergyChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    justifyContent: 'center',
  },
  allergyChipActive: {
    backgroundColor: '#fee2e2',
    borderColor: '#dc2626',
  },
  allergyChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  allergyChipTextActive: {
    color: '#b91c1c',
    fontWeight: '700',
  },
  allergyNote: {
    fontSize: 11,
    color: '#64748b',
    lineHeight: 15,
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  listContent: {
    padding: 16,
    paddingBottom: 30,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    overflow: 'hidden',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 6,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  image: {
    width: '100%',
    height: 150,
  },
  placeholder: {
    width: '100%',
    height: 120,
    backgroundColor: '#f0fdfa',
    justifyContent: 'center',
    alignItems: 'center',
  },
  info: {
    padding: 14,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  categoryBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0f766e',
    textTransform: 'uppercase',
  },
  spiceBadge: {
    fontSize: 11,
    fontWeight: '600',
    color: '#b45309',
    backgroundColor: '#fef3c7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  name: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 4,
  },
  description: {
    fontSize: 13,
    color: '#64748b',
    lineHeight: 18,
    marginBottom: 8,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  prepTime: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
  },
  allergens: {
    fontSize: 11,
    color: '#dc2626',
    flex: 1,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 10,
  },
  cartSummary: {
    marginHorizontal: 16,
    marginVertical: 10,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#0f766e',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cartSummaryTitle: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  cartSummaryAmount: {
    color: '#ccfbf1',
    fontSize: 12,
    marginTop: 2,
  },
  cartSummaryAction: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  price: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f766e',
  },
  orderButton: {
    backgroundColor: '#0f766e',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
  },
  orderText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  noFoodsTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
  },
  noFoodsSub: {
    fontSize: 13,
    color: '#64748b',
    marginTop: 2,
    textAlign: 'center',
  },
});