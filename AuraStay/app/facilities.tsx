import { router } from 'expo-router';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { auth, db, ensureSignedIn, toMillis } from '../firebase/firebase';
import { getCurrentStay } from '../utils/currentStay';
import { showAlert } from '../utils/alert';
import { reportWriteError } from '../utils/authErrors';
import {
  Facility,
  FacilityBookingError,
  createFacilityBooking,
  hourLabel,
  localDay,
  openingHoursLabel,
  validateFacilityBooking,
} from '../utils/facilities';

interface MyBooking {
  id: string;
  facilityName: string;
  date: string;
  startHour: number;
  endHour: number;
  partySize: number;
  status: string;
  createdAt?: any;
}

export default function FacilitiesScreen() {
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [date, setDate] = useState(() => localDay(0));
  const [startHour, setStartHour] = useState<number | null>(null);
  const [hours, setHours] = useState(1);
  const [partySize, setPartySize] = useState(1);
  const [guestName, setGuestName] = useState('');
  const [roomNumber, setRoomNumber] = useState('');
  // People booked per hour, tagged with the facility/day they belong to
  const [slotData, setSlotData] = useState<{ key: string; byHour: Record<number, number> }>({ key: '', byHour: {} });
  const [submitting, setSubmitting] = useState(false);

  const [userId, setUserId] = useState<string | null>(null);
  const [myBookings, setMyBookings] = useState<MyBooking[]>([]);

  const facility = facilities.find((f) => f.id === selectedId) || null;
  const slotKey = facility ? `${facility.id}_${date}` : '';
  // Counts from a previous facility/day never leak into the current one
  const bookedByHour = useMemo(() => (slotData.key === slotKey ? slotData.byHour : {}), [slotData, slotKey]);

  // Facilities are configured by staff; signed-out reads are rejected by the rules
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    ensureSignedIn()
      .then(() => {
        if (cancelled) return;
        unsubscribe = onSnapshot(
          collection(db, 'facilities'),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Facility, 'id'>) }))
              .filter((f) => f.active !== false)
              .sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0));
            setFacilities(list);
            setLoadError('');
            setLoading(false);
          },
          (e) => {
            console.log('Facilities listener error:', e);
            setLoadError('Could not load facilities. Please check your connection and try again.');
            setLoading(false);
          }
        );
      })
      .catch((e) => {
        console.log('Facilities sign-in error:', e);
        setLoadError(e?.message || 'Could not load facilities.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  // Profile name / room, and this guest's own bookings
  useEffect(() => {
    let unsubBookings: (() => void) | undefined;
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      unsubBookings?.();
      setUserId(user?.uid ?? null);
      if (!user) return;
      // Room (and name) from the guest's booking or scanned room pass
      const stay = await getCurrentStay(user.uid);
      if (stay?.roomNumber) setRoomNumber((prev) => prev || stay.roomNumber);
      if (stay?.guestName) setGuestName((prev) => prev || stay.guestName);
      try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (snap.exists()) {
          const data = snap.data();
          setGuestName((prev) => prev || data.name || data.fullName || user.displayName || '');
          if (data.roomNumber) setRoomNumber((prev) => prev || String(data.roomNumber));
        }
      } catch (e) {
        console.log('Error loading user profile:', e);
      }
      // Filter by guest only and sort locally (no composite index needed)
      unsubBookings = onSnapshot(
        query(collection(db, 'facilityBookings'), where('guestId', '==', user.uid)),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MyBooking, 'id'>) }));
          list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setMyBookings(list);
        },
        (e) => console.log('My facility bookings listener error:', e)
      );
    });
    return () => {
      unsubAuth();
      unsubBookings?.();
    };
  }, []);

  // People already booked per hour for the chosen facility and day
  useEffect(() => {
    if (!facility || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    let cancelled = false;
    getDocs(query(collection(db, 'facilitySlots'), where('facilityId', '==', facility.id), where('date', '==', date)))
      .then((snap) => {
        if (cancelled) return;
        const byHour: Record<number, number> = {};
        snap.docs.forEach((d) => {
          const s = d.data();
          byHour[s.hour] = Number(s.booked || 0);
        });
        setSlotData({ key: `${facility.id}_${date}`, byHour });
      })
      .catch((e) => console.log('Facility availability error:', e));
    return () => {
      cancelled = true;
    };
  }, [facility, date, submitting]);

  const startOptions = useMemo(() => {
    if (!facility) return [];
    const now = new Date();
    const options: { hour: number; left: number; past: boolean }[] = [];
    for (let h = facility.openHour; h < facility.closeHour; h++) {
      const past = validateFacilityBooking({ facility, date, startHour: h, hours: 1, partySize: 1 }, now) !== null;
      options.push({ hour: h, left: facility.capacity - (bookedByHour[h] || 0), past });
    }
    return options;
  }, [facility, date, bookedByHour]);

  const selectFacility = (f: Facility) => {
    setSelectedId(f.id);
    setStartHour(null);
    setHours(1);
    setPartySize(1);
  };

  const handleBook = async () => {
    if (!facility) return;
    if (startHour === null) {
      showAlert('Choose a time', 'Please pick a start time.');
      return;
    }
    if (!guestName.trim()) {
      showAlert('Missing name', 'Please enter the name for this booking.');
      return;
    }
    if (!roomNumber.trim()) {
      showAlert('Missing room', 'Please enter your room number.');
      return;
    }
    const invalid = validateFacilityBooking({ facility, date, startHour, hours, partySize });
    if (invalid) {
      showAlert('Cannot book', invalid);
      return;
    }

    setSubmitting(true);
    try {
      // Firestore rules reject writes from signed-out users
      const user = await ensureSignedIn();
      await createFacilityBooking(db, {
        facility,
        date,
        startHour,
        hours,
        partySize,
        guestId: user.uid,
        guestName: guestName.trim(),
        roomNumber: roomNumber.trim(),
      });
      setStartHour(null);
      showAlert(
        'Booking confirmed! ✅',
        `${facility.name}, ${date}, ${hourLabel(startHour)} – ${hourLabel(startHour + hours)} for ${partySize} ${facility.unit}.`
      );
    } catch (e: any) {
      if (e instanceof FacilityBookingError) {
        showAlert('Cannot book', e.message);
      } else {
        reportWriteError(e, 'Could not save your facility booking. Please try again.', '/facilities');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const maxHoursHere = facility && startHour !== null ? Math.min(facility.maxHours, facility.closeHour - startHour) : 1;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Text style={styles.backButtonText}>←</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Hotel Facilities</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {loading ? (
          <ActivityIndicator color="#0f766e" style={{ marginTop: 40 }} />
        ) : loadError ? (
          <Text style={styles.errorText}>{loadError}</Text>
        ) : facilities.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>Facility booking is not available yet</Text>
            <Text style={styles.muted}>The hotel has not set up its facilities. Please ask the Front Desk.</Text>
          </View>
        ) : (
          <>
            <Text style={styles.sectionTitle}>Choose a facility</Text>
            <View style={styles.facilityGrid}>
              {facilities.map((f) => (
                <TouchableOpacity
                  key={f.id}
                  style={[styles.facilityCard, selectedId === f.id && styles.facilityCardActive]}
                  onPress={() => selectFacility(f)}
                >
                  <Text style={styles.facilityIcon}>{f.icon}</Text>
                  <Text style={styles.facilityName}>{f.name}</Text>
                  <Text style={styles.muted}>{openingHoursLabel(f)}</Text>
                  <Text style={styles.muted}>Capacity {f.capacity} {f.unit}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {facility && (
              <View style={styles.formCard}>
                <Text style={styles.sectionTitle}>Book {facility.name}</Text>

                <Text style={styles.label}>Date</Text>
                <View style={styles.row}>
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    value={date}
                    onChangeText={(v) => {
                      setDate(v.trim());
                      setStartHour(null);
                    }}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor="#94a3b8"
                  />
                  {[0, 1].map((offset) => (
                    <TouchableOpacity
                      key={offset}
                      style={[styles.chip, date === localDay(offset) && styles.chipActive]}
                      onPress={() => {
                        setDate(localDay(offset));
                        setStartHour(null);
                      }}
                    >
                      <Text style={[styles.chipText, date === localDay(offset) && styles.chipTextActive]}>
                        {offset === 0 ? 'Today' : 'Tomorrow'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.label}>Start time</Text>
                <View style={styles.chipWrap}>
                  {startOptions.map((o) => {
                    const disabled = o.past || o.left <= 0;
                    return (
                      <TouchableOpacity
                        key={o.hour}
                        disabled={disabled}
                        style={[styles.chip, startHour === o.hour && styles.chipActive, disabled && styles.chipDisabled]}
                        onPress={() => {
                          setStartHour(o.hour);
                          setHours(1);
                        }}
                      >
                        <Text style={[styles.chipText, startHour === o.hour && styles.chipTextActive]}>
                          {hourLabel(o.hour)}
                        </Text>
                        <Text style={[styles.chipSub, startHour === o.hour && styles.chipTextActive]}>
                          {o.past ? 'past' : o.left <= 0 ? 'full' : `${o.left} left`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  {startOptions.every((o) => o.past) && (
                    <Text style={styles.muted}>No times left on this date. Please choose another day.</Text>
                  )}
                </View>

                {startHour !== null && (
                  <>
                    <Text style={styles.label}>Duration</Text>
                    <View style={styles.chipWrap}>
                      {Array.from({ length: maxHoursHere }, (_, i) => i + 1).map((h) => (
                        <TouchableOpacity
                          key={h}
                          style={[styles.chip, hours === h && styles.chipActive]}
                          onPress={() => setHours(h)}
                        >
                          <Text style={[styles.chipText, hours === h && styles.chipTextActive]}>
                            {h} hr{h > 1 ? 's' : ''}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                )}

                <Text style={styles.label}>Party size ({facility.unit})</Text>
                <View style={styles.row}>
                  <TouchableOpacity style={styles.stepBtn} onPress={() => setPartySize((p) => Math.max(1, p - 1))}>
                    <Text style={styles.stepText}>−</Text>
                  </TouchableOpacity>
                  <Text style={styles.partyValue}>{partySize}</Text>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => setPartySize((p) => Math.min(facility.capacity, p + 1))}
                  >
                    <Text style={styles.stepText}>+</Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.label}>Name</Text>
                <TextInput
                  style={styles.input}
                  value={guestName}
                  onChangeText={setGuestName}
                  placeholder="Name for the booking"
                  placeholderTextColor="#94a3b8"
                />
                <Text style={styles.label}>Room number</Text>
                <TextInput
                  style={styles.input}
                  value={roomNumber}
                  onChangeText={setRoomNumber}
                  placeholder="e.g. 101"
                  placeholderTextColor="#94a3b8"
                />

                <TouchableOpacity
                  style={[styles.confirmBtn, submitting && { opacity: 0.6 }]}
                  onPress={handleBook}
                  disabled={submitting}
                >
                  {submitting ? (
                    <ActivityIndicator color="#ffffff" />
                  ) : (
                    <Text style={styles.confirmText}>Confirm Facility Booking</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </>
        )}

        {userId && (
          <View style={{ marginTop: 24 }}>
            <Text style={styles.sectionTitle}>My facility bookings</Text>
            {myBookings.length === 0 ? (
              <Text style={styles.muted}>No facility bookings yet.</Text>
            ) : (
              myBookings.map((b) => (
                <View key={b.id} style={styles.bookingRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.bookingTitle}>{b.facilityName}</Text>
                    <Text style={styles.muted}>
                      {b.date} · {hourLabel(b.startHour)} – {hourLabel(b.endHour)} · {b.partySize}
                    </Text>
                  </View>
                  <Text style={[styles.status, b.status === 'Cancelled' && { color: '#b91c1c' }]}>{b.status}</Text>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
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
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonText: { fontSize: 20, color: '#0f766e' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  content: { padding: 16, paddingBottom: 40 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginBottom: 10 },
  muted: { fontSize: 12, color: '#64748b' },
  errorText: { color: '#b91c1c', marginTop: 24, textAlign: 'center' },
  emptyBox: { marginTop: 32, padding: 20, backgroundColor: '#ffffff', borderRadius: 14, alignItems: 'center', gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  facilityGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  facilityCard: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 2,
  },
  facilityCardActive: { borderColor: '#0f766e', backgroundColor: '#f0fdfa' },
  facilityIcon: { fontSize: 26 },
  facilityName: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  formCard: { marginTop: 18, backgroundColor: '#ffffff', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  label: { fontSize: 12, fontWeight: '600', color: '#334155', marginTop: 12, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
  },
  chipActive: { backgroundColor: '#0f766e', borderColor: '#0f766e' },
  chipDisabled: { opacity: 0.4 },
  chipText: { fontSize: 12, fontWeight: '600', color: '#0f172a' },
  chipSub: { fontSize: 10, color: '#64748b' },
  chipTextActive: { color: '#ffffff' },
  stepBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: 20, color: '#0f766e', fontWeight: '700' },
  partyValue: { fontSize: 18, fontWeight: '700', minWidth: 36, textAlign: 'center', color: '#0f172a' },
  confirmBtn: { marginTop: 18, backgroundColor: '#0f766e', borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  confirmText: { color: '#ffffff', fontWeight: '700', fontSize: 15 },
  bookingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  bookingTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  status: { fontSize: 12, fontWeight: '700', color: '#0f766e' },
});
