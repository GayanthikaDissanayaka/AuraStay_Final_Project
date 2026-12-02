import { router, useLocalSearchParams } from 'expo-router';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import { getSafeImageUrl } from '../utils/cloudinary';
import { roomPassQrValue } from '../utils/currentStay';
import {
  getBookedRoomNumbers,
  isRoomBookedStatus,
  normalizeRoomNumber,
  seedRoomsForHotel,
  type RoomOption,
} from '../utils/Seedrooms';

// Local calendar day as "YYYY-MM-DD" (toISOString would shift to UTC)
const localDay = (offsetDays = 0): string => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const isValidDay = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(value).getTime());

export default function BookingScreen() {
  const params = useLocalSearchParams<{
    hotelId?: string;
    hotelName?: string;
    price?: string;
    image?: string;
    location?: string;
  }>();

  // Booking is always opened from a real hotel (hotel details / browse)
  const hotelId = params.hotelId || '';
  const hotelName = params.hotelName || '';
  const hotelLocation = params.location || '';
  const hotelFromPrice = parseFloat(params.price || '') || 0;
  const hotelImage = getSafeImageUrl(params.image);
  const loginRedirect = `/booking?hotelId=${encodeURIComponent(hotelId)}&hotelName=${encodeURIComponent(hotelName)}&price=${encodeURIComponent(String(hotelFromPrice))}&image=${encodeURIComponent(hotelImage)}&location=${encodeURIComponent(hotelLocation)}`;

  // Form states
  const [checkIn, setCheckIn] = useState(() => localDay(0));
  const [checkOut, setCheckOut] = useState(() => localDay(1));
  const [guestsCount] = useState(2);
  const [roomType, setRoomType] = useState<string>('');
  const [selectedRoomNumber, setSelectedRoomNumber] = useState<string>('');

  // The hotel's real rooms from Firestore (hotelRooms)
  const [hotelRooms, setHotelRooms] = useState<RoomOption[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(Boolean(hotelId));
  const [roomsError, setRoomsError] = useState('');

  // Guest Details (Supports both authenticated users and unauthenticated guest bookings)
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [identificationNumber, setIdentificationNumber] = useState(''); // NIC / Passport (Req 9)
  const [specialRequests, setSpecialRequests] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [checkingAvailability, setCheckingAvailability] = useState(false);
  const [authResolved, setAuthResolved] = useState(false);
  // True until a real (non-anonymous) account is signed in
  const [isGuest, setIsGuest] = useState(true);

  // Real-time Booked Rooms tracking for double-booking prevention (Req 5)
  const [bookedRoomNumbers, setBookedRoomNumbers] = useState<string[]>([]);
  const [availableRoomsList, setAvailableRoomsList] = useState<RoomOption[]>([]);

  // Load user profile if signed in (anonymous guest sessions have no profile)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setIsGuest(!user || user.isAnonymous);
      setAuthResolved(true);
      if (user && !user.isAnonymous) {
        setGuestEmail(user.email || '');
        try {
          const snap = await getDoc(doc(db, 'users', user.uid));
          if (snap.exists()) {
            const data = snap.data();
            setGuestName(data.name || data.fullName || user.displayName || '');
            setGuestPhone(data.phone || data.phoneNumber || '');
            if (data.identificationNumber || data.nic) {
              setIdentificationNumber(data.identificationNumber || data.nic);
            }
          }
        } catch (e) {
          console.log('Error loading user profile in booking:', e);
        }
      }
    });
    return unsub;
  }, []);

  // Load the hotel's existing rooms and fill any missing default room types.
  useEffect(() => {
    if (!hotelId || !authResolved || isGuest) return;
    let cancelled = false;
    (async () => {
      try {
        // Firestore rules reject reads from signed-out users
        await ensureSignedIn();
        const rooms = await seedRoomsForHotel(hotelId, hotelFromPrice || 5000);
        if (cancelled) return;
        const finalRooms = rooms
          .filter((r) => r.number && r.type && r.pricePerNight > 0)
          .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));

        setHotelRooms(finalRooms);
        setRoomType((current) => current || finalRooms[0]?.type || '');
      } catch (e: any) {
        console.log('Error loading hotel rooms:', e);
        if (!cancelled) setRoomsError('Could not load rooms for this hotel. Please try again.');
      } finally {
        if (!cancelled) setRoomsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hotelId, hotelFromPrice, authResolved, isGuest]);

  const checkRealRoomAvailability = async (isCurrent: () => boolean = () => true) => {
    try {
      const allHotelRooms = hotelRooms;

      // Firestore rules reject reads from signed-out users
      await ensureSignedIn();
      if (!isCurrent()) return;
      setCheckingAvailability(true);

      const booked = await getBookedRoomNumbers(hotelId, checkIn, checkOut);
      if (!isCurrent()) return;
      setBookedRoomNumbers(Array.from(booked));

      // Filter rooms of selected type
      const matchingTypeRooms = allHotelRooms.filter((r) => r.type === roomType);
      setAvailableRoomsList(matchingTypeRooms);

      // Keep the guest's pick if it is still free, otherwise pick the first available
      setSelectedRoomNumber((current) => {
        const stillFree = matchingTypeRooms.some(
          (r) => r.number === current && r.available && !booked.has(normalizeRoomNumber(r.number))
        );
        if (stillFree) return current;
        return matchingTypeRooms.find((r) => r.available && !booked.has(normalizeRoomNumber(r.number)))?.number || '';
      });
    } catch (e) {
      if (!isCurrent()) return;
      console.log('Error checking room availability:', e);
      // Without the availability check no room can be confirmed as free
      setAvailableRoomsList([]);
      setSelectedRoomNumber('');
      setRoomsError('Could not check which rooms are free. Please try again.');
    } finally {
      if (isCurrent()) setCheckingAvailability(false);
    }
  };

  // Check Room Availability against Firestore bookings whenever dates change
  useEffect(() => {
    let cancelled = false;
    if (authResolved && !isGuest && hotelRooms.length > 0) {
      void Promise.resolve().then(() => {
        if (!cancelled) return checkRealRoomAvailability(() => !cancelled);
      });
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotelId, checkIn, checkOut, roomType, hotelRooms, authResolved, isGuest]);

  // Room types and their lowest nightly price, from the listed rooms
  const roomTypes = Array.from(new Set(hotelRooms.map((r) => r.type)));
  const priceFromForType = (type: string) =>
    Math.min(...hotelRooms.filter((r) => r.type === type).map((r) => r.pricePerNight));
  const lowestRoomPrice = hotelRooms.length > 0 ? Math.min(...hotelRooms.map((r) => r.pricePerNight)) : hotelFromPrice;
  const selectedRoom = hotelRooms.find((r) => r.number === selectedRoomNumber);

  // Nights are only counted for complete dates with check-out after check-in
  const datesValid = isValidDay(checkIn) && isValidDay(checkOut) && checkOut > checkIn;
  const nights = datesValid
    ? Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / (1000 * 60 * 60 * 24))
    : 0;
  const nightsLabel = datesValid ? `${nights} ${nights === 1 ? 'Night' : 'Nights'}` : 'dates needed';
  const roomPricePerNight = selectedRoom?.pricePerNight || 0;
  const subtotal = roomPricePerNight * nights;
  const taxes = Math.round(subtotal * 0.1);
  const totalPrice = subtotal + taxes;

  const handleConfirmBooking = async () => {
    await auth.authStateReady();
    if (!auth.currentUser || auth.currentUser.isAnonymous) {
      showAlert('Login required', 'Please log in to the system before booking your room.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Login',
          onPress: () => router.push({ pathname: '/login', params: { redirect: loginRedirect } }),
        },
      ]);
      return;
    }

    // Validations
    if (!hotelId || hotelRooms.length === 0) {
      showAlert('Booking Unavailable', 'This hotel has not listed any rooms for booking yet.');
      return;
    }
    if (!guestName.trim()) {
      showAlert('Required Field', 'Please enter primary guest full name.');
      return;
    }
    if (!guestEmail.trim() || !guestEmail.includes('@')) {
      showAlert('Required Field', 'Please enter a valid guest email address.');
      return;
    }
    if (!guestPhone.trim()) {
      showAlert('Required Field', 'Please enter a contact phone number.');
      return;
    }
    if (!identificationNumber.trim() || identificationNumber.trim().length < 6) {
      showAlert(
        'Required Field',
        'Please enter a valid National ID or Passport Number for hotel verification.'
      );
      return;
    }
    if (!datesValid) {
      showAlert('Invalid Dates', 'Please enter dates as YYYY-MM-DD, with check-out after check-in.');
      return;
    }
    if (checkIn < localDay(0)) {
      showAlert('Invalid Dates', 'Check-in cannot be in the past. Please choose today or a later date.');
      return;
    }
    if (!selectedRoomNumber) {
      showAlert('Room Unavailable', 'All rooms of this type are booked for the selected dates. Please choose another room type or adjust dates.');
      return;
    }
    if (bookedRoomNumbers.includes(normalizeRoomNumber(selectedRoomNumber))) {
      showAlert('Double Booking Prevention', `Room ${selectedRoomNumber} was just booked for these dates. Please select an available room.`);
      return;
    }
    if (!selectedRoom || !selectedRoom.available || roomPricePerNight <= 0) {
      showAlert('Room Unavailable', 'This room is not available for booking. Please choose another room.');
      return;
    }

    setSubmitting(true);
    try {
      // Firestore rules reject writes from signed-out users
      const user = await ensureSignedIn();

      const bookingCode = 'BK-' + Math.random().toString(36).substring(2, 8).toUpperCase().padEnd(6, '0');
      // The doc id is needed up front: the room pass QR code carries it
      const bookingRef = doc(collection(db, 'bookings'));
      const qrCodePayload = JSON.stringify({
        bookingId: bookingCode,
        hotelId,
        hotelName,
        roomNumber: selectedRoomNumber,
        guestName: guestName.trim(),
        checkIn,
        checkOut,
      });

      const bookingPayload = {
        bookingId: bookingCode,
        hotelId,
        hotelName,
        hotelLocation,
        guestName: guestName.trim(),
        guestEmail: guestEmail.trim(),
        guestPhone: guestPhone.trim(),
        identificationNumber: identificationNumber.trim(), // Stored securely (Req 9)
        isAnonymous: user.isAnonymous, // Req 8: Guest booking without account
        checkIn,
        checkOut,
        // Timestamp copies of the dates for the admin Dashboard and Guest pages
        checkInDate: new Date(checkIn),
        checkOutDate: new Date(checkOut),
        nights,
        guests: guestsCount,
        roomType,
        roomNumber: selectedRoomNumber, // Exact assigned room (Req 5)
        pricePerNight: roomPricePerNight,
        totalPrice: `Rs. ${totalPrice.toLocaleString()}`,
        currency: 'LKR',
        amount: totalPrice,
        totalAmount: totalPrice,
        paymentStatus: 'pending',
        status: 'Confirmed',
        qrCode: roomPassQrValue(bookingRef.id, bookingCode),
        qrPayload: qrCodePayload,
        specialRequests: specialRequests.trim(),
        userId: user.uid,
        guestId: user.uid, // links the booking to guests/{uid} on the admin Guest page
        createdAt: serverTimestamp(),
      };

      // One batch so the admin panel never sees a partial booking
      const batch = writeBatch(db);

      // 1. Primary `bookings` collection
      batch.set(bookingRef, bookingPayload);

      // 1b. Room + dates only, for availability checks (same id as the booking)
      batch.set(doc(db, 'bookedRooms', bookingRef.id), {
        hotelId,
        roomNumber: selectedRoomNumber,
        checkIn,
        checkOut,
        status: 'Confirmed',
        createdAt: serverTimestamp(),
      });

      // 2. `reservations` for Front Desk Dashboard live monitoring
      batch.set(doc(collection(db, 'reservations')), {
        bookingNumber: bookingCode,
        guestId: user.uid, // lets security rules confirm the guest created their own reservation
        guest: guestName.trim(),
        email: guestEmail.trim(),
        phone: guestPhone.trim(),
        identificationNumber: identificationNumber.trim(),
        room: selectedRoomNumber,
        type: roomType,
        hotelId,
        hotelName,
        checkIn,
        checkOut,
        status: 'confirmed',
        amount: totalPrice,
        isAnonymous: user.isAnonymous,
        createdAt: serverTimestamp(),
      });

      // 3. `guests` profile for the admin Guest page, Front Desk directory and Dashboard count
      batch.set(
        doc(db, 'guests', user.uid),
        {
          fullName: guestName.trim(),
          name: guestName.trim(),
          email: guestEmail.trim(),
          phone: guestPhone.trim(),
          nicOrPassport: identificationNumber.trim(),
          room: selectedRoomNumber,
          createdAt: serverTimestamp(),
        },
        { merge: true }
      );

      await batch.commit();

      setSubmitting(false);

      showAlert(
        'Booking Confirmed! 🎉',
        `Your stay in Room ${selectedRoomNumber} at ${hotelName} is confirmed.\n\nBooking Ref: ${bookingCode}`,
        [
          {
            text: 'View Room Pass & QR',
            onPress: () => {
              router.replace({ pathname: '/home', params: { bookingId: bookingRef.id } });
            },
          },
        ]
      );
    } catch (e: any) {
      setSubmitting(false);
      reportWriteError(e, 'Could not complete your booking. Please try again.', `/hotel/${hotelId}`);
    }
  };

  if (!authResolved) {
    return (
      <SafeAreaView style={styles.container}>
        <ActivityIndicator size="large" color="#0f766e" style={{ flex: 1 }} />
      </SafeAreaView>
    );
  }

  if (isGuest) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loginRequiredContainer}>
          <Text style={styles.loginRequiredIcon}>🔐</Text>
          <Text style={styles.loginRequiredTitle}>Login required</Text>
          <Text style={styles.loginRequiredMessage}>
            Please log in to the system before booking your room.
          </Text>
          <TouchableOpacity
            style={styles.loginRequiredButton}
            onPress={() => router.push({ pathname: '/login', params: { redirect: loginRedirect } })}
          >
            <Text style={styles.loginRequiredButtonText}>Log in to book</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.hotelDetailsButton}
            onPress={() => router.replace({ pathname: '/hotel/[id]', params: { id: hotelId } })}
          >
            <Text style={styles.hotelDetailsButtonText}>Return to hotel details</Text>
          </TouchableOpacity>
        </View>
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
          <Text style={styles.headerTitle}>Hotel Booking</Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>{hotelName}</Text>
        </View>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Hotel Summary Card */}
          <View style={styles.hotelCard}>
            <Image source={{ uri: hotelImage }} style={styles.hotelImage} resizeMode="cover" />
            <View style={styles.hotelInfo}>
              <Text style={styles.hotelNameText}>{hotelName}</Text>
              {hotelLocation ? <Text style={styles.hotelLocationText}>📍 {hotelLocation}</Text> : null}
              {lowestRoomPrice > 0 && (
                <Text style={styles.hotelPriceTag}>
                  From Rs. {lowestRoomPrice.toLocaleString()} <Text style={styles.hotelPriceSub}>/ night</Text>
                </Text>
              )}
            </View>
          </View>

          {/* Dates & Calendar Selection */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>📅 Stay Dates{datesValid ? ` (${nightsLabel})` : ''}</Text>
            <View style={styles.dateRow}>
              <View style={styles.dateBlock}>
                <Text style={styles.dateLabel}>Check-In Date</Text>
                <TextInput
                  style={styles.dateInput}
                  value={checkIn}
                  onChangeText={setCheckIn}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor="#94a3b8"
                />
              </View>
              <Text style={styles.dateArrow}>➔</Text>
              <View style={styles.dateBlock}>
                <Text style={styles.dateLabel}>Check-Out Date</Text>
                <TextInput
                  style={styles.dateInput}
                  value={checkOut}
                  onChangeText={setCheckOut}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor="#94a3b8"
                />
              </View>
            </View>
            {!datesValid && (
              <Text style={styles.dateError}>Enter dates as YYYY-MM-DD, with check-out after check-in.</Text>
            )}
          </View>

          {/* Loading / error / no hotel selected */}
          {(roomsLoading || roomsError || hotelRooms.length === 0) && (
            <View style={styles.section}>
              {roomsLoading ? (
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <ActivityIndicator size="small" color="#0f766e" />
                  <Text style={[styles.noRoomsText, { marginLeft: 8 }]}>Loading rooms…</Text>
                </View>
              ) : (
                <>
                  {hotelRooms.length === 0 && <Text style={styles.sectionTitle}>🚪 No rooms to book yet</Text>}
                  <Text style={styles.noRoomsText}>
                    {roomsError ||
                      (hotelId
                        ? 'This hotel has not listed any rooms for online booking yet. Please contact the hotel directly or choose another hotel.'
                        : 'Please choose a hotel first, then tap Book Now.')}
                  </Text>
                </>
              )}
            </View>
          )}

          {/* Room Type Selector */}
          {roomTypes.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>🛏️ Select Room Type</Text>
            <View style={styles.roomTypeRow}>
              {roomTypes.map((type) => (
                <TouchableOpacity
                  key={type}
                  style={[styles.roomTypeCard, roomType === type && styles.roomTypeCardActive]}
                  onPress={() => setRoomType(type)}
                >
                  <Text style={[styles.roomTypeName, roomType === type && styles.roomTypeNameActive]} numberOfLines={1}>
                    {type}
                  </Text>
                  <Text style={[styles.roomTypePrice, roomType === type && styles.roomTypePriceActive]}>
                    From Rs. {priceFromForType(type).toLocaleString()}/nt
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          )}

          {/* Room Availability Matrix (Req 5: Clearly show available vs booked rooms) */}
          {hotelRooms.length > 0 && (
          <View style={styles.section}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <Text style={styles.sectionTitle}>🚪 Select Available Room</Text>
              {checkingAvailability && <ActivityIndicator size="small" color="#0f766e" />}
            </View>

            <View style={styles.roomsGrid}>
              {availableRoomsList.map((room) => {
                const isBooked =
                  bookedRoomNumbers.includes(normalizeRoomNumber(room.number)) ||
                  isRoomBookedStatus(room.status);
                const isUnavailable = !room.available && !isBooked;
                const isSelected = selectedRoomNumber === room.number && !isBooked && !isUnavailable;

                return (
                  <TouchableOpacity
                    key={room.number}
                    disabled={isBooked || isUnavailable}
                    style={[
                      styles.roomNumberCard,
                      isSelected && styles.roomNumberCardSelected,
                      (isBooked || isUnavailable) && styles.roomNumberCardBooked,
                    ]}
                    onPress={() => setSelectedRoomNumber(room.number)}
                  >
                    <Text
                      style={[
                        styles.roomNumberText,
                        isSelected && styles.roomNumberTextSelected,
                        (isBooked || isUnavailable) && styles.roomNumberTextBooked,
                      ]}
                    >
                      Room {room.number}
                    </Text>
                    <Text
                      style={[
                        styles.roomStatusTag,
                        isBooked || isUnavailable ? styles.roomStatusTagBooked : styles.roomStatusTagAvail,
                      ]}
                    >
                      {isBooked ? '🔴 Booked' : isUnavailable ? '🔴 Unavailable' : '🟢 Available'}
                    </Text>
                    <Text style={styles.roomFeatureText} numberOfLines={1}>
                      Rs. {room.pricePerNight.toLocaleString()}/nt
                      {room.capacity ? ` · ${room.capacity} guests` : ''}
                      {room.features[0] ? ` · ${room.features[0]}` : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          )}

          {/* Guest details and price only once there is a room to book */}
          {hotelRooms.length > 0 && (
          <>
          {/* Primary Guest Details Form (Req 8 & 9) */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>👤 Primary Guest Details</Text>
            {isGuest && (
              <View style={styles.guestNoticeBanner}>
                <Text style={styles.guestNoticeText}>
                  ✨ Booking as Guest (No registration required). Enter your contact details below.
                </Text>
              </View>
            )}

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Full Name *</Text>
              <TextInput
                style={styles.textInput}
                placeholder="e.g. Shanuka Perera"
                placeholderTextColor="#94a3b8"
                value={guestName}
                onChangeText={setGuestName}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Email Address *</Text>
              <TextInput
                style={styles.textInput}
                placeholder="shanuka@example.com"
                placeholderTextColor="#94a3b8"
                keyboardType="email-address"
                autoCapitalize="none"
                value={guestEmail}
                onChangeText={setGuestEmail}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Phone Number *</Text>
              <TextInput
                style={styles.textInput}
                placeholder="+94 77 123 4567"
                placeholderTextColor="#94a3b8"
                keyboardType="phone-pad"
                value={guestPhone}
                onChangeText={setGuestPhone}
              />
            </View>

            {/* National ID / Passport Identification Number (Requirement 9) */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>National ID / Passport Number *</Text>
              <TextInput
                style={styles.textInput}
                placeholder="e.g. 199512345678 or N1234567"
                placeholderTextColor="#94a3b8"
                value={identificationNumber}
                onChangeText={setIdentificationNumber}
                autoCapitalize="characters"
              />
              <Text style={styles.inputHelp}>Required for guest verification and key pass generation.</Text>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Special Requests (Optional)</Text>
              <TextInput
                style={[styles.textInput, { height: 65 }]}
                placeholder="Early check-in, dietary preferences, high floor, etc."
                placeholderTextColor="#94a3b8"
                multiline
                value={specialRequests}
                onChangeText={setSpecialRequests}
              />
            </View>
          </View>

          {/* Price Breakdown */}
          <View style={styles.billingCard}>
            <Text style={styles.billingTitle}>Billing Summary</Text>
            <View style={styles.billingRow}>
              <Text style={styles.billingLabel}>
                {roomType || 'Room'} (Room {selectedRoomNumber || '—'}) × {nightsLabel}
              </Text>
              <Text style={styles.billingValue}>Rs. {subtotal.toLocaleString()}</Text>
            </View>
            <View style={styles.billingRow}>
              <Text style={styles.billingLabel}>Service Fee & Local Taxes (10%)</Text>
              <Text style={styles.billingValue}>Rs. {taxes.toLocaleString()}</Text>
            </View>
            <View style={styles.billingDivider} />
            <View style={styles.billingRow}>
              <Text style={styles.billingTotalLabel}>Total Amount</Text>
              <Text style={styles.billingTotalValue}>Rs. {totalPrice.toLocaleString()}</Text>
            </View>
          </View>
          </>
          )}
        </ScrollView>

        {/* Fixed Bottom Booking Bar */}
        {hotelRooms.length > 0 && (
        <View style={styles.bottomBar}>
          <View>
            <Text style={styles.bottomTotalLabel}>Total Payable</Text>
            <Text style={styles.bottomTotalPrice}>Rs. {totalPrice.toLocaleString()}</Text>
          </View>

          <TouchableOpacity
            style={[styles.confirmBtn, (submitting || !selectedRoom) && styles.confirmBtnDisabled]}
            disabled={submitting || !selectedRoom}
            onPress={handleConfirmBooking}
          >
            {submitting ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.confirmBtnText}>Confirm Booking →</Text>
            )}
          </TouchableOpacity>
        </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  loginRequiredContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  loginRequiredIcon: {
    fontSize: 44,
    marginBottom: 14,
  },
  loginRequiredTitle: {
    color: '#0f172a',
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 8,
  },
  loginRequiredMessage: {
    color: '#64748b',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 22,
  },
  loginRequiredButton: {
    backgroundColor: '#0f766e',
    borderRadius: 12,
    paddingHorizontal: 24,
    paddingVertical: 13,
    width: '100%',
    alignItems: 'center',
  },
  loginRequiredButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  hotelDetailsButton: {
    padding: 14,
    marginTop: 6,
  },
  hotelDetailsButtonText: {
    color: '#0f766e',
    fontSize: 14,
    fontWeight: '600',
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
    alignItems: 'center',
    marginHorizontal: 8,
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
  scrollContent: {
    padding: 16,
    paddingBottom: 100,
  },
  hotelCard: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 10,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  hotelImage: {
    width: 80,
    height: 80,
    borderRadius: 10,
  },
  hotelInfo: {
    flex: 1,
    marginLeft: 12,
    justifyContent: 'center',
  },
  hotelNameText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  hotelLocationText: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  hotelPriceTag: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f766e',
    marginTop: 4,
  },
  hotelPriceSub: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '400',
  },
  section: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 12,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateBlock: {
    flex: 1,
  },
  dateLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
    marginBottom: 4,
  },
  dateInput: {
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    fontWeight: '600',
    color: '#0f172a',
  },
  noRoomsText: {
    fontSize: 13,
    color: '#475569',
    lineHeight: 19,
  },
  dateError: {
    fontSize: 11,
    color: '#dc2626',
    fontWeight: '600',
    marginTop: 8,
  },
  dateArrow: {
    marginHorizontal: 8,
    fontSize: 16,
    color: '#0f766e',
    fontWeight: '700',
  },
  roomTypeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  roomTypeCard: {
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 10,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
  },
  roomTypeCardActive: {
    backgroundColor: '#f0fdfa',
    borderColor: '#0f766e',
  },
  roomTypeName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  roomTypeNameActive: {
    color: '#0f766e',
  },
  roomTypePrice: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
    marginTop: 2,
  },
  roomTypePriceActive: {
    color: '#0f766e',
  },
  roomsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 8,
  },
  roomNumberCard: {
    width: '48.5%',
    backgroundColor: '#ffffff',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
  },
  roomNumberCardSelected: {
    backgroundColor: '#f0fdfa',
    borderColor: '#0f766e',
  },
  roomNumberCardBooked: {
    backgroundColor: '#fee2e2',
    borderColor: '#dc2626',
  },
  roomNumberText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  roomNumberTextSelected: {
    color: '#0f766e',
  },
  roomNumberTextBooked: {
    color: '#b91c1c',
  },
  roomStatusTag: {
    fontSize: 10,
    fontWeight: '700',
    marginTop: 3,
  },
  roomStatusTagAvail: {
    color: '#16a34a',
  },
  roomStatusTagBooked: {
    color: '#dc2626',
  },
  roomFeatureText: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 3,
  },
  guestNoticeBanner: {
    backgroundColor: '#eff6ff',
    padding: 8,
    borderRadius: 8,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#dbeafe',
  },
  guestNoticeText: {
    fontSize: 11,
    color: '#1d4ed8',
    fontWeight: '600',
  },
  inputGroup: {
    marginBottom: 10,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 4,
  },
  textInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0f172a',
  },
  inputHelp: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 2,
  },
  billingCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  billingTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 10,
  },
  billingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  billingLabel: {
    flex: 1,
    marginRight: 12,
    fontSize: 12,
    color: '#64748b',
  },
  billingValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0f172a',
  },
  billingDivider: {
    height: 1,
    backgroundColor: '#e2e8f0',
    marginVertical: 8,
  },
  billingTotalLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
  },
  billingTotalValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f766e',
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  bottomTotalLabel: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '600',
  },
  bottomTotalPrice: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f766e',
  },
  confirmBtn: {
    backgroundColor: '#0f766e',
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 10,
    minWidth: 160,
    alignItems: 'center',
  },
  confirmBtnDisabled: {
    opacity: 0.6,
  },
  confirmBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});