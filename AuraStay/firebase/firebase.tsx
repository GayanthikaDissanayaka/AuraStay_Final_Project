// firebase/firebase.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApp, getApps, initializeApp } from 'firebase/app';
// firebase/auth's typings only describe the web build; the React Native build
// that Metro bundles also exports getReactNativePersistence.
import {
  Auth,
  connectAuthEmulator,
  getAuth,
  // @ts-expect-error -- missing from the published type definitions
  getReactNativePersistence,
  initializeAuth,
  signInAnonymously,
  User,
} from 'firebase/auth';
import Constants from 'expo-constants';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { Platform } from 'react-native';

const firebaseConfig = {
  apiKey: "AIzaSyDQQYVM0ay7pyxeWiJogJFWd7vPOMb2KVw",
  authDomain: "aurastay-858e4.firebaseapp.com",
  projectId: "aurastay-858e4",
  storageBucket: "aurastay-858e4.firebasestorage.app",
  messagingSenderId: "205662317783",
  appId: "1:205662317783:web:e789c5f8561c9128ff9492",
  measurementId: "G-DETSQL1BDJ"
};

// Initialize Firebase only once
const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// On native, getAuth() keeps the session in memory only, so users were signed
// out on every app restart and Firestore then rejected their writes.
// Persist the session in AsyncStorage instead.
function createAuth(): Auth {
  if (Platform.OS === 'web') return getAuth(app);
  try {
    return initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
  } catch {
    // Already initialized (e.g. after Fast Refresh)
    return getAuth(app);
  }
}

export const auth = createAuth();
export const db = getFirestore(app);
export const storage = getStorage(app);

// Development only: start Expo with EXPO_PUBLIC_USE_EMULATORS=true to use the
// local Firebase emulators (`firebase emulators:start`) instead of live data.
if (process.env.EXPO_PUBLIC_USE_EMULATORS === 'true') {
  const host =
    Platform.OS === 'web' ? 'localhost' : Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
  try {
    connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, 8080);
  } catch {
    // Already connected (Fast Refresh re-ran this module)
  }
}

let pendingSignIn: Promise<User> | null = null;

// Thrown by ensureSignedIn() when anonymous sign-in is disabled in the Firebase console
export const GUEST_DISABLED = "aurastay/guest-disabled";

// Firestore rules only accept signed-in users. Guests who book, order or
// request services without an account get an anonymous session instead.
// Requires Authentication > Sign-in method > Anonymous in the Firebase console.
export async function ensureSignedIn(): Promise<User> {
  await auth.authStateReady();
  if (auth.currentUser) return auth.currentUser;

  pendingSignIn ??= signInAnonymously(auth)
    .then(({ user }) => user)
    .catch((e) => {
      if (e?.code === 'auth/admin-restricted-operation' || e?.code === 'auth/operation-not-allowed') {
        const error: any = new Error(
          'Guest access is disabled. Please sign in, or enable Anonymous sign-in in the Firebase console.'
        );
        error.code = GUEST_DISABLED;
        throw error;
      }
      throw e;
    })
    .finally(() => {
      pendingSignIn = null;
    });
  return pendingSignIn;
}

// Firestore Timestamp -> millis. Pending server timestamps are still null
// locally, so treat them as "now" to keep brand-new documents first.
export const toMillis = (value: any): number => value?.toMillis?.() ?? Date.now();

export default app;
