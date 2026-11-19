import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button } from './ui';
import { colors, radius, spacing } from '../theme';
import { fonts } from '../theme/type';

const LABEL = ['', 'Bad', 'Not great', 'Okay', 'Good', 'Great'];
const STAR = '#E8A317';

// Post-trip rating, used by both sides (rider rates driver, driver rates
// rider). `submit(score, note)` must hit the API and may throw; "already
// rated" is treated as done so a retry after a lost response doesn't trap
// the user on this screen.
export default function TripRating({ title, name, submit, onDone }) {
  const [score, setScore] = useState(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (!score || busy) return;
    setBusy(true);
    try {
      await submit(score, note.trim());
      onDone();
    } catch (err) {
      if (/already rated/i.test(err?.message || '')) onDone();
      else Alert.alert('Could not send rating', err?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{title}</Text>
      {name ? <Text style={styles.name}>{name}</Text> : null}
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable
            key={n}
            onPress={() => setScore(n)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}
          >
            <Ionicons
              name={n <= score ? 'star' : 'star-outline'}
              size={34}
              color={n <= score ? STAR : colors.textFaint}
            />
          </Pressable>
        ))}
      </View>
      <Text style={styles.label}>{score ? LABEL[score] : 'Tap to rate'}</Text>
      {score ? (
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="Add a note (optional)"
          placeholderTextColor={colors.textFaint}
          style={styles.note}
          maxLength={300}
          multiline
        />
      ) : null}
      <Button label={busy ? 'Sending…' : 'Submit'} onPress={send} disabled={!score || busy} />
      <Button label="Skip" variant="ghost" onPress={onDone} disabled={busy} style={{ marginTop: spacing.xs }} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: spacing.md },
  title: { fontFamily: fonts.bodyBold, fontSize: 16, color: colors.text },
  name: { fontFamily: fonts.body, fontSize: 14, color: colors.textMuted, marginTop: 2 },
  stars: { flexDirection: 'row', gap: 10, marginTop: spacing.md },
  label: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted, marginTop: 6, marginBottom: spacing.md },
  note: {
    minHeight: 64,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.body,
    fontSize: 14,
    color: colors.text,
    backgroundColor: colors.surface,
    textAlignVertical: 'top',
    marginBottom: spacing.md,
  },
});
