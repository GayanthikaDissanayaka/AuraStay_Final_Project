import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import React from "react";
import {
  ImageBackground,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Brand } from "../constants/brand";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const ACTIONS: {
  key: string;
  icon: IconName;
  title: string;
  description: string;
  route: string;
  variant: "primary" | "glass" | "outline";
}[] = [
  {
    key: "browse",
    icon: "search",
    title: "Browse Hotels",
    description: "Explore resorts and stays across Sri Lanka",
    route: "/browsehotel",
    variant: "primary",
  },
  {
    key: "guest",
    icon: "person-outline",
    title: "Guest Login",
    description: "Your bookings, room pass and hotel services",
    route: "/guest",
    variant: "glass",
  },
  {
    key: "admin",
    icon: "business-outline",
    title: "Register Your Hotel",
    description: "List your property and manage operations",
    route: "/RegisterHotel",
    variant: "outline",
  },
];

export default function LandingScreen() {
  const insets = useSafeAreaInsets();

  return (
    <ImageBackground
      source={require("../assets/images/woodhouse.jpg")}
      style={styles.container}
      resizeMode="cover"
    >
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <LinearGradient
        colors={["rgba(6,34,32,0.35)", "rgba(6,34,32,0.55)", Brand.primaryDeep]}
        locations={[0, 0.45, 0.85]}
        style={StyleSheet.absoluteFill}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 28 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.brandRow}>
          <View style={styles.brandMark}>
            <Text style={styles.brandMarkText}>A</Text>
          </View>
          <View>
            <Text style={styles.brandName}>AuraStay AI</Text>
            <Text style={styles.brandTag}>Contactless Hotel Experience</Text>
          </View>
        </View>

        <View style={styles.hero}>
          <Text style={styles.heroTitle}>Find your stay,{"\n"}live the moment.</Text>
          <Text style={styles.heroSubtitle}>
            Book rooms, unlock your digital room pass and order hotel services, all from your phone.
          </Text>
        </View>

        <View style={styles.actions}>
          {ACTIONS.map((action) => {
            const primary = action.variant === "primary";
            return (
              <TouchableOpacity
                key={action.key}
                activeOpacity={0.85}
                onPress={() => router.push(action.route as any)}
                style={[styles.card, styles[action.variant]]}
              >
                <View style={[styles.cardIcon, primary && styles.cardIconPrimary]}>
                  <Ionicons
                    name={action.icon}
                    size={22}
                    color={primary ? Brand.accent : Brand.surface}
                  />
                </View>
                <View style={styles.cardText}>
                  <Text style={[styles.cardTitle, primary && styles.cardTitlePrimary]}>
                    {action.title}
                  </Text>
                  <Text style={[styles.cardDescription, primary && styles.cardDescriptionPrimary]}>
                    {action.description}
                  </Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={20}
                  color={primary ? Brand.primaryDeep : "rgba(255,255,255,0.8)"}
                />
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Brand.primaryDeep,
  },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 22,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  brandMark: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: Brand.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  brandMarkText: {
    color: Brand.primaryDeep,
    fontSize: 22,
    fontWeight: "800",
  },
  brandName: {
    color: Brand.surface,
    fontSize: 18,
    fontWeight: "800",
  },
  brandTag: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 12,
    marginTop: 2,
  },
  hero: {
    marginTop: "auto",
    paddingTop: 48,
    marginBottom: 28,
  },
  heroTitle: {
    color: Brand.surface,
    fontSize: 36,
    lineHeight: 42,
    fontWeight: "800",
    letterSpacing: -0.8,
  },
  heroSubtitle: {
    color: "rgba(255,255,255,0.82)",
    fontSize: 15,
    lineHeight: 22,
    marginTop: 12,
  },
  actions: {
    gap: 12,
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    borderRadius: 20,
    padding: 16,
  },
  primary: {
    backgroundColor: Brand.accent,
  },
  glass: {
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
  },
  outline: {
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
  },
  cardIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  cardIconPrimary: {
    backgroundColor: Brand.primaryDeep,
  },
  cardText: {
    flex: 1,
  },
  cardTitle: {
    color: Brand.surface,
    fontSize: 17,
    fontWeight: "700",
  },
  cardTitlePrimary: {
    color: Brand.primaryDeep,
  },
  cardDescription: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 13,
    marginTop: 3,
  },
  cardDescriptionPrimary: {
    color: "rgba(6,34,32,0.75)",
  },
});
