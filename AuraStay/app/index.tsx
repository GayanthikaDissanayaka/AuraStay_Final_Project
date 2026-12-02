import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  Animated,
  ImageBackground,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Brand } from "../constants/brand";

const AUTO_ADVANCE_MS = 3500;

export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  // useState keeps one Animated.Value per mount without reading refs during render
  const [fade] = useState(() => new Animated.Value(0));
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 900, useNativeDriver: true }).start();
    Animated.timing(progress, {
      toValue: 1,
      duration: AUTO_ADVANCE_MS,
      useNativeDriver: false,
    }).start();

    const timer = setTimeout(() => {
      router.replace("/landing");
    }, AUTO_ADVANCE_MS);

    return () => clearTimeout(timer);
  }, [fade, progress]);

  const translateY = fade.interpolate({ inputRange: [0, 1], outputRange: [24, 0] });
  const progressWidth = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  return (
    <ImageBackground
      source={require("../assets/images/welcome-bg.jpg")}
      style={styles.container}
      resizeMode="cover"
    >
      <StatusBar hidden />
      <LinearGradient
        colors={["rgba(6,34,32,0.55)", "rgba(6,34,32,0.05)", "rgba(6,34,32,0.65)", Brand.primaryDeep]}
        locations={[0, 0.3, 0.62, 1]}
        style={StyleSheet.absoluteFill}
      />

      <Animated.View style={[styles.topPill, { marginTop: insets.top + 24, opacity: fade }]}>
        <Text style={styles.topPillText}>WELCOME TO AURASTAY AI</Text>
      </Animated.View>

      <Animated.View
        style={[
          styles.content,
          { paddingBottom: insets.bottom + 32, opacity: fade, transform: [{ translateY }] },
        ]}
      >
        <View style={styles.brandMark}>
          <Text style={styles.brandMarkText}>A</Text>
        </View>
        <Text style={styles.title}>Your home{"\n"}away from home</Text>
        <Text style={styles.subtitle}>
          Enjoy your trip and make a thousand memories with us.
        </Text>

        <TouchableOpacity
          style={styles.cta}
          activeOpacity={0.85}
          onPress={() => router.replace("/landing")}
        >
          <Text style={styles.ctaText}>Get Started</Text>
        </TouchableOpacity>

        <View style={styles.progressTrack}>
          <Animated.View style={[styles.progressFill, { width: progressWidth }]} />
        </View>
      </Animated.View>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Brand.primaryDeep,
  },
  topPill: {
    alignSelf: "center",
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
  },
  topPillText: {
    color: Brand.surface,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 2,
  },
  content: {
    flex: 1,
    justifyContent: "flex-end",
    paddingHorizontal: 28,
  },
  brandMark: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: Brand.accent,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  brandMarkText: {
    color: Brand.primaryDeep,
    fontSize: 26,
    fontWeight: "800",
  },
  title: {
    color: Brand.surface,
    fontSize: 40,
    lineHeight: 46,
    fontWeight: "800",
    letterSpacing: -1,
  },
  subtitle: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 16,
    lineHeight: 23,
    marginTop: 12,
    maxWidth: 320,
  },
  cta: {
    marginTop: 28,
    backgroundColor: Brand.accent,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: "center",
  },
  ctaText: {
    color: Brand.primaryDeep,
    fontSize: 16,
    fontWeight: "800",
  },
  progressTrack: {
    height: 3,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.2)",
    marginTop: 20,
    overflow: "hidden",
  },
  progressFill: {
    height: 3,
    backgroundColor: Brand.accentSoft,
  },
});
