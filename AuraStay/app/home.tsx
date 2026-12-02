import { router, useLocalSearchParams } from 'expo-router';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { auth, db, toMillis } from '../firebase/firebase';
import { getScannedStay, roomPassQrValue } from '../utils/currentStay';

const { width } = Dimensions.get('window');

interface BookingDetails {
  bookingDocId: string;
  bookingId: string;
  hotelName: string;
  roomType: string;
  roomNumber: string;
  checkIn: string;
  checkOut: string;
  guests: string | number;
  totalPrice: string;
  status: string;
  qrCode: string;
}

const ACTIVE_STATUSES = ['confirmed', 'checked_in', 'pending'];

export default function HomeScreen() {
  // bookingId is either the booking code (BK-…) or the Firestore doc id
  const params = useLocalSearchParams<{ bookingId?: string }>();

  const [booking, setBooking] = useState<BookingDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    // Always read the pass from Firestore: the requested booking (or a scanned
    // room pass), otherwise the signed-in guest's latest active booking,
    // otherwise their latest booking.
    let unsubBookings: (() => void) | undefined;
    let cancelled = false;
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      unsubBookings?.();
      unsubBookings = undefined;

      if (!user) {
        setBooking(null);
        setLoading(false);
        return;
      }

      const targetId = params.bookingId || (await getScannedStay())?.bookingDocId || '';
      if (cancelled) return;

      // Filter by user only and pick the latest locally: userId + orderBy(createdAt)
      // would need a composite index, and none are deployed.
      const q = query(collection(db, 'bookings'), where('userId', '==', user.uid));

      unsubBookings = onSnapshot(
        q,
        async (snapshot) => {
          const all = snapshot.docs
            .map((d) => ({ id: d.id, ...d.data() }) as any)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          let chosen: any = targetId && all.find((b) => b.bookingId === targetId || b.id === targetId);
          if (!chosen && targetId && !targetId.startsWith('BK-')) {
            // A scanned room pass can belong to a booking made on another phone
            try {
              const snap = await getDoc(doc(db, 'bookings', targetId));
              if (snap.exists()) chosen = { id: snap.id, ...snap.data() };
            } catch (e) {
              console.log('Could not load the scanned booking:', e);
            }
          }
          chosen =
            chosen ||
            all.find((b) => ACTIVE_STATUSES.includes(String(b.status || '').toLowerCase())) ||
            all[0];
          if (cancelled) return;

          setBooking(
            chosen
              ? {
                  bookingDocId: chosen.id,
                  bookingId: chosen.bookingId || chosen.id,
                  hotelName: chosen.hotelName || '',
                  roomType: chosen.roomType || '',
                  roomNumber: chosen.roomNumber || '',
                  checkIn: chosen.checkIn || '—',
                  checkOut: chosen.checkOut || '—',
                  guests: chosen.guests ?? '—',
                  totalPrice: chosen.totalPrice || '',
                  status: chosen.status || '',
                  // Older bookings stored a plain text code; every pass now uses the scannable format
                  qrCode: String(chosen.qrCode || '').startsWith('aurastay:stay:')
                    ? chosen.qrCode
                    : roomPassQrValue(chosen.id, chosen.bookingId || chosen.id),
                }
              : null
          );
          setLoadError('');
          setLoading(false);
        },
        (e) => {
          console.log('Room pass listener error:', e);
          setBooking(null);
          setLoadError('Could not load your booking. Please check your connection.');
          setLoading(false);
        }
      );
    });

    return () => {
      cancelled = true;
      unsubAuth();
      unsubBookings?.();
    };
  }, [params.bookingId]);

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.replace('/guesthome' as any)}>
          <Text style={styles.backButtonText}>←</Text>
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Digital Key & Pass</Text>
          <Text style={styles.headerSubtitle}>Contactless Room Access</Text>
        </View>
        <TouchableOpacity
          style={styles.profileIconBtn}
          onPress={() => router.push('/profile')}
        >
          <Text style={{ fontSize: 18 }}>👤</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        {loading ? (
          <ActivityIndicator size="large" color="#0f766e" style={{ marginTop: 40 }} />
        ) : (
          <>
            {booking ? (
            /* Booking Confirmed Hero Card */
            <View style={styles.passCard}>
              <View style={styles.passCardHeader}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.hotelTitle}>{booking.hotelName}</Text>
                  <Text style={styles.roomBadge}>
                    🚪 Room #{booking.roomNumber || '—'}{booking.roomType ? ` · ${booking.roomType}` : ''}
                  </Text>
                </View>
                {booking.status ? (
                  <View style={styles.statusPill}>
                    <Text style={styles.statusPillText}>✓ {booking.status}</Text>
                  </View>
                ) : null}
              </View>

              {/* QR Code Container */}
              <View style={styles.qrContainer}>
                <View style={styles.qrFrame}>
                  <QRCode value={booking.qrCode} size={170} color="#0f172a" backgroundColor="#ffffff" />
                </View>
                <Text style={styles.qrCodeLabel}>Booking Ref: {booking.bookingId}</Text>
                <Text style={styles.qrInstructions}>
                  Scan this code with &quot;Scan QR to access your room&quot; to open your room and its food
                  orders, guest services and facilities on any phone.
                </Text>
              </View>

              {/* Details Summary Table */}
              <View style={styles.detailsGrid}>
                <View style={styles.detailCol}>
                  <Text style={styles.detailLabel}>CHECK-IN</Text>
                  <Text style={styles.detailValue}>{booking.checkIn}</Text>
                </View>
                <View style={styles.detailCol}>
                  <Text style={styles.detailLabel}>CHECK-OUT</Text>
                  <Text style={styles.detailValue}>{booking.checkOut}</Text>
                </View>
                <View style={styles.detailCol}>
                  <Text style={styles.detailLabel}>GUESTS</Text>
                  <Text style={styles.detailValue}>{booking.guests}</Text>
                </View>
              </View>
            </View>
            ) : (
            /* No booking: no pass is shown until the guest has a real booking */
            <View style={styles.passCard}>
              <Text style={styles.hotelTitle}>No room pass yet</Text>
              <Text style={styles.qrInstructions}>
                {loadError || 'Your digital key and QR pass appear here after you book a room.'}
              </Text>
            </View>
            )}

            {/* Quick Action Grid */}
            <Text style={styles.sectionTitle}>In-Stay Services</Text>
            <View style={styles.actionGrid}>
              <TouchableOpacity
                style={styles.actionCard}
                onPress={() => router.push('/menu')}
              >
                <View style={[styles.actionIconWrap, { backgroundColor: '#fef3c7' }]}>
                  <Text style={styles.actionIcon}>🍽️</Text>
                </View>
                <Text style={styles.actionTitle}>Order Food</Text>
                <Text style={styles.actionSub}>Room & dining menu</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.actionCard}
                onPress={() => router.push('/services')}
              >
                <View style={[styles.actionIconWrap, { backgroundColor: '#ccfbf1' }]}>
                  <Text style={styles.actionIcon}>🛎️</Text>
                </View>
                <Text style={styles.actionTitle}>Guest Services</Text>
                <Text style={styles.actionSub}>Cleaning & repairs</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.actionCard}
                onPress={() => router.push('/facilities' as any)}
              >
                <View style={[styles.actionIconWrap, { backgroundColor: '#dbeafe' }]}>
                  <Text style={styles.actionIcon}>🏊</Text>
                </View>
                <Text style={styles.actionTitle}>Facilities</Text>
                <Text style={styles.actionSub}>Pool, gym, spa & more</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.actionCard}
                onPress={() => router.push('/chat')}
              >
                <View style={[styles.actionIconWrap, { backgroundColor: '#e0e7ff' }]}>
                  <Text style={styles.actionIcon}>🤖</Text>
                </View>
                <Text style={styles.actionTitle}>AI Tour Guide</Text>
                <Text style={styles.actionSub}>Place recommendations</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.actionCard}
                onPress={() => router.push('/browsehotel')}
              >
                <View style={[styles.actionIconWrap, { backgroundColor: '#fce7f3' }]}>
                  <Text style={styles.actionIcon}>🏨</Text>
                </View>
                <Text style={styles.actionTitle}>Browse Hotels</Text>
                <Text style={styles.actionSub}>Explore Sri Lanka</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>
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
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  backButtonText: {
    fontSize: 20,
    color: '#0f766e',
    fontWeight: '700',
  },
  headerCenter: {
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#64748b',
  },
  profileIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  passCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 20,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 10,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  passCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    paddingBottom: 14,
  },
  hotelTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 2,
  },
  roomBadge: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0f766e',
  },
  statusPill: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#15803d',
  },
  qrContainer: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  qrFrame: {
    padding: 12,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  qrCodeLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
    marginTop: 12,
  },
  qrInstructions: {
    fontSize: 11,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 4,
    maxWidth: 240,
  },
  detailsGrid: {
    flexDirection: 'row',
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 12,
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  detailCol: {
    alignItems: 'center',
    flex: 1,
  },
  detailLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94a3b8',
    marginBottom: 2,
  },
  detailValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 12,
  },
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  actionCard: {
    width: (width - 44) / 2,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  actionIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  actionIcon: {
    fontSize: 22,
  },
  actionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 2,
  },
  actionSub: {
    fontSize: 11,
    color: '#64748b',
  },
});