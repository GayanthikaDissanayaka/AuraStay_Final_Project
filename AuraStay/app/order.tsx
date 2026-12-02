import { router, useLocalSearchParams } from 'expo-router';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { auth, db, ensureSignedIn } from '../firebase/firebase';
import { showAlert } from '../utils/alert';
import { reportWriteError } from '../utils/authErrors';
import { getCurrentStay } from '../utils/currentStay';

export default function OrderScreen() {
  const params = useLocalSearchParams<{
    foodId?: string;
    foodName?: string;
    price?: string;
    image?: string;
    category?: string;
    description?: string;
    spice?: string;
    prepTime?: string;
    cart?: string;
  }>();

  const cartItems = useMemo(() => {
    if (params.cart) {
      try {
        const parsed: unknown = JSON.parse(params.cart);
        if (!Array.isArray(parsed)) return [];
        return parsed
          .map((item) => ({
            foodId: String(item.id || item.foodId || ''),
            foodName: String(item.name || item.foodName || ''),
            unitPrice: Number(item.price ?? item.unitPrice) || 0,
            quantity: Math.max(1, Number(item.quantity) || 1),
            image: String(item.image || ''),
            category: String(item.category || ''),
            description: String(item.description || ''),
            spice: String(item.spice || 'Normal'),
            prepTime: String(item.prepTime || ''),
          }))
          .filter((item) => item.foodId && item.foodName && item.unitPrice > 0);
      } catch (error) {
        console.error('Could not read the order cart:', error);
        return [];
      }
    }

    const unitPrice = Number(params.price) || 0;
    if (!params.foodId || !params.foodName || unitPrice <= 0) return [];
    return [{
      foodId: params.foodId,
      foodName: params.foodName,
      unitPrice,
      quantity: 1,
      image: params.image || '',
      category: params.category || '',
      description: params.description || '',
      spice: params.spice || 'Normal',
      prepTime: params.prepTime || '',
    }];
  }, [params.cart, params.category, params.description, params.foodId, params.foodName, params.image, params.prepTime, params.price, params.spice]);

  const itemCount = cartItems.reduce((total, item) => total + item.quantity, 0);
  const subtotal = cartItems.reduce((total, item) => total + item.unitPrice * item.quantity, 0);
  const unitPrice = cartItems[0]?.unitPrice || 0;
  const foodLabel = cartItems.map((item) => `${item.quantity}x ${item.foodName}`).join(', ');
  // Filled from the guest's current booking, otherwise typed in by the guest
  const [roomNumber, setRoomNumber] = useState('');
  const [guestHotelId, setGuestHotelId] = useState('');
  const [deliveryType, setDeliveryType] = useState<'room' | 'table'>('room');
  const [selectedSpice, setSelectedSpice] = useState(params.spice || 'Normal');
  const [specialNotes, setSpecialNotes] = useState('');
  const [guestName, setGuestName] = useState('Guest');
  const [submitting, setSubmitting] = useState(false);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [liveOrderStatus, setLiveOrderStatus] = useState<string>('Pending');
  const previousOrderStatus = useRef<{ orderId: string; status: string } | null>(null);

  // Load guest profile
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (user) {
        // Room (and name) from the guest's booking or scanned room pass
        const stay = await getCurrentStay(user.uid);
        if (stay?.hotelId) setGuestHotelId(stay.hotelId);
        if (stay?.roomNumber) setRoomNumber((current) => current || stay.roomNumber);
        if (stay?.guestName) setGuestName(stay.guestName);
        try {
          const userSnap = await getDoc(doc(db, 'users', user.uid));
          if (userSnap.exists()) {
            const data = userSnap.data();
            setGuestName(data.name || data.fullName || user.displayName || 'Guest');
          }
        } catch (e) {
          console.log('Error loading user profile:', e);
        }
      }
    });
    return unsub;
  }, []);

  // Listen to active order status changes in real-time
  useEffect(() => {
    if (!activeOrderId) return;
    const unsub = onSnapshot(doc(db, 'restaurantOrders', activeOrderId), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data.status) {
          const status = String(data.status);
          const normalizedStatus = status.trim().toLowerCase();
          const isComplete = ['delivered', 'served', 'completed', 'done'].includes(normalizedStatus);
          const previous = previousOrderStatus.current;

          setLiveOrderStatus(status);
          if (
            isComplete &&
            previous?.orderId === activeOrderId &&
            !['delivered', 'served', 'completed', 'done'].includes(previous.status)
          ) {
            showAlert(
              'Your order is complete! 🎉',
              `${foodLabel || 'Your order'} has been delivered. Enjoy your meal!`
            );
          } else if (
            normalizedStatus === 'ready' &&
            previous?.orderId === activeOrderId &&
            previous.status !== 'ready'
          ) {
            showAlert(
              'Your food is ready! 🍽️',
              `${foodLabel || 'Your order'} is ready. Please enjoy your meal.`
            );
          }
          previousOrderStatus.current = { orderId: activeOrderId, status: normalizedStatus };
        }
      }
    }, (error) => {
      console.log('Order status listener error:', error);
    });
    return unsub;
  }, [activeOrderId, foodLabel]);

  const serviceCharge = Math.round(subtotal * 0.1);
  const totalAmount = subtotal + serviceCharge;

  const handlePlaceOrder = async () => {
    if (cartItems.length === 0 || unitPrice <= 0) {
      showAlert('Not Available', 'Please choose a dish from the menu.');
      return;
    }
    if (!roomNumber.trim()) {
      showAlert('Required', `Please enter your ${deliveryType === 'room' ? 'Room' : 'Table'} number.`);
      return;
    }

    setSubmitting(true);
    try {
      // Firestore rules reject writes from signed-out users
      const user = await ensureSignedIn();
      const orderPayload = {
        foodId: cartItems[0].foodId,
        foodName: cartItems[0].foodName,
        item: foodLabel,
        items: cartItems.map((item) => ({
          foodId: item.foodId,
          name: item.foodName,
          qty: item.quantity,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
        })),
        unitPrice,
        quantity: itemCount,
        subtotal,
        serviceCharge,
        totalAmount,
        price: totalAmount,
        spiceLevel: selectedSpice,
        table: `${deliveryType === 'room' ? 'Room' : 'Table'} ${roomNumber.trim()}`,
        deliveryType,
        roomNumber: roomNumber.trim(),
        specialNotes: specialNotes.trim(),
        guestName,
        hotelId: guestHotelId,
        guestId: user.uid,
        // Lands in the "New Orders" lane of Admin > Order Management
        status: 'Pending',
        createdAt: serverTimestamp(),
      };

      // The kitchen and table teams consume these notifications in real time.
      const orderRef = doc(collection(db, 'restaurantOrders'));
      const batch = writeBatch(db);
      batch.set(orderRef, orderPayload);
      batch.set(doc(collection(db, 'orders')), { ...orderPayload, orderId: orderRef.id });
      batch.set(doc(collection(db, 'notifications')), {
        audience: 'kitchen',
        type: 'new_order',
        orderId: orderRef.id,
        text: `New order ${foodLabel} for ${deliveryType === 'room' ? 'Room' : 'Table'} ${roomNumber.trim()}.`,
        createdAt: serverTimestamp(),
      });
      if (deliveryType === 'table') {
        batch.set(doc(collection(db, 'notifications')), {
          audience: 'table_management',
          type: 'table_order',
          orderId: orderRef.id,
          text: `New table order ${foodLabel} for Table ${roomNumber.trim()}.`,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();

      setActiveOrderId(orderRef.id);
      setLiveOrderStatus('Pending');
      setSubmitting(false);
      showAlert(
        'Order Placed! 🍽️',
        `Your order for ${foodLabel} has been sent to the kitchen for ${deliveryType === 'room' ? 'Room' : 'Table'} ${roomNumber}.`
      );
    } catch (e: any) {
      setSubmitting(false);
      reportWriteError(e, 'Unable to place order right now. Please try again.', '/order');
    }
  };

  const getStepActive = (step: string) => {
    const current = liveOrderStatus.toLowerCase();
    if (step === 'received') return true;
    if (step === 'preparing' && (current === 'preparing' || current === 'ready' || current === 'served' || current === 'delivered')) return true;
    if (step === 'ready' && (current === 'ready' || current === 'served' || current === 'delivered')) return true;
    if (step === 'delivered' && (current === 'served' || current === 'delivered')) return true;
    return false;
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Text style={styles.backButtonText}>←</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Order Food & Drinks</Text>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.content}
        >
          {/* Active Order Live Tracker */}
          {activeOrderId && (
            <View style={styles.trackerCard}>
              <View style={styles.trackerHeader}>
                <Text style={styles.trackerTitle}>Live Order Tracker</Text>
                <View style={styles.trackerStatusBadge}>
                  <Text style={styles.trackerStatusText}>{liveOrderStatus}</Text>
                </View>
              </View>

              <View style={styles.trackerSteps}>
                {[
                  { key: 'received', label: 'Received', icon: '📝' },
                  { key: 'preparing', label: 'Kitchen', icon: '👨‍🍳' },
                  { key: 'ready', label: 'Ready', icon: '🔔' },
                  { key: 'delivered', label: 'Delivered', icon: '🚀' },
                ].map((step, idx) => {
                  const active = getStepActive(step.key);
                  return (
                    <View key={step.key} style={styles.trackerStepItem}>
                      <View
                        style={[
                          styles.trackerIconCircle,
                          active && styles.trackerIconCircleActive,
                        ]}
                      >
                        <Text style={{ fontSize: 14 }}>{step.icon}</Text>
                      </View>
                      <Text
                        style={[
                          styles.trackerStepLabel,
                          active && styles.trackerStepLabelActive,
                        ]}
                      >
                        {step.label}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {/* Review the complete cart before sending one order */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionLabel}>Your Cart ({itemCount} items)</Text>
            {cartItems.map((item) => (
              <View key={item.foodId} style={styles.cartItemRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cartItemName}>{item.foodName}</Text>
                  <Text style={styles.foodMeta}>
                    {item.quantity} × Rs. {item.unitPrice.toLocaleString()}
                  </Text>
                </View>
                <Text style={styles.foodPrice}>
                  Rs. {(item.quantity * item.unitPrice).toLocaleString()}
                </Text>
              </View>
            ))}
          </View>

          {/* Delivery Destination */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionLabel}>Delivery Destination</Text>
            <View style={styles.destinationToggle}>
              <TouchableOpacity
                style={[
                  styles.destOption,
                  deliveryType === 'room' && styles.destOptionActive,
                ]}
                onPress={() => setDeliveryType('room')}
              >
                <Text
                  style={[
                    styles.destOptionText,
                    deliveryType === 'room' && styles.destOptionTextActive,
                  ]}
                >
                  🚪 Room Delivery
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.destOption,
                  deliveryType === 'table' && styles.destOptionActive,
                ]}
                onPress={() => setDeliveryType('table')}
              >
                <Text
                  style={[
                    styles.destOptionText,
                    deliveryType === 'table' && styles.destOptionTextActive,
                  ]}
                >
                  🪑 Restaurant Table
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>
                {deliveryType === 'room' ? 'Room Number *' : 'Table Number *'}
              </Text>
              <TextInput
                style={styles.textInput}
                value={roomNumber}
                onChangeText={setRoomNumber}
                placeholder={deliveryType === 'room' ? 'e.g. 101' : 'e.g. Table 5'}
                keyboardType="default"
              />
            </View>
          </View>

          {/* Spice Level Preference */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionLabel}>Spice Level Preference</Text>
            <View style={styles.spiceRow}>
              {['Mild', 'Normal', 'Spicy', 'Extra Hot'].map((spice) => (
                <TouchableOpacity
                  key={spice}
                  style={[
                    styles.spiceChip,
                    selectedSpice === spice && styles.spiceChipActive,
                  ]}
                  onPress={() => setSelectedSpice(spice)}
                >
                  <Text
                    style={[
                      styles.spiceChipText,
                      selectedSpice === spice && styles.spiceChipTextActive,
                    ]}
                  >
                    {spice === 'Spicy' || spice === 'Extra Hot' ? `🌶 ${spice}` : spice}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Special Instructions */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionLabel}>Special Cooking / Allergy Notes</Text>
            <TextInput
              style={[styles.textInput, styles.textArea]}
              value={specialNotes}
              onChangeText={setSpecialNotes}
              placeholder="e.g. Less oil, extra cutlery, allergy to peanuts..."
              multiline
              numberOfLines={2}
            />
          </View>

          {/* Bill Breakdown */}
          <View style={styles.billCard}>
            <Text style={styles.billTitle}>Bill Summary</Text>
            <View style={styles.billRow}>
              <Text style={styles.billLabel}>
                Items Subtotal ({itemCount} items)
              </Text>
              <Text style={styles.billValue}>Rs. {subtotal.toLocaleString()}</Text>
            </View>
            <View style={styles.billRow}>
              <Text style={styles.billLabel}>Service Charge & Tax (10%)</Text>
              <Text style={styles.billValue}>Rs. {serviceCharge.toLocaleString()}</Text>
            </View>
            <View style={[styles.billRow, styles.billRowTotal]}>
              <Text style={styles.billTotalLabel}>Total Amount</Text>
              <Text style={styles.billTotalValue}>Rs. {totalAmount.toLocaleString()}</Text>
            </View>
          </View>

          {/* Confirm Button */}
          <TouchableOpacity
            style={[styles.placeOrderBtn, submitting && { opacity: 0.7 }]}
            onPress={handlePlaceOrder}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.placeOrderText}>
                Confirm & Send Order • Rs. {totalAmount.toLocaleString()}
              </Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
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
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  trackerCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#0f766e30',
  },
  trackerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  trackerTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  trackerStatusBadge: {
    backgroundColor: '#ccfbf1',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  trackerStatusText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f766e',
  },
  trackerSteps: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  trackerStepItem: {
    alignItems: 'center',
    flex: 1,
  },
  trackerIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  trackerIconCircleActive: {
    backgroundColor: '#ccfbf1',
    borderWidth: 2,
    borderColor: '#0f766e',
  },
  trackerStepLabel: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '600',
  },
  trackerStepLabelActive: {
    color: '#0f766e',
    fontWeight: '700',
  },
  foodCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 16,
  },
  foodImage: {
    width: '100%',
    height: 180,
  },
  foodPlaceholder: {
    width: '100%',
    height: 140,
    backgroundColor: '#f0fdfa',
    justifyContent: 'center',
    alignItems: 'center',
  },
  foodDetails: {
    padding: 16,
  },
  foodCategory: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f766e',
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  foodName: {
    fontSize: 20,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 4,
  },
  foodDescription: {
    fontSize: 13,
    color: '#64748b',
    lineHeight: 18,
    marginBottom: 10,
  },
  foodMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 10,
  },
  foodMeta: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: '500',
  },
  foodPrice: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f766e',
  },
  cartItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    gap: 12,
  },
  cartItemName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  sectionCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sectionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 12,
  },
  quantityRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  qtyBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  qtyBtnDisabled: {
    opacity: 0.4,
  },
  qtyBtnText: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0f766e',
  },
  qtyNumber: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
    marginHorizontal: 18,
  },
  qtySubtotal: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f766e',
  },
  destinationToggle: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  destOption: {
    flex: 1,
    paddingVertical: 10,
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
  },
  destOptionActive: {
    backgroundColor: '#0f766e',
    borderColor: '#0f766e',
  },
  destOptionText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  destOptionTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  inputGroup: {
    marginTop: 4,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 6,
  },
  textInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0f172a',
  },
  textArea: {
    height: 60,
    textAlignVertical: 'top',
  },
  spiceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  spiceChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  spiceChipActive: {
    backgroundColor: '#0f766e',
    borderColor: '#0f766e',
  },
  spiceChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  spiceChipTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  billCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  billTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 12,
  },
  billRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  billRowTotal: {
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 10,
    marginTop: 6,
  },
  billLabel: {
    fontSize: 13,
    color: '#64748b',
  },
  billValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0f172a',
  },
  billTotalLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  billTotalValue: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f766e',
  },
  placeOrderBtn: {
    backgroundColor: '#0f766e',
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
  },
  placeOrderText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
});