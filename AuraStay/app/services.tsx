import { router } from 'expo-router';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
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
import { auth, db, ensureSignedIn, toMillis } from '../firebase/firebase';
import { reportWriteError } from '../utils/authErrors';
import { getCurrentStay } from '../utils/currentStay';

// One entry of the Guest Services list (Firestore `serviceCatalog`), managed in
// Admin > Service Requests > Guest Services List. The category picks the dashboard.
interface ServiceOption {
  id: string;
  category: 'housekeeping' | 'maintenance' | 'frontdesk' | 'transport' | string;
  icon: string;
  title: string;
  description: string;
  eta: string;
  badge?: string;
}

interface ServiceRequestItem {
  id: string;
  serviceName: string;
  category: string;
  roomNumber: string;
  notes: string;
  priority: 'Normal' | 'Urgent';
  status: 'Pending' | 'In Progress' | 'Completed' | 'Cancelled';
  createdAt?: any;
}

// "Front Desk", "front-desk", "FrontDesk" -> "frontdesk" (matches the filter chips)
const normalizeCategory = (value: any): string =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

export default function ServicesScreen() {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<'catalog' | 'my-requests'>('catalog');
  const [selectedService, setSelectedService] = useState<ServiceOption | null>(null);
  const [modalVisible, setModalVisible] = useState(false);

  // Services the hotel offers, live from Firestore
  const [catalog, setCatalog] = useState<ServiceOption[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState('');

  // Request form state (room comes from the guest's current booking)
  const [roomNumber, setRoomNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [priority, setPriority] = useState<'Normal' | 'Urgent'>('Normal');
  const [submitting, setSubmitting] = useState(false);

  // User state
  const [guestName, setGuestName] = useState('Guest');
  const [userId, setUserId] = useState<string | null>(null);

  // Requests state
  const [myRequests, setMyRequests] = useState<ServiceRequestItem[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);

  // Fetch logged in user details
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (user) {
        setUserId(user.uid);
        // Room (and name) from the guest's booking or scanned room pass
        const stay = await getCurrentStay(user.uid);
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

  // Guest Services list (hidden services are left out)
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    ensureSignedIn()
      .then(() => {
        if (cancelled) return;
        unsubscribe = onSnapshot(
          collection(db, 'serviceCatalog'),
          (snapshot) => {
            // Debug: shows what Firestore really returned (remove when working)
            console.log('serviceCatalog docs:', snapshot.docs.length);
            console.log(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));

            const list: ServiceOption[] = snapshot.docs
              .map((d) => ({ id: d.id, ...(d.data() as any) }))
              // Accept different field names for the title
              .map((s) => ({ ...s, title: s.title || s.name || s.serviceName }))
              // Only the title is required; hidden services are skipped
              .filter((s) => s.title && s.active !== false && s.isActive !== false)
              .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
              .map((s) => ({
                id: s.id,
                category: normalizeCategory(s.category),
                icon: s.icon || '',
                title: String(s.title),
                description: s.description || '',
                eta: s.eta || '',
                badge: s.badge || undefined,
              }));
            setCatalog(list);
            setCatalogError('');
            setLoadingCatalog(false);
          },
          (e) => {
            console.log('Service catalog listener error:', e);
            setCatalogError('Could not load the services list. Please check your connection.');
            setLoadingCatalog(false);
          }
        );
      })
      .catch((e) => {
        console.log('Service catalog sign-in error:', e);
        setCatalogError('Could not load the services list.');
        setLoadingCatalog(false);
      });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  // Listen to this guest's service requests in Firestore
  useEffect(() => {
    // Nothing to listen to until the guest has a session (the list renders as empty)
    if (!userId) return;

    // Filter by guest only and sort locally: guestId + orderBy(createdAt)
    // would need a composite index, and none are deployed.
    const q = query(collection(db, 'serviceRequests'), where('guestId', '==', userId));

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const requests: ServiceRequestItem[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ServiceRequestItem, 'id'>),
        }));
        requests.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setMyRequests(requests);
        setLoadingRequests(false);
      },
      (error) => {
        console.log('Firestore requests listener error:', error);
        setLoadingRequests(false);
      }
    );
    return unsub;
  }, [userId]);

  const filteredServices =
    selectedCategory === 'all'
      ? catalog
      : catalog.filter((s) => s.category === selectedCategory);

  const handleOpenRequestModal = (service: ServiceOption) => {
    setSelectedService(service);
    setNotes('');
    setPriority(service.badge === 'Urgent' ? 'Urgent' : 'Normal');
    setModalVisible(true);
  };

  const handleSubmitRequest = async () => {
    if (!roomNumber.trim()) {
      showAlert('Missing Info', 'Please enter your room number.');
      return;
    }
    if (!selectedService) return;

    setSubmitting(true);
    try {
      // Firestore rules reject writes from signed-out users
      const user = await ensureSignedIn();
      const room = roomNumber.trim();
      const note = notes.trim();
      const createdAt = serverTimestamp();

      // One batch so the admin dashboards never see half a request
      const batch = writeBatch(db);

      // 1. Primary serviceRequests collection (Admin > Service Requests). Each
      // department copy below stores its id, so when staff update the copy the
      // guest's status here (and under "My Requests") changes too.
      const serviceRequestRef = doc(collection(db, 'serviceRequests'));
      const serviceRequestId = serviceRequestRef.id;
      batch.set(serviceRequestRef, {
        serviceName: selectedService.title,
        category: selectedService.category,
        roomNumber: room,
        notes: note,
        priority,
        status: 'Pending',
        guestName,
        guestId: user.uid,
        createdAt,
      });

      // 2. Housekeeping dashboard
      if (selectedService.category === 'housekeeping') {
        batch.set(doc(collection(db, 'guestRequests')), {
          text: `${selectedService.title}: ${note || 'No special notes'}`,
          serviceName: selectedService.title,
          category: selectedService.category,
          status: 'Pending',
          room,
          roomNumber: room,
          guest: guestName,
          guestId: user.uid,
          notes: note,
          serviceRequestId,
          resolved: false,
          priority,
          createdAt,
        });
      }

      // 3. Maintenance dashboard (reads roomNumber)
      if (selectedService.category === 'maintenance') {
        batch.set(doc(collection(db, 'maintenanceRequests')), {
          title: selectedService.title,
          category: 'Guest Room',
          room,
          roomNumber: room,
          location: `Room ${room}`,
          priority: priority === 'Urgent' ? 'Emergency' : 'High',
          status: 'Pending',
          description: note || selectedService.description,
          guestName,
          guestId: user.uid,
          serviceRequestId,
          createdAt,
        });
      }

      // 4. Front Desk dashboard (renders `text` and filters on `resolved`)
      batch.set(doc(collection(db, 'requests')), {
        text: note ? `${selectedService.title}: ${note}` : selectedService.title,
        type: selectedService.title,
        category: selectedService.category,
        room,
        guest: guestName,
        guestId: user.uid,
        serviceRequestId,
        priority: priority.toLowerCase(),
        status: 'pending',
        resolved: false,
        notes: note,
        createdAt,
      });

      await batch.commit();

      setSubmitting(false);
      setModalVisible(false);
      showAlert(
        'Request Submitted! 🎉',
        `Your request for "${selectedService.title}" for Room ${roomNumber} has been received. Our team will attend to it shortly.`,
        [
          {
            text: 'View Status',
            onPress: () => setActiveTab('my-requests'),
          },
          { text: 'OK' },
        ]
      );
    } catch (e: any) {
      setSubmitting(false);
      reportWriteError(e, 'Unable to submit your request. Please try again.', '/services');
    }
  };

  const getStatusColor = (status: string) => {
    switch (status?.toLowerCase()) {
      case 'completed':
      case 'resolved':
        return '#10b981'; // Green
      case 'in progress':
      case 'assigned':
        return '#3b82f6'; // Blue
      case 'cancelled':
        return '#ef4444'; // Red
      default:
        return '#f59e0b'; // Amber
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Text style={styles.backButtonText}>←</Text>
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Guest Services</Text>
          <Text style={styles.headerSubtitle}>24/7 Hotel Assistance</Text>
        </View>
        <View style={styles.roomBadge}>
          <Text style={styles.roomBadgeText}>{roomNumber ? `Room ${roomNumber}` : 'No room'}</Text>
        </View>
      </View>

      {/* Main Tabs (Catalog vs Active Requests) */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.mainTab, activeTab === 'catalog' && styles.mainTabActive]}
          onPress={() => setActiveTab('catalog')}
        >
          <Text
            style={[styles.mainTabText, activeTab === 'catalog' && styles.mainTabTextActive]}
          >
            Request Service
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.mainTab, activeTab === 'my-requests' && styles.mainTabActive]}
          onPress={() => setActiveTab('my-requests')}
        >
          <Text
            style={[
              styles.mainTabText,
              activeTab === 'my-requests' && styles.mainTabTextActive,
            ]}
          >
            My Requests {myRequests.length > 0 ? `(${myRequests.length})` : ''}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.mainTab}
          onPress={() => router.push('/feedback')}
          accessibilityRole="button"
        >
          <Text style={styles.mainTabText}>Feedback & Reviews</Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'catalog' ? (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          {/* Quick Help Banner */}
          <View style={styles.banner}>
            <View style={styles.bannerIcon}>
              <Text style={{ fontSize: 24 }}>🛎️</Text>
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.bannerTitle}>How can we assist you today?</Text>
              <Text style={styles.bannerText}>
                Tap any service below to request instant support straight to your room.
              </Text>
            </View>
          </View>

          {/* Category Filter Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryScroll}
          >
            {[
              { id: 'all', label: 'All Services', icon: '✨' },
              { id: 'housekeeping', label: 'Housekeeping', icon: '🧹' },
              { id: 'maintenance', label: 'Maintenance', icon: '🔧' },
              { id: 'frontdesk', label: 'Front Desk', icon: '🛎️' },
              { id: 'transport', label: 'Transport', icon: '🚗' },
            ].map((cat) => (
              <TouchableOpacity
                key={cat.id}
                style={[
                  styles.categoryChip,
                  selectedCategory === cat.id && styles.categoryChipActive,
                ]}
                onPress={() => setSelectedCategory(cat.id)}
              >
                <Text style={styles.categoryChipIcon}>{cat.icon}</Text>
                <Text
                  style={[
                    styles.categoryChipText,
                    selectedCategory === cat.id && styles.categoryChipTextActive,
                  ]}
                >
                  {cat.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Empty / loading / error state for the services list */}
          {(loadingCatalog || filteredServices.length === 0) && (
            <View style={styles.emptyState}>
              {loadingCatalog ? (
                <ActivityIndicator size="large" color="#0f766e" />
              ) : (
                <>
                  <Text style={styles.emptyTitle}>
                    {catalogError ? 'Services unavailable' : 'No services listed'}
                  </Text>
                  <Text style={styles.emptySubtitle}>
                    {catalogError ||
                      (catalog.length === 0
                        ? 'The hotel has not added any guest services yet. Please contact the front desk.'
                        : 'No services in this category.')}
                  </Text>
                </>
              )}
            </View>
          )}

          {/* Services List Grid */}
          <View style={styles.serviceGrid}>
            {filteredServices.map((service) => (
              <TouchableOpacity
                key={service.id}
                style={styles.serviceCard}
                activeOpacity={0.7}
                onPress={() => handleOpenRequestModal(service)}
              >
                <View style={styles.serviceCardHeader}>
                  <View style={styles.serviceIconContainer}>
                    <Text style={styles.serviceIcon}>{service.icon}</Text>
                  </View>
                  {service.badge && (
                    <View
                      style={[
                        styles.badge,
                        service.badge === 'Urgent' ? styles.badgeUrgent : styles.badgePriority,
                      ]}
                    >
                      <Text style={styles.badgeText}>{service.badge}</Text>
                    </View>
                  )}
                </View>

                <Text style={styles.serviceTitle}>{service.title}</Text>
                <Text style={styles.serviceDesc} numberOfLines={2}>
                  {service.description}
                </Text>

                <View style={styles.serviceFooter}>
                  <Text style={styles.serviceEta}>{service.eta ? `⏱ ${service.eta}` : ''}</Text>
                  <View style={styles.requestBtnSmall}>
                    <Text style={styles.requestBtnSmallText}>Request →</Text>
                  </View>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>
      ) : (
        /* My Requests View */
        <View style={styles.requestsContainer}>
          {loadingRequests && userId ? (
            <ActivityIndicator size="large" color="#0f766e" style={{ marginTop: 40 }} />
          ) : myRequests.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={{ fontSize: 50, marginBottom: 12 }}>📋</Text>
              <Text style={styles.emptyTitle}>No active requests</Text>
              <Text style={styles.emptySubtitle}>
                You haven&apos;t requested any hotel services yet.
              </Text>
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => setActiveTab('catalog')}
              >
                <Text style={styles.primaryBtnText}>Browse Services</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <FlatList
              data={myRequests}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ padding: 16 }}
              renderItem={({ item }) => (
                <View style={styles.requestCard}>
                  <View style={styles.requestCardHeader}>
                    <View>
                      <Text style={styles.requestItemTitle}>{item.serviceName}</Text>
                      <Text style={styles.requestItemSub}>
                        Room {item.roomNumber} · {item.priority} Priority
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.statusPill,
                        { backgroundColor: getStatusColor(item.status) + '20' },
                      ]}
                    >
                      <View
                        style={[
                          styles.statusDot,
                          { backgroundColor: getStatusColor(item.status) },
                        ]}
                      />
                      <Text
                        style={[
                          styles.statusText,
                          { color: getStatusColor(item.status) },
                        ]}
                      >
                        {item.status || 'Pending'}
                      </Text>
                    </View>
                  </View>

                  {item.notes ? (
                    <Text style={styles.requestNotes}>&quot;{item.notes}&quot;</Text>
                  ) : null}
                </View>
              )}
            />
          )}
        </View>
      )}

      {/* Service Request Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView style={styles.modalKeyboardAvoider} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.modalOverlay}>
            <ScrollView contentContainerStyle={styles.modalScrollContent} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
              <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderTitleWrap}>
                <Text style={{ fontSize: 24, marginRight: 8 }}>
                  {selectedService?.icon}
                </Text>
                <Text style={styles.modalTitle}>{selectedService?.title}</Text>
              </View>
              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close service request form"
                hitSlop={10}
              >
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubtitle}>{selectedService?.description}</Text>

            {/* Room Number Input */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Room Number *</Text>
              <TextInput
                style={styles.textInput}
                accessibilityLabel="Room number"
                accessibilityRole="text"
                accessibilityHint="Enter the room receiving this service"
                value={roomNumber}
                onChangeText={setRoomNumber}
                placeholder="e.g. 101"
                keyboardType="numeric"
                placeholderTextColor="#64748b"
                returnKeyType="next"
              />
            </View>

            {/* Priority Selector */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Priority Level</Text>
              <View style={styles.priorityRow}>
                {(['Normal', 'Urgent'] as const).map((p) => (
                  <TouchableOpacity
                    key={p}
                    accessibilityRole="radio"
                    accessibilityLabel={`${p} priority`}
                    accessibilityState={{ selected: priority === p }}
                    style={[
                      styles.priorityOption,
                      priority === p && styles.priorityOptionActive,
                      priority === p && p === 'Urgent' && styles.priorityOptionUrgent,
                    ]}
                    onPress={() => setPriority(p)}
                  >
                    <Text
                      style={[
                        styles.priorityText,
                        priority === p && styles.priorityTextActive,
                      ]}
                    >
                      {p === 'Urgent' ? '🔥 Urgent' : '⏱ Normal'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Special Instructions / Notes */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Additional Notes / Instructions</Text>
              <TextInput
                style={[styles.textInput, styles.textArea]}
                accessibilityRole="text"
                accessibilityLabel="Additional housekeeping or service instructions"
                accessibilityHint="Describe what staff should do"
                value={notes}
                onChangeText={setNotes}
                placeholder="e.g. Please knock softly, need 2 extra pillows..."
                multiline
                numberOfLines={3}
                autoCapitalize="sentences"
                autoCorrect
                scrollEnabled
                textAlignVertical="top"
                placeholderTextColor="#64748b"
                selectionColor="#0f766e"
              />
            </View>

            {/* Submit Button */}
            <TouchableOpacity
              style={[styles.submitBtn, submitting && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel="Submit service request"
              accessibilityState={{ disabled: submitting, busy: submitting }}
              onPress={handleSubmitRequest}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.submitBtnText}>Confirm Service Request</Text>
              )}
            </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
  headerCenter: {
    flex: 1,
    marginLeft: 12,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#64748b',
  },
  roomBadge: {
    backgroundColor: '#ccfbf1',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  roomBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f766e',
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  mainTab: {
    flex: 1,
    paddingVertical: 14,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  mainTabActive: {
    borderBottomColor: '#0f766e',
  },
  mainTabText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#64748b',
  },
  mainTabTextActive: {
    color: '#0f766e',
    fontWeight: '700',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  banner: {
    flexDirection: 'row',
    backgroundColor: '#0f766e',
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    marginBottom: 16,
  },
  bannerIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  bannerTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
    marginBottom: 2,
  },
  bannerText: {
    fontSize: 12,
    color: '#e6fffa',
    lineHeight: 16,
  },
  categoryScroll: {
    paddingBottom: 12,
    gap: 8,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginRight: 8,
  },
  categoryChipActive: {
    backgroundColor: '#0f766e',
    borderColor: '#0f766e',
  },
  categoryChipIcon: {
    fontSize: 14,
    marginRight: 6,
  },
  categoryChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  categoryChipTextActive: {
    color: '#ffffff',
  },
  serviceGrid: {
    marginTop: 8,
  },
  serviceCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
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
  serviceCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  serviceIconContainer: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#f0fdfa',
    justifyContent: 'center',
    alignItems: 'center',
  },
  serviceIcon: {
    fontSize: 22,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  badgePriority: {
    backgroundColor: '#fef3c7',
  },
  badgeUrgent: {
    backgroundColor: '#fee2e2',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#b45309',
  },
  serviceTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 4,
  },
  serviceDesc: {
    fontSize: 13,
    color: '#64748b',
    lineHeight: 18,
    marginBottom: 12,
  },
  serviceFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 10,
  },
  serviceEta: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0f766e',
  },
  requestBtnSmall: {
    backgroundColor: '#0f766e',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  requestBtnSmallText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  // Requests Container
  requestsContainer: {
    flex: 1,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    marginTop: 40,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#64748b',
    textAlign: 'center',
    marginBottom: 20,
  },
  primaryBtn: {
    backgroundColor: '#0f766e',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
  },
  primaryBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
  },
  requestCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  requestCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  requestItemTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 2,
  },
  requestItemSub: {
    fontSize: 12,
    color: '#64748b',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
  },
  requestNotes: {
    marginTop: 10,
    fontSize: 13,
    fontStyle: 'italic',
    color: '#475569',
    backgroundColor: '#f8fafc',
    padding: 8,
    borderRadius: 8,
  },
  // Modal
  modalKeyboardAvoider: {
    flex: 1,
  },
  modalScrollContent: {
    flexGrow: 1,
    justifyContent: 'flex-end',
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
    padding: 24,
    paddingBottom: 32,
    maxHeight: '90%',
    width: '100%',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  modalHeaderTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
  },
  modalClose: {
    fontSize: 20,
    color: '#94a3b8',
    fontWeight: '700',
    padding: 4,
  },
  modalSubtitle: {
    fontSize: 13,
    color: '#64748b',
    marginBottom: 20,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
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
    height: 70,
    textAlignVertical: 'top',
  },
  priorityRow: {
    flexDirection: 'row',
    gap: 12,
  },
  priorityOption: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  priorityOptionActive: {
    backgroundColor: '#0f766e',
    borderColor: '#0f766e',
  },
  priorityOptionUrgent: {
    backgroundColor: '#dc2626',
    borderColor: '#dc2626',
  },
  priorityText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  priorityTextActive: {
    color: '#ffffff',
  },
  submitBtn: {
    backgroundColor: '#0f766e',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  submitBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
});