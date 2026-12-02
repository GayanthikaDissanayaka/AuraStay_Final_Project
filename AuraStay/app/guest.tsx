import { router } from "expo-router";
import {
  signInWithEmailAndPassword,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import React, { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { showAlert } from '../utils/alert';
import {
  AuthField,
  AuthScaffold,
  PrimaryButton,
} from "../components/auth-ui";
import { Brand } from "../constants/brand";
import { auth, db } from "../firebase/firebase";

export default function GuestScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const handleLogin = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      showAlert("Required Fields", "Please enter your email and password.");
      return;
    }

    setLoading(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
      const user = cred.user;

      // Check role
      try {
        const userSnap = await getDoc(doc(db, "users", user.uid));
        if (userSnap.exists()) {
          const role = userSnap.data().role;
          if (role === "hotel_owner") {
            router.replace("/RegisterHotel");
            return;
          }
        }
      } catch (e) {
        console.log("Error checking user role:", e);
      }

      router.replace('/guesthome' as any);
    } catch (err: any) {
      console.error("Guest login error:", err);
      if (err.code === "auth/invalid-credential" || err.code === "auth/wrong-password") {
        showAlert("Sign In Failed", "Incorrect email or password. Please try again or tap 'Forgot Password?'.");
      } else if (err.code === "auth/user-not-found") {
        showAlert("Account Not Found", "No account registered with this email. Would you like to create an account?", [
          { text: "Sign Up", onPress: () => router.push("/signup") },
          { text: "Cancel", style: "cancel" },
        ]);
      } else {
        showAlert("Sign In Error", err.message || "Could not sign in. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthScaffold
      title="Guest sign in"
      subtitle="Access your bookings, digital room pass and in-stay services."
      onBack={() => router.back()}
      image={require("../assets/images/cabana.jpg")}
    >
      <AuthField
        label="Email address"
        icon="mail-outline"
        placeholder="Enter your registered email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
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
        onPress={() => router.push('/forgot-password' as any)}
      >
        <Text style={styles.linkText}>Forgot password?</Text>
      </TouchableOpacity>

      <PrimaryButton title="Sign In" onPress={handleLogin} loading={loading} />

      {/* Sign Up Link */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>{"Don't have an account? "}</Text>
        <TouchableOpacity onPress={() => router.push("/signup")}>
          <Text style={styles.linkText}>Sign Up</Text>
        </TouchableOpacity>
      </View>
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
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
