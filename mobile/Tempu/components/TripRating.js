import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button } from './ui';
import { colors, radius, spacing } from '../theme';
import { fonts, type } from '../theme/type';
import { REVIEW_TAGS } from '../utils/reviewTags';

const LABEL = ['', 'Bad', 'Not great', 'Okay', 'Good', 'Great'];
const STAR = '#E8A317';

// Post-trip rating, used by both sides (rider rates driver, driver rates
// rider). `about` is who is being rated ('driver' or 'rider') and picks the
// quick tags. `submit(score, note, tags)` must hit the API and may throw; "already
// rated" is treated as done so a retry after a lost response doesn't trap
// the user on this screen.
export default function TripRating({ title, name, about = 'driver', submit, onDone }) {
  const [score, setScore] = useState(0);
  const [note, setNote] = useState('');
  const [tags, setTags] = useState([]);
  // 4-5 stars: what went well. 1-3 stars: what went wrong.
  const tagSet = REVIEW_TAGS[about] || REVIEW_TAGS.driver;
  const options = score >= 4 ? tagSet.good : tagSet.bad;
  const rate = (n) => {
    // Switching between good and bad drops tags from the other list.
    if ((n >= 4) !== (score >= 4)) setTags([]);
    setScore(n);
  };
  const toggle = (t) => setTags((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (!score || busy) return;
    setBusy(true);
    try {
      await submit(score, note.trim(), tags);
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
            onPress={() => rate(n)}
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
        <>
          <Text style={styles.tagHead}>{score >= 4 ? 'What went well?' : 'What went wrong?'}</Text>
          <View style={styles.tags}>
            {options.map((t) => {
              const on = tags.includes(t);
              return (
                <Pressable
                  key={t}
                  onPress={() => toggle(t)}
                  style={[styles.tag, on && styles.tagOn]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                >
                  <Text style={[styles.tagText, on && styles.tagTextOn]}>{t}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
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
  tagHead: { ...type.eyebrow, color: colors.textMuted, marginBottom: 10 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: spacing.md },
  tag: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tagOn: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  tagText: { fontFamily: fonts.body, fontSize: 13, color: colors.text },
  tagTextOn: { color: colors.primaryDark, fontFamily: fonts.bodyBold },
  label: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted, marginTop: 6, marginBottom: spacing.md },
  note: {
    minHeight: 64,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: fonts.body,
    fontSize: 14,
    color: colors.text,
    backgroundColor: colors.surface,
    textAlignVertical: 'top',
    marginBottom: spacing.md,
  },
});
