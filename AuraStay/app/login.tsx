import { Ionicons } from "@expo/vector-icons";
import * as Google from "expo-auth-session/providers/google";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import {
  GoogleAuthProvider,
  signInWithCredential,
  signInWithEmailAndPassword,
} from "firebase/auth";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import React, { useEffect, useState } from "react";
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { showAlert } from '../utils/alert';
import {
  AuthField,
  AuthScaffold,
  OrDivider,
  PrimaryButton,
  SecondaryButton,
} from "../components/auth-ui";
import { Brand } from "../constants/brand";
import { auth, db } from "../firebase/firebase";

WebBrowser.maybeCompleteAuthSession();

// Replace these with the OAuth client IDs from Google Cloud Console
const GOOGLE_WEB_CLIENT_ID = "343826891881-d9bfjmsslaq8rf67hqu8eganj54j1i7h.apps.googleusercontent.com";
const GOOGLE_IOS_CLIENT_ID = "YOUR_IOS_CLIENT_ID.apps.googleusercontent.com";
const GOOGLE_ANDROID_CLIENT_ID = "keytool -keystore path-to-debug-or-production-keystore -list -v";

export default function LoginScreen() {
  const router = useRouter();
  // Reads ?redirect=/booking/HOTEL_ID from the URL, if the user was sent here
  // from somewhere that requires login (e.g. tapping "Book Now").
  const { redirect } = useLocalSearchParams<{ redirect?: string }>();

  const [emailOrPhone, setEmailOrPhone] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const [request, response, promptAsync] = Google.useAuthRequest({
    clientId: GOOGLE_WEB_CLIENT_ID,
    iosClientId: GOOGLE_IOS_CLIENT_ID,
    androidClientId: GOOGLE_ANDROID_CLIENT_ID,
  });

  useEffect(() => {
    console.log("Google auth request:", request);
  }, [request]);

  useEffect(() => {
    if (response?.type === "success") {
      const { id_token } = response.params;
      const credential = GoogleAuthProvider.credential(id_token);

      setGoogleLoading(true);

      signInWithCredential(auth, credential)
        .then(async (userCredential) => {
          const user = userCredential.user;

          const userRef = doc(db, "users", user.uid);
          const existing = await getDoc(userRef);

          if (!existing.exists()) {
            await setDoc(userRef, {
              fullName: user.displayName ?? "",
              email: user.email ?? "",
              phoneNumber: "",
              createdAt: serverTimestamp(),
              role: "guest",
            });
          }

          router.replace(redirect ? (redirect as any) : "/guesthome");
        })
        .catch((error) => {
          console.error("Google sign-in error:", error);
          showAlert("Google sign-in failed", error.message);
        })
        .finally(() => {
          setGoogleLoading(false);
        });
    } else if (response?.type === "error") {
      showAlert("Google sign-in failed", "Please try again.");
    }
  }, [response]);

  const handleLogin = async () => {
    if (!emailOrPhone || !password) {
      showAlert("Error", "Please enter email and password");
      return;
    }

    setLoading(true);

    try {
      const isEmail = emailOrPhone.includes("@");

      if (!isEmail) {
        showAlert("Error", "Please enter a valid email address");
        setLoading(false);
        return;
      }

      const userCredential = await signInWithEmailAndPassword(auth, emailOrPhone, password);
      const user = userCredential.user;

      const userDoc = await getDoc(doc(db, "users", user.uid));

      if (userDoc.exists()) {
        const userData = userDoc.data();
        if (userData.role === "hotel_owner") {
          router.replace("/RegisterHotel");
          return;
        }
      }

      router.replace(redirect ? (redirect as any) : "/guesthome");

    } catch (error: any) {
      console.error("Login error:", error);

      switch (error.code) {
        case "auth/user-not-found":
          showAlert("Login Failed", "No account found with this email. Please sign up first.");
          break;
        case "auth/wrong-password":
          showAlert("Login Failed", "Incorrect password. Please try again.");
          break;
        case "auth/invalid-email":
          showAlert("Login Failed", "Invalid email format. Please enter a valid email.");
          break;
        case "auth/too-many-requests":
          showAlert("Login Failed", "Too many failed attempts. Please try again later.");
          break;
        case "auth/user-disabled":
          showAlert("Login Failed", "This account has been disabled. Please contact support.");
          break;
        default:
          showAlert("Login Failed", "Invalid credentials. Please check your email and password.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = () => {
    promptAsync();
  };

  // FIXED: previously navigated to "/home", which either doesn't exist yet
  // in this project or never finishes loading — that's why guest login
  // appeared to hang. Now routes straight to the booking screen.
  const handleGuestLogin = () => {
    router.replace(redirect ? (redirect as any) : "/booking");
  };

  const handleQRCode = () => {
    router.push("/scan" as any);
  };

  const handleSignUp = () => {
    router.push("/signup");
  };

  return (
    <AuthScaffold
      title="Welcome back"
      subtitle="Sign in to manage your bookings and hotel services."
      onBack={router.canGoBack() ? () => router.back() : undefined}
    >
      <AuthField
        label="Email"
        icon="mail-outline"
        placeholder="you@example.com"
        value={emailOrPhone}
        onChangeText={setEmailOrPhone}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        editable={!loading}
      />
      <AuthField
        label="Password"
        icon="lock-closed-outline"
        placeholder="Enter your password"
        value={password}
        onChangeText={setPassword}
        secure
        autoComplete="password"
        editable={!loading}
      />

      {/* Forgot Password Link (Req 6) */}
      <TouchableOpacity
        style={styles.forgotLink}
        onPress={() => router.push("/forgot-password" as any)}
      >
        <Text style={styles.linkText}>Forgot password?</Text>
      </TouchableOpacity>

      <PrimaryButton title="Sign In" onPress={handleLogin} loading={loading} />

      <OrDivider label="or continue with" />

      <View style={styles.stack}>
        <SecondaryButton
          title="Continue with Google"
          icon="logo-google"
          onPress={handleGoogleLogin}
          loading={googleLoading}
          disabled={loading || !request}
        />
        <SecondaryButton
          title="Continue as Guest"
          icon="person-outline"
          onPress={handleGuestLogin}
          disabled={loading}
        />
      </View>

      {/* QR Code Section */}
      <TouchableOpacity
        style={styles.qrCard}
        onPress={handleQRCode}
        disabled={loading}
        activeOpacity={0.8}
      >
        <View style={styles.qrIcon}>
          <Ionicons name="qr-code-outline" size={22} color={Brand.primary} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.qrTitle}>Scan QR to access your room</Text>
          <Text style={styles.qrSubtitle}>Use the code on your booking pass</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={Brand.subtle} />
      </TouchableOpacity>

      {/* Footer */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>{"Don't have an account? "}</Text>
        <TouchableOpacity onPress={handleSignUp} disabled={loading}>
          <Text style={styles.linkText}>Sign Up</Text>
        </TouchableOpacity>
      </View>
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  forgotLink: {
    alignSelf: "flex-end",
    marginTop: -4,
    marginBottom: 20,
  },
  linkText: {
    color: Brand.primary,
    fontSize: 14,
    fontWeight: "700",
  },
  stack: {
    gap: 12,
  },
  qrCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 20,
    padding: 14,
    borderRadius: 16,
    backgroundColor: "#F0FDFA",
    borderWidth: 1,
    borderColor: "#CCFBF1",
  },
  qrIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: Brand.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  qrTitle: {
    color: Brand.ink,
    fontSize: 14,
    fontWeight: "700",
  },
  qrSubtitle: {
    color: Brand.muted,
    fontSize: 12,
    marginTop: 2,
  },
  footer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginTop: 24,
  },
  footerText: {
    color: Brand.muted,
    fontSize: 14,
  },
});
