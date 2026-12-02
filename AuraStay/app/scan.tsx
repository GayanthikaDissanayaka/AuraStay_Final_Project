import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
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
import { Brand } from '../constants/brand';
import { ensureSignedIn } from '../firebase/firebase';
import { findStayFromPass, saveScannedStay } from '../utils/currentStay';

// Scan a room pass QR code (or type its booking reference) to open that room's
// pass, food orders, guest services and facilities on this phone.
export default function ScanScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const [checking, setChecking] = useState(false);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState('');
  const [manualCode, setManualCode] = useState('');
  // The camera reports the same code many times a second; handle one at a time
  const busy = useRef(false);

  const openStay = async (value: string) => {
    if (busy.current) return;
    busy.current = true;
    setChecking(true);
    setError('');
    try {
      // Firestore rules reject reads from signed-out users
      await ensureSignedIn();
      const stay = await findStayFromPass(value);
      await saveScannedStay(stay);
      router.replace({ pathname: '/home', params: { bookingId: stay.bookingDocId } });
    } catch (e: any) {
      setError(e?.message || 'Could not open this room pass. Please try again.');
      // Stop scanning until the guest chooses to try again
      setPaused(true);
      busy.current = false;
    } finally {
      setChecking(false);
    }
  };

  const scanAgain = () => {
    setError('');
    setPaused(false);
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => (router.canGoBack() ? router.back() : router.replace('/login'))}>
          <Text style={styles.backButtonText}>←</Text>
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Scan Room Pass</Text>
          <Text style={styles.headerSubtitle}>Open your room and its services</Text>
        </View>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.cameraCard}>
          {!permission ? (
            <ActivityIndicator color={Brand.primary} />
          ) : !permission.granted ? (
            <View style={styles.permissionBox}>
              <Ionicons name="camera-outline" size={36} color={Brand.primary} />
              <Text style={styles.permissionText}>
                Allow camera access to scan the QR code on your room pass.
              </Text>
              {permission.canAskAgain ? (
                <TouchableOpacity style={styles.primaryBtn} onPress={requestPermission}>
                  <Text style={styles.primaryBtnText}>Allow Camera</Text>
                </TouchableOpacity>
              ) : (
                <Text style={styles.helpText}>
                  Camera access is turned off for AuraStay. Turn it on in your phone settings, or enter the
                  booking reference below.
                </Text>
              )}
            </View>
          ) : (
            <View style={styles.cameraWrap}>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={paused || checking ? undefined : ({ data }) => openStay(data)}
              />
              <View style={styles.scanFrame} pointerEvents="none" />
              {checking && (
                <View style={styles.cameraOverlay}>
                  <ActivityIndicator color="#ffffff" size="large" />
                  <Text style={styles.overlayText}>Opening your room…</Text>
                </View>
              )}
            </View>
          )}
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
            {permission?.granted && (
              <TouchableOpacity style={styles.secondaryBtn} onPress={scanAgain}>
                <Text style={styles.secondaryBtnText}>Scan Again</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <Text style={styles.helpText}>Point the camera at the QR code on your AuraStay room pass.</Text>
        )}

        {/* Typed booking reference, for when the camera is not available */}
        <View style={styles.manualCard}>
          <Text style={styles.manualTitle}>Or enter your booking reference</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. BK-4F7Q2Z"
            placeholderTextColor={Brand.subtle}
            autoCapitalize="characters"
            autoCorrect={false}
            value={manualCode}
            onChangeText={setManualCode}
          />
          <TouchableOpacity
            style={[styles.primaryBtn, (!manualCode.trim() || checking) && styles.btnDisabled]}
            disabled={!manualCode.trim() || checking}
            onPress={() => openStay(manualCode)}
          >
            <Text style={styles.primaryBtnText}>Open Room</Text>
          </TouchableOpacity>
        </View>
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
    color: Brand.primary,
    fontWeight: '700',
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Brand.ink,
  },
  headerSubtitle: {
    fontSize: 12,
    color: Brand.primary,
    fontWeight: '600',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  cameraCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Brand.border,
    overflow: 'hidden',
    minHeight: 120,
    justifyContent: 'center',
  },
  cameraWrap: {
    width: '100%',
    aspectRatio: 1,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanFrame: {
    width: '62%',
    aspectRatio: 1,
    borderWidth: 3,
    borderColor: Brand.accent,
    borderRadius: 18,
  },
  cameraOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayText: {
    color: '#ffffff',
    fontWeight: '700',
    marginTop: 10,
  },
  permissionBox: {
    alignItems: 'center',
    padding: 24,
    gap: 12,
  },
  permissionText: {
    fontSize: 14,
    color: Brand.body,
    textAlign: 'center',
  },
  helpText: {
    fontSize: 12,
    color: Brand.muted,
    textAlign: 'center',
    marginTop: 12,
  },
  errorBox: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    gap: 10,
  },
  errorText: {
    fontSize: 13,
    color: '#b91c1c',
    fontWeight: '600',
  },
  manualCard: {
    marginTop: 20,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: Brand.border,
    gap: 10,
  },
  manualTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Brand.ink,
  },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Brand.ink,
  },
  primaryBtn: {
    backgroundColor: Brand.primary,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 10,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  secondaryBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  secondaryBtnText: {
    color: '#b91c1c',
    fontWeight: '700',
    fontSize: 13,
  },
  btnDisabled: {
    opacity: 0.5,
  },
});
