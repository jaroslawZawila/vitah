import {
  View,
  Text,
  TextInput,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ActivityIndicator,
  Linking,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useEffect, useRef, useState } from "react";
import { Redirect } from "expo-router";
import { useAuth } from "../lib/auth";
import { useI18n, type MessageKey } from "../lib/i18n";
import { PRIVACY_URL } from "../constants/links";
import { colors, type } from "../constants/theme";
import { Button } from "../components/button";

/**
 * What to say for each way a sign-in fails: only a rejected email or password
 * reads as one. Anything else the server may answer is "couldn't sign in".
 */
const SIGN_IN_ERRORS = new Map<string, MessageKey>([
  ["invalid_credentials", "signIn.invalidCredentials"],
  ["unauthorized", "signIn.invalidCredentials"],
  ["too_many_attempts", "signIn.tooManyAttempts"],
  ["network_error", "signIn.networkError"],
  ["timeout", "signIn.timeout"],
  ["server_error", "signIn.serverError"],
]);

export default function SignInScreen() {
  const {
    signIn,
    signInWithBiometrics,
    biometric,
    signedOut,
    token,
    isLoading: authLoading,
  } = useAuth();
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const privacyUrl = PRIVACY_URL;

  // With biometric sign-in on, ask straight away (once) when the app opens
  // signed out, but not right after the client signs out themselves.
  const asked = useRef(false);
  useEffect(() => {
    if (!authLoading && !token && biometric && !signedOut && !asked.current) {
      asked.current = true;
      void handleBiometricSignIn();
    }
  });

  async function handleBiometricSignIn() {
    setError("");
    const result = await signInWithBiometrics(t("signIn.biometricPrompt"));
    if (result.error === "expired") setError(t("signIn.sessionExpired"));
  }

  if (authLoading) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator color={colors.verdeOliva} size="large" />
      </View>
    );
  }

  if (token) {
    return <Redirect href="/" />;
  }

  async function handleSignIn() {
    if (!email.trim() || !password) {
      setError(t("signIn.missingFields"));
      return;
    }
    setLoading(true);
    setError("");
    try {
      const result = await signIn(email.trim(), password);
      if (result.error) setError(t(SIGN_IN_ERRORS.get(result.error) ?? "signIn.failed"));
    } catch {
      // E.g. the phone couldn't save the session: never leave the button spinning.
      setError(t("signIn.failed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View style={styles.inner}>
          {/* Logo */}
          <View style={styles.logoSection}>
            <Text style={styles.logo}>ViTAH</Text>
            <Text style={styles.tagline}>{t("signIn.tagline")}</Text>
          </View>

          {/* Form */}
          <View style={styles.form}>
            <TextInput
              style={styles.input}
              placeholder={t("signIn.email")}
              placeholderTextColor={colors.muted}
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!loading}
              returnKeyType="next"
            />
            <TextInput
              style={styles.input}
              placeholder={t("signIn.password")}
              placeholderTextColor={colors.muted}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              editable={!loading}
              returnKeyType="go"
              onSubmitEditing={handleSignIn}
            />

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <Button
              title={t("signIn.submit")}
              onPress={handleSignIn}
              loading={loading}
              style={{ marginTop: 4 }}
            />
            {biometric && (
              <Button
                title={t("signIn.biometric")}
                variant="secondary"
                onPress={() => void handleBiometricSignIn()}
              />
            )}

            {/* A-Login.dc.html. The platform sends no reset emails: the builder sets a new password. */}
            <Pressable
              onPress={() => setForgotOpen((open) => !open)}
              accessibilityRole="button"
              accessibilityState={{ expanded: forgotOpen }}
              style={({ pressed }) => [styles.forgot, pressed && { opacity: 0.6 }]}
            >
              <Text style={styles.forgotText}>{t("account.forgotPassword")}</Text>
            </Pressable>
            {forgotOpen && (
              <Text accessibilityLiveRegion="polite" style={styles.forgotHelp}>
                {t("account.forgotPasswordHelp")}
              </Text>
            )}
          </View>
        </View>

        {/* The privacy policy, before the client gives their details (the stores ask for it); only when the build sets it. */}
        {privacyUrl && (
          <Pressable
            onPress={() => void Linking.openURL(privacyUrl).catch(() => {})}
            accessibilityRole="link"
            style={({ pressed }) => [styles.privacy, pressed && { opacity: 0.6 }]}
          >
            <Text style={styles.privacyText}>{t("account.privacy")}</Text>
          </Pressable>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.grafito,
  },
  splash: {
    flex: 1,
    backgroundColor: colors.grafito,
    justifyContent: "center",
    alignItems: "center",
  },
  kav: {
    flex: 1,
  },
  inner: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  logoSection: {
    alignItems: "center",
    marginBottom: 64,
  },
  logo: {
    color: colors.blancoCalido,
    fontSize: 48,
    fontWeight: "300",
    letterSpacing: 14,
    marginBottom: 10,
  },
  tagline: {
    color: colors.muted,
    fontSize: 10,
    letterSpacing: 3,
    textTransform: "uppercase",
  },
  form: {
    gap: 12,
  },
  input: {
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 14,
    color: colors.blancoCalido,
    fontSize: 16,
  },
  errorText: {
    color: colors.error,
    fontSize: 13,
    textAlign: "center",
  },
  forgot: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  forgotText: {
    color: colors.verdeOlivaLight,
    fontSize: 14,
  },
  forgotHelp: {
    ...type.meta,
    textAlign: "center",
  },
  privacy: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  privacyText: {
    ...type.meta,
    textDecorationLine: "underline",
  },
});
