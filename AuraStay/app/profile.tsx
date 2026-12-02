import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { router } from 'expo-router';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import React, { useEffect, useState } from 'react';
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
import { showAlert } from '../utils/alert';
import { auth, db, toMillis } from '../firebase/firebase';

const TRAVEL_STYLES = ['Explorer', 'Luxury Relax', 'Budget Backpacker', 'Family & Leisure', 'Adventure'];
const PREFERRED_ACTIVITIES = ['Nature', 'Wildlife', 'Beach', 'Culture', 'Adventure'];
const BUDGET_LEVELS = ['Budget', 'Moderate', 'Luxury'];

export default function ProfileScreen() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  // True for signed-out or anonymous guest sessions (no real account)
  const [isAnonymous, setIsAnonymous] = useState(true);

  // Profile data
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState('Sri Lanka');
  const [travelStyle, setTravelStyle] = useState('Explorer');
  const [preferredActivity, setPreferredActivity] = useState('Nature');
  const [budget, setBudget] = useState('Moderate');

  // Profile photo (small JPEG stored on the user's profile as a data URI)
  const [photoUri, setPhotoUri] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);

  // Active view tab
  const [activeTab, setActiveTab] = useState<'profile' | 'preferences' | 'history'>('profile');
  const [historyOrders, setHistoryOrders] = useState<any[]>([]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setIsAnonymous(!user || user.isAnonymous);
      if (user) {
        setUserId(user.uid);
        setEmail(user.email || '');
        setPhotoUri(user.photoURL || '');

        try {
          const userDoc = await getDoc(doc(db, 'users', user.uid));
          if (userDoc.exists()) {
            const data = userDoc.data();
            setName(data.name || data.fullName || user.displayName || '');
            setPhone(data.phone || '');
            setCountry(data.country || 'Sri Lanka');
            setTravelStyle(data.travelStyle || 'Explorer');
            setPreferredActivity(data.preferredActivity || 'Nature');
            setBudget(data.budget || 'Moderate');
            setPhotoUri(data.photoURL || data.photo || user.photoURL || '');
          }
        } catch (e) {
          console.log('Error fetching profile:', e);
        }
      } else {
        setName('Guest Traveler');
      }
      setLoading(false);
    });

    return unsub;
  }, []);

  const loadOrderHistory = async () => {
    if (!userId) return;
    try {
      // Only this guest's orders, sorted locally to avoid needing a composite index
      const q = query(collection(db, 'restaurantOrders'), where('guestId', '==', userId));
      const snap = await getDocs(q);
      const orders = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as any)
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
        .slice(0, 10);
      setHistoryOrders(orders);
    } catch (e) {
      console.log('Error loading orders:', e);
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (activeTab === 'history') {
      void Promise.resolve().then(() => {
        if (!cancelled) loadOrderHistory();
      });
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, userId]);

  const handleSaveProfile = async () => {
    if (!name.trim()) {
      showAlert('Required', 'Please enter your name.');
      return;
    }

    setSaving(true);
    try {
      if (userId) {
        await setDoc(
          doc(db, 'users', userId),
          {
            name: name.trim(),
            email: email.trim(),
            phone: phone.trim(),
            country: country.trim(),
            travelStyle,
            preferredActivity,
            budget,
            updatedAt: new Date(),
          },
          { merge: true }
        );
      }
      setSaving(false);
      showAlert('Success 🎉', 'Profile & Travel Preferences updated successfully!');
    } catch (e) {
      setSaving(false);
      console.error('Error saving profile:', e);
      showAlert('Error', 'Unable to save profile changes.');
    }
  };

  // Shrinks the picked image to a small square JPEG and saves it on the profile
  const savePhoto = async (pickedUri: string) => {
    if (!userId) return;
    setPhotoBusy(true);
    try {
      const result = await manipulateAsync(pickedUri, [{ resize: { width: 320 } }], {
        compress: 0.6,
        format: SaveFormat.JPEG,
        base64: true,
      });
      if (!result.base64) throw new Error('No image data');
      const dataUri = `data:image/jpeg;base64,${result.base64}`;
      await setDoc(doc(db, 'users', userId), { photoURL: dataUri, updatedAt: new Date() }, { merge: true });
      setPhotoUri(dataUri);
    } catch (e) {
      console.error('Error saving photo:', e);
      showAlert('Error', 'Could not save your photo. Please try again.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const pickFromLibrary = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (!res.canceled && res.assets?.[0]?.uri) await savePhoto(res.assets[0].uri);
    } catch (e) {
      console.log('Image picker error:', e);
      showAlert('Error', 'Could not open your photo library.');
    }
  };

  const takePhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        showAlert('Permission needed', 'Please allow camera access in your phone settings to take a photo.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (!res.canceled && res.assets?.[0]?.uri) await savePhoto(res.assets[0].uri);
    } catch (e) {
      console.log('Camera error:', e);
      showAlert('Error', 'Could not open the camera.');
    }
  };

  const removePhoto = async () => {
    if (!userId) return;
    setPhotoBusy(true);
    try {
      await setDoc(doc(db, 'users', userId), { photoURL: '', updatedAt: new Date() }, { merge: true });
      setPhotoUri('');
    } catch (e) {
      console.error('Error removing photo:', e);
      showAlert('Error', 'Could not remove your photo.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handlePhotoPress = () => {
    if (isAnonymous || !userId) {
      showAlert('Login required', 'Please log in to add a profile photo.');
      return;
    }
    const buttons: { text: string; style?: 'cancel' | 'destructive' | 'default'; onPress?: () => void }[] = [
      { text: 'Take Photo', onPress: takePhoto },
      { text: 'Choose from Library', onPress: pickFromLibrary },
    ];
    if (photoUri) buttons.push({ text: 'Remove Photo', style: 'destructive', onPress: removePhoto });
    buttons.push({ text: 'Cancel', style: 'cancel' });
    showAlert('Profile Photo', 'Add or change your photo', buttons);
  };

  const handleSignOut = async () => {
    showAlert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          await signOut(auth);
          router.replace('/landing');
        },
      },
    ]);
  };

  // First name for the greeting ("Shanuka Perera" -> "Shanuka")
  const firstName = name.trim().split(/\s+/)[0];
  const hasName = Boolean(firstName) && name !== 'Guest Traveler';

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator size="large" color="#0f766e" />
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
        <Text style={styles.headerTitle}>Guest Profile</Text>
        <TouchableOpacity style={styles.signOutBtn} onPress={handleSignOut}>
          <Text style={styles.signOutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'profile' && styles.tabItemActive]}
          onPress={() => setActiveTab('profile')}
        >
          <Text style={[styles.tabText, activeTab === 'profile' && styles.tabTextActive]}>
            Personal
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'preferences' && styles.tabItemActive]}
          onPress={() => setActiveTab('preferences')}
        >
          <Text style={[styles.tabText, activeTab === 'preferences' && styles.tabTextActive]}>
            AI Travel Profile
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'history' && styles.tabItemActive]}
          onPress={() => setActiveTab('history')}
        >
          <Text style={[styles.tabText, activeTab === 'history' && styles.tabTextActive]}>
            Orders & Activity
          </Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.content}
        >
          {/* Avatar Hero */}
          <View style={styles.avatarCard}>
            <Text style={styles.avatarGreeting}>
              {hasName ? `Ayubowan, ${firstName}! 🙏` : 'Ayubowan! 🙏'}
            </Text>
            <Text style={styles.avatarWelcome}>Welcome to AuraStay</Text>

            <TouchableOpacity
              style={styles.avatarPressable}
              onPress={handlePhotoPress}
              activeOpacity={0.8}
              disabled={photoBusy}
              accessibilityRole="button"
              accessibilityLabel="Change profile photo"
            >
              <View style={styles.avatarWrap}>
                {photoUri ? (
                  <Image source={{ uri: photoUri }} style={styles.avatarImage} />
                ) : (
                  <Text style={{ fontSize: 40 }}>👤</Text>
                )}
                {photoBusy && (
                  <View style={styles.avatarBusy}>
                    <ActivityIndicator color="#ffffff" />
                  </View>
                )}
              </View>
              <View style={styles.avatarCameraBadge}>
                <Text style={{ fontSize: 13 }}>📷</Text>
              </View>
            </TouchableOpacity>
            <Text style={styles.photoHint}>
              {isAnonymous ? 'Log in to add a photo' : photoUri ? 'Tap to change photo' : 'Tap to add a photo'}
            </Text>

            <Text style={styles.avatarName}>{name || 'Guest User'}</Text>
            <Text style={styles.avatarEmail}>{email || 'Guest Traveler'}</Text>
            <View style={styles.avatarBadge}>
              <Text style={styles.avatarBadgeText}>
                🌟 {travelStyle} Traveler · {budget}
              </Text>
            </View>
          </View>

          {activeTab === 'profile' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Personal Details</Text>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Full Name</Text>
                <TextInput
                  style={styles.textInput}
                  value={name}
                  onChangeText={setName}
                  placeholder="Enter your name"
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Email</Text>
                <TextInput
                  style={[styles.textInput, { backgroundColor: '#f1f5f9' }]}
                  value={email}
                  editable={false}
                  placeholder="Email"
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Phone Number</Text>
                <TextInput
                  style={styles.textInput}
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="+94 77 123 4567"
                  keyboardType="phone-pad"
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Country / Nationality</Text>
                <TextInput
                  style={styles.textInput}
                  value={country}
                  onChangeText={setCountry}
                  placeholder="e.g. Sri Lanka, United Kingdom, Germany"
                />
              </View>

              <TouchableOpacity
                style={[styles.saveBtn, saving && { opacity: 0.7 }]}
                onPress={handleSaveProfile}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.saveBtnText}>Save Personal Changes</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {activeTab === 'preferences' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>AI Recommendation Preferences</Text>
              <Text style={styles.cardSubtitle}>
                Aura AI personalizes Sri Lanka place recommendations based on these preferences.
              </Text>

              {/* Preferred Activity */}
              <View style={styles.prefSection}>
                <Text style={styles.inputLabel}>Top Preferred Activity</Text>
                <View style={styles.pillRow}>
                  {PREFERRED_ACTIVITIES.map((act) => (
                    <TouchableOpacity
                      key={act}
                      style={[
                        styles.pill,
                        preferredActivity === act && styles.pillActive,
                      ]}
                      onPress={() => setPreferredActivity(act)}
                    >
                      <Text
                        style={[
                          styles.pillText,
                          preferredActivity === act && styles.pillTextActive,
                        ]}
                      >
                        {act === 'Nature' ? '🌿 Nature' : act === 'Wildlife' ? '🐆 Wildlife' : act === 'Beach' ? '🏄 Beach' : act === 'Culture' ? '🏛️ Culture' : '🧗 Adventure'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Travel Style */}
              <View style={styles.prefSection}>
                <Text style={styles.inputLabel}>Travel Style</Text>
                <View style={styles.pillRow}>
                  {TRAVEL_STYLES.map((style) => (
                    <TouchableOpacity
                      key={style}
                      style={[
                        styles.pill,
                        travelStyle === style && styles.pillActive,
                      ]}
                      onPress={() => setTravelStyle(style)}
                    >
                      <Text
                        style={[
                          styles.pillText,
                          travelStyle === style && styles.pillTextActive,
                        ]}
                      >
                        {style}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Budget Level */}
              <View style={styles.prefSection}>
                <Text style={styles.inputLabel}>Budget Category</Text>
                <View style={styles.pillRow}>
                  {BUDGET_LEVELS.map((b) => (
                    <TouchableOpacity
                      key={b}
                      style={[styles.pill, budget === b && styles.pillActive]}
                      onPress={() => setBudget(b)}
                    >
                      <Text
                        style={[
                          styles.pillText,
                          budget === b && styles.pillTextActive,
                        ]}
                      >
                        {b === 'Budget' ? '💰 Budget' : b === 'Moderate' ? '💳 Moderate' : '💎 Luxury'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <TouchableOpacity
                style={[styles.saveBtn, saving && { opacity: 0.7 }]}
                onPress={handleSaveProfile}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.saveBtnText}>Update AI Preferences</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {activeTab === 'history' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Recent Food Orders</Text>
              {historyOrders.length === 0 ? (
                <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                  <Text style={{ fontSize: 32, marginBottom: 6 }}>🧾</Text>
                  <Text style={{ color: '#64748b' }}>No recent food orders found.</Text>
                </View>
              ) : (
                historyOrders.map((ord) => (
                  <View key={ord.id} style={styles.historyItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.historyItemName}>
                        {ord.item || ord.foodName || 'Food Order'}
                      </Text>
                      <Text style={styles.historyItemSub}>
                        {ord.table || (ord.roomNumber ? `Room ${ord.roomNumber}` : '—')} · Rs. {Number(ord.totalAmount || ord.price || 0).toLocaleString()}
                      </Text>
                    </View>
                    <View style={styles.historyBadge}>
                      <Text style={styles.historyBadgeText}>
                        {ord.status || 'Pending'}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </View>
          )}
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
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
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
  signOutBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: '#fee2e2',
  },
  signOutText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#dc2626',
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  tabItem: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabItemActive: {
    borderBottomColor: '#0f766e',
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748b',
  },
  tabTextActive: {
    color: '#0f766e',
    fontWeight: '700',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  avatarCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  avatarGreeting: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0f766e',
    marginBottom: 2,
    textAlign: 'center',
  },
  avatarWelcome: {
    fontSize: 12,
    color: '#64748b',
    marginBottom: 14,
  },
  avatarPressable: {
    width: 90,
    height: 90,
  },
  avatarWrap: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: '#f0fdfa',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#0f766e',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarBusy: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 118, 110, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarCameraBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#0f766e',
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoHint: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 6,
    marginBottom: 8,
  },
  avatarName: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
  },
  avatarEmail: {
    fontSize: 13,
    color: '#64748b',
    marginTop: 2,
  },
  avatarBadge: {
    marginTop: 8,
    backgroundColor: '#ccfbf1',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  avatarBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0f766e',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 4,
  },
  cardSubtitle: {
    fontSize: 12,
    color: '#64748b',
    lineHeight: 16,
    marginBottom: 14,
  },
  inputGroup: {
    marginBottom: 12,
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
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0f172a',
  },
  prefSection: {
    marginBottom: 16,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  pillActive: {
    backgroundColor: '#0f766e',
    borderColor: '#0f766e',
  },
  pillText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  pillTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  saveBtn: {
    backgroundColor: '#0f766e',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  saveBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  historyItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  historyItemName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
  },
  historyItemSub: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  historyBadge: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  historyBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803d',
  },
});