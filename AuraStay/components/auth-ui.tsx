import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import React, { ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  ImageBackground,
  ImageSourcePropType,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Brand } from '../constants/brand';

// Shared building blocks for the login and guest sign-in screens

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function AuthScaffold({
  title,
  subtitle,
  onBack,
  image = require('../assets/images/woodhouse.jpg'),
  children,
}: {
  title: string;
  subtitle: string;
  onBack?: () => void;
  image?: ImageSourcePropType;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <ImageBackground
          source={image}
          resizeMode="cover"
          style={[styles.hero, { paddingTop: insets.top + 12 }]}
        >
          <LinearGradient
            colors={['rgba(6,34,32,0.3)', 'rgba(6,34,32,0.6)', Brand.primaryDeep]}
            locations={[0, 0.55, 1]}
            style={StyleSheet.absoluteFill}
          />
          {onBack && (
            <TouchableOpacity
              style={styles.backButton}
              onPress={onBack}
              hitSlop={8}
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={20} color={Brand.surface} />
            </TouchableOpacity>
          )}
          <View style={styles.heroContent}>
            <View style={styles.brandRow}>
              <View style={styles.brandMark}>
                <Text style={styles.brandMarkText}>A</Text>
              </View>
              <Text style={styles.brandName}>AuraStay AI</Text>
            </View>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.subtitle}>{subtitle}</Text>
          </View>
        </ImageBackground>

        <View style={[styles.card, { paddingBottom: insets.bottom + 28 }]}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function AuthField({
  label,
  icon,
  secure,
  ...inputProps
}: TextInputProps & { label: string; icon: IconName; secure?: boolean }) {
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.inputBox, focused && styles.inputBoxFocused]}>
        <Ionicons name={icon} size={18} color={focused ? Brand.primary : Brand.subtle} />
        <TextInput
          placeholderTextColor={Brand.subtle}
          {...inputProps}
          style={styles.input}
          secureTextEntry={secure && hidden}
          onFocus={(e) => {
            setFocused(true);
            inputProps.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            inputProps.onBlur?.(e);
          }}
        />
        {secure && (
          <TouchableOpacity
            onPress={() => setHidden((value) => !value)}
            hitSlop={8}
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
          >
            <Ionicons name={hidden ? 'eye-outline' : 'eye-off-outline'} size={18} color={Brand.muted} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

interface ButtonProps {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
}

export function PrimaryButton({
  title,
  onPress,
  loading,
  disabled,
  icon = 'arrow-forward',
}: ButtonProps & { icon?: IconName }) {
  const inactive = loading || disabled;
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      disabled={inactive}
      style={[styles.primaryButton, inactive && styles.dimmed]}
    >
      {loading ? (
        <ActivityIndicator color={Brand.accentSoft} />
      ) : (
        <>
          <Text style={styles.primaryButtonText}>{title}</Text>
          <Ionicons name={icon} size={18} color={Brand.accentSoft} />
        </>
      )}
    </TouchableOpacity>
  );
}

export function SecondaryButton({
  title,
  onPress,
  loading,
  disabled,
  icon,
}: ButtonProps & { icon: IconName }) {
  const inactive = loading || disabled;
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onPress}
      disabled={inactive}
      style={[styles.secondaryButton, inactive && styles.dimmed]}
    >
      {loading ? (
        <ActivityIndicator color={Brand.primary} />
      ) : (
        <>
          <Ionicons name={icon} size={18} color={Brand.body} />
          <Text style={styles.secondaryButtonText}>{title}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

export function OrDivider({ label }: { label: string }) {
  return (
    <View style={styles.dividerRow}>
      <View style={styles.dividerLine} />
      <Text style={styles.dividerText}>{label}</Text>
      <View style={styles.dividerLine} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: Brand.surface,
  },
  scroll: {
    flexGrow: 1,
  },
  hero: {
    minHeight: 310,
    paddingHorizontal: 24,
    paddingBottom: 56,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroContent: {
    marginTop: 'auto',
    paddingTop: 24,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  brandMark: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: Brand.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  brandMarkText: {
    color: Brand.primaryDeep,
    fontSize: 18,
    fontWeight: '800',
  },
  brandName: {
    color: Brand.accentSoft,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  title: {
    color: Brand.surface,
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  subtitle: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 15,
    lineHeight: 21,
    marginTop: 6,
  },
  card: {
    flexGrow: 1,
    marginTop: -28,
    backgroundColor: Brand.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 24,
    paddingTop: 28,
  },
  field: {
    marginBottom: 16,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: Brand.body,
    marginBottom: 8,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderColor: Brand.border,
    borderRadius: 14,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 14,
  },
  inputBoxFocused: {
    borderColor: Brand.primary,
    backgroundColor: Brand.surface,
  },
  input: {
    flex: 1,
    paddingVertical: 14,
    fontSize: 15,
    color: Brand.ink,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Brand.primaryDark,
    borderRadius: 14,
    paddingVertical: 16,
  },
  primaryButtonText: {
    color: Brand.accentSoft,
    fontSize: 16,
    fontWeight: '700',
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderColor: Brand.border,
    borderRadius: 14,
    paddingVertical: 14,
    backgroundColor: Brand.surface,
  },
  secondaryButtonText: {
    color: Brand.body,
    fontSize: 15,
    fontWeight: '600',
  },
  dimmed: {
    opacity: 0.6,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 22,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: Brand.border,
  },
  dividerText: {
    marginHorizontal: 12,
    color: Brand.subtle,
    fontSize: 13,
    fontWeight: '500',
  },
});