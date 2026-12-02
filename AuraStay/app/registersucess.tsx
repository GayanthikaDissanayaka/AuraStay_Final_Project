import { router } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

const REDIRECT_SECONDS = 2;
const LOGIN_ROUTE = "/login";

interface RegistrationSuccessProps {
  fullName?: string;
  email?: string;
}

export default function RegistrationSuccess({
  fullName = "there",
  email = "your registered email",
}: RegistrationSuccessProps) {
  const [secondsLeft, setSecondsLeft] = useState<number>(REDIRECT_SECONDS);

  useEffect(() => {
    if (secondsLeft <= 0) {
      router.replace(LOGIN_ROUTE);
      return;
    }
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  return (
    <View style={styles.overlay}>
      <View style={styles.card}>
        <View style={styles.header}>
          <View style={styles.iconCircle}>
            <Text style={styles.checkMark}>✓</Text>
          </View>
          <Text style={styles.title}>Registration successful</Text>
          <Text style={styles.subtitle}>Welcome to AuraStay AI, {fullName}!</Text>
        </View>

        <View style={styles.body}>
          <Text style={styles.message}>Registration successful.</Text>
          <Text style={styles.messageMuted}>Thank you for connecting with AuraStay AI</Text>

          <View style={styles.emailBox}>
            <Text style={styles.mailIcon}>✉</Text>
            <View style={styles.emailTextGroup}>
              <Text style={styles.emailLabel}>Verification email sent to</Text>
              <Text style={styles.emailValue}>{email}</Text>
            </View>
          </View>

          <Text style={styles.redirectLabel}>
            {secondsLeft > 0
              ? `Redirecting to dashboard in ${secondsLeft}s`
              : "Redirecting to dashboard..."}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 999,
  },
  card: {
    maxWidth: 340,
    width: "88%",
    backgroundColor: "#1c1c1c",
    borderRadius: 20,
    borderWidth: 0.5,
    borderColor: "rgba(255,255,255,0.12)",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
  header: {
    backgroundColor: "#0F6E56",
    paddingTop: 36,
    paddingBottom: 28,
    paddingHorizontal: 24,
    alignItems: "center",
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "#1c1c1c",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  checkMark: {
    color: "#2ECC9B",
    fontSize: 28,
    fontWeight: "700",
  },
  title: {
    color: "#fff",
    fontSize: 21,
    fontWeight: "700",
    marginBottom: 8,
    textAlign: "center",
  },
  subtitle: {
    color: "#CDEFE2",
    fontSize: 14,
    textAlign: "center",
    lineHeight: 19,
  },
  body: {
    padding: 24,
    alignItems: "center",
  },
  message: {
    fontSize: 15,
    color: "#fff",
    fontWeight: "600",
    marginBottom: 4,
    textAlign: "center",
  },
  messageMuted: {
    fontSize: 14,
    color: "#a0a09a",
    marginBottom: 22,
    lineHeight: 20,
    textAlign: "center",
  },
  emailBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#262625",
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 18,
    width: "100%",
  },
  emailTextGroup: {
    flex: 1,
  },
  mailIcon: {
    fontSize: 18,
    color: "#2ECC9B",
  },
  emailLabel: {
    fontSize: 11,
    color: "#8a8a85",
    marginBottom: 2,
  },
  emailValue: {
    fontSize: 13,
    color: "#fff",
    fontWeight: "600",
  },
  redirectLabel: {
    fontSize: 12,
    color: "#6f6f6a",
  },
});