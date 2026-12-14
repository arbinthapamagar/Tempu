import { useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { colors } from '../theme/colors';
import { fonts } from '../theme/type';

const GENDER_OPTIONS = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
];

export default function RegisterScreen({ onBack, onGoToLogin, onRegistered }) {
  const { register } = useAuth();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [gender, setGender] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const validate = () => {
    if (!name.trim()) return 'Please enter your full name.';
    if (!phone.trim()) return 'Phone number is required.';
    if (phone.trim().length < 7) return 'That phone number looks too short.';
    if (email.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email.trim())) return 'Email format does not look right.';
    }
    if (!gender) return 'Please choose a gender.';
    if (password.length < 8) return 'Password must be at least 8 characters.';
    if (password !== confirmPassword) return 'Passwords do not match.';
    return '';
  };

  const handleRegister = async () => {
    setError('');
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      await register({
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        gender,
        password,
        confirmPassword,
      });
      onRegistered(phone.trim());
    } catch (err) {
      setError(err.message || 'Registration failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {onBack && (
          <Pressable onPress={onBack} style={styles.back} hitSlop={12}>
            <View style={styles.backArrow} />
          </Pressable>
        )}
        <View style={styles.header}>
          <Image source={require('../assets/logo-wordmark.png')} style={styles.brand} resizeMode="contain" />
          <Text style={styles.title}>Create your account</Text>
          <Text style={styles.subtitle}>
            It only takes a minute. Your phone number will be used to sign in.
          </Text>
        </View>

        <View style={styles.form}>
          <View style={styles.field}>
            <Text style={styles.label}>Full name</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Your name"
              autoComplete="name"
              textContentType="name"
              placeholderTextColor={colors.textFaint}
              style={styles.input}
              autoCapitalize="words"
              editable={!submitting}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Phone number</Text>
            <TextInput
              value={phone}
              onChangeText={(v) => setPhone(v.replace(/\D/g, ''))} // digits only
              placeholder="98XXXXXXXX"
              autoComplete="tel"
              textContentType="telephoneNumber"
              placeholderTextColor={colors.textFaint}
              keyboardType="phone-pad"
              inputMode="numeric"
              maxLength={10}
              style={styles.input}
              editable={!submitting}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>
              Email <Text style={styles.optional}>(optional)</Text>
            </Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              autoComplete="email"
              textContentType="emailAddress"
              placeholderTextColor={colors.textFaint}
              keyboardType="email-address"
              autoCapitalize="none"
              style={styles.input}
              editable={!submitting}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Gender</Text>
            <View style={styles.genderRow}>
              {GENDER_OPTIONS.map((opt) => {
                const selected = gender === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => setGender(opt.value)}
                    style={[styles.genderChip, selected && styles.genderChipSelected]}
                    disabled={submitting}
                  >
                    <Text
                      style={[
                        styles.genderChipText,
                        selected && styles.genderChipTextSelected,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Password</Text>
            <View style={styles.passwordRow}>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="At least 8 characters"
                autoComplete="new-password"
                textContentType="newPassword"
                placeholderTextColor={colors.textFaint}
                secureTextEntry={!showPassword}
                style={[styles.input, styles.passwordInput]}
                editable={!submitting}
              />
              <Pressable
                onPress={() => setShowPassword((v) => !v)}
                style={styles.toggle}
                hitSlop={8}
              >
                <Text style={styles.toggleText}>
                  {showPassword ? 'Hide' : 'Show'}
                </Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Confirm password</Text>
            <TextInput
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="Re-enter password"
              autoComplete="new-password"
              textContentType="newPassword"
              placeholderTextColor={colors.textFaint}
              secureTextEntry={!showPassword}
              style={styles.input}
              editable={!submitting}
            />
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Pressable
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.primaryButtonPressed,
              submitting && styles.primaryButtonDisabled,
            ]}
            onPress={handleRegister}
            disabled={submitting}
          >
            <Text style={styles.primaryButtonText}>
              {submitting ? 'Creating account…' : 'Create account'}
            </Text>
          </Pressable>

          <Text style={styles.legal}>
            By continuing, you agree to our Terms of Service and Privacy Policy.
          </Text>
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerText}>Already have an account?</Text>
          <Pressable onPress={onGoToLogin} hitSlop={8}>
            <Text style={styles.footerLink}>Sign in</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 40,
  },
  // Same back control as the OTP screen (iOS has no hardware back).
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  backArrow: {
    width: 10,
    height: 10,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    borderColor: colors.text,
    transform: [{ rotate: '45deg' }],
    marginLeft: 4,
  },
  header: { marginBottom: 28 },
  // logo-wordmark.png is 1266x358 (~3.5:1), same size as the other auth screens.
  brand: {
    height: 30,
    width: 114,
    marginBottom: 20,
  },
  title: {
    color: colors.text,
    fontSize: 28,
    fontFamily: fonts.displayBold,
    letterSpacing: -0.5,
    marginBottom: 6,
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 15,
    fontFamily: fonts.body,
    lineHeight: 22,
  },
  form: { marginBottom: 16 },
  field: { marginBottom: 16 },
  label: {
    color: colors.textMuted,
    fontSize: 13,
    fontFamily: fonts.bodySemibold,
    marginBottom: 6,
  },
  optional: {
    color: colors.textFaint,
    fontFamily: fonts.bodyRegular,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    fontFamily: fonts.body,
    color: colors.text,
  },
  genderRow: { flexDirection: 'row', gap: 8 },
  genderChip: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  genderChipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  genderChipText: { color: colors.textMuted, fontSize: 14, fontFamily: fonts.body },
  genderChipTextSelected: { color: colors.primaryDark, fontFamily: fonts.bodySemibold },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  passwordInput: { flex: 1, paddingRight: 60 },
  toggle: {
    position: 'absolute',
    right: 12,
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  toggleText: { color: colors.text, fontSize: 13, fontFamily: fonts.bodySemibold },
  error: { color: colors.danger, fontSize: 13, fontFamily: fonts.body, marginBottom: 12 },
  primaryButton: {
    backgroundColor: colors.primary,
    paddingVertical: 16,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  primaryButtonPressed: { backgroundColor: colors.primaryDark },
  primaryButtonDisabled: { opacity: 0.6 },
  primaryButtonText: { color: '#ffffff', fontSize: 16, fontFamily: fonts.bodyBold },
  legal: {
    color: colors.textFaint,
    fontSize: 12,
    fontFamily: fonts.body,
    textAlign: 'center',
    marginTop: 14,
    lineHeight: 17,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    marginTop: 16,
  },
  footerText: { color: colors.textMuted, fontSize: 14, fontFamily: fonts.body },
  footerLink: { color: colors.primaryDark, fontSize: 14, fontFamily: fonts.bodyBold },
});
