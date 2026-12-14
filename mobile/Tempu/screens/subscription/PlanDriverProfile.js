// Full profile of a driver on the passenger's monthly plan: photo, level and
// rating, vehicle and its photos, Tempu-checked documents (police report,
// licence...), what other riders said, and how they did on this plan.
import { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { userApi } from '../../api/user.api';
import { colors, radius, spacing, type } from '../../theme';

const ROLE = { main: 'Your driver', backup: 'Backup driver', cover: 'Cover driver' };
const STATUS = {
  approved: { text: 'Checked by Tempu', color: colors.success, icon: 'shield-checkmark' },
  pending: { text: 'Being checked', color: colors.warn || colors.textMuted, icon: 'time-outline' },
  rejected: { text: 'Not accepted', color: colors.danger, icon: 'close-circle-outline' },
  expired: { text: 'Expired', color: colors.danger, icon: 'alert-circle-outline' },
  missing: { text: 'Not uploaded', color: colors.textMuted, icon: 'remove-circle-outline' },
};

function fmt(d) {
  if (!d) return null;
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function PlanDriverProfile({ planId, driverId, visible, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!visible || !driverId) return;
    setData(null);
    setError(null);
    userApi.getPlanDriverProfile(planId, driverId)
      .then((r) => setData(r.data))
      .catch((e) => setError(e?.message || 'Could not load the driver'));
  }, [visible, planId, driverId]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.header}>
          <Pressable onPress={onClose} hitSlop={10} style={styles.back}>
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </Pressable>
          <Text style={styles.headerTitle}>Driver profile</Text>
          <View style={{ width: 40 }} />
        </View>

        {error ? (
          <Text style={[styles.muted, { padding: spacing.xl }]}>{error}</Text>
        ) : !data ? (
          <ActivityIndicator style={{ marginTop: spacing.xxl }} color={colors.text} />
        ) : (
          <ScrollView contentContainerStyle={styles.scroll}>
            <Top d={data} />
            <Stats d={data} />
            <Section title="Vehicle"><Vehicle v={data.vehicle} /></Section>
            <Section title="Documents checked by Tempu">
              <Docs d={data} />
            </Section>
            {(data.reviews.recent.length > 0 || data.reviews.topTags.length > 0) && (
              <Section title="What riders say"><Reviews r={data.reviews} /></Section>
            )}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

function Top({ d }) {
  return (
    <View style={styles.top}>
      {d.photo ? (
        <Image source={{ uri: d.photo }} style={styles.avatar} />
      ) : (
        <View style={[styles.avatar, styles.avatarEmpty]}><Ionicons name="person" size={34} color={colors.textMuted} /></View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={styles.role}>{ROLE[d.role] || 'Driver'}</Text>
        <Text style={styles.name}>{d.name}</Text>
        <View style={styles.badges}>
          <View style={styles.levelPill}><Text style={styles.levelText}>{d.level?.name || 'Basic'}</Text></View>
          {d.approved && (
            <View style={styles.okPill}>
              <Ionicons name="shield-checkmark" size={12} color={colors.success} />
              <Text style={styles.okText}>Approved driver</Text>
            </View>
          )}
        </View>
        <Text style={styles.muted}>With Tempu since {fmt(d.memberSince)}</Text>
      </View>
      {!!d.phone && (
        <Pressable style={styles.call} onPress={() => Linking.openURL(`tel:${d.phone}`)} hitSlop={6}>
          <Ionicons name="call" size={18} color="#fff" />
        </Pressable>
      )}
    </View>
  );
}

function Stats({ d }) {
  const items = [
    { value: d.totalRatings ? `★ ${Number(d.rating).toFixed(1)}` : 'New', label: d.totalRatings ? `${d.totalRatings} ratings` : 'No ratings yet' },
    { value: String(d.totalRides), label: 'Rides' },
    { value: String(d.cancelledRides), label: 'Cancelled' },
    { value: String(d.onThisPlan?.missedRides ?? 0), label: 'Missed on your plan' },
  ];
  return (
    <View style={styles.stats}>
      {items.map((s) => (
        <View key={s.label} style={styles.stat}>
          <Text style={styles.statValue}>{s.value}</Text>
          <Text style={styles.statLabel} numberOfLines={2}>{s.label}</Text>
        </View>
      ))}
    </View>
  );
}

function Section({ title, children }) {
  return (
    <View style={{ marginTop: spacing.xl }}>
      <Text style={styles.section}>{title}</Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

function Vehicle({ v }) {
  const line = [v.color, v.model, v.year].filter(Boolean).join(' · ');
  return (
    <View style={{ padding: spacing.lg, gap: spacing.sm }}>
      <Text style={styles.plate}>{v.plate || '-'}</Text>
      {!!line && <Text style={styles.muted}>{line}</Text>}
      {v.photos?.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm, marginTop: spacing.xs }}>
          {v.photos.map((p) => (
            <Pressable key={p.url} onPress={() => Linking.openURL(p.url)}>
              <Image source={{ uri: p.url }} style={styles.carPhoto} />
              <Text style={styles.photoLabel}>{p.side.replace('Vehicle ', '')}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function Docs({ d }) {
  return (
    <View>
      {d.documents.map((doc, i) => {
        const st = STATUS[doc.status] || STATUS.missing;
        const extra = doc.type === 'driving_license' && d.licence?.number
          ? `No. ${d.licence.number}${d.licence.expiry ? ` · valid to ${fmt(d.licence.expiry)}` : ''}`
          : doc.expiresAt ? `Valid to ${fmt(doc.expiresAt)}` : null;
        return (
          <View key={doc.type} style={[styles.docRow, i === d.documents.length - 1 && { borderBottomWidth: 0 }]}>
            <Ionicons name={st.icon} size={20} color={st.color} />
            <View style={{ flex: 1 }}>
              <Text style={styles.docName}>{doc.label}</Text>
              <Text style={[styles.docStatus, { color: st.color }]}>
                {st.text}{doc.verifiedAt ? ` on ${fmt(doc.verifiedAt)}` : ''}
              </Text>
              {!!extra && <Text style={styles.muted}>{extra}</Text>}
              {doc.private && doc.status === 'approved' && (
                <Text style={styles.muted}>Kept private: Tempu checked it, the card itself isn't shared.</Text>
              )}
            </View>
            {doc.url ? (
              <Pressable style={styles.viewBtn} onPress={() => Linking.openURL(doc.url)} hitSlop={6}>
                <Ionicons name={doc.isPdf ? 'document-text-outline' : 'image-outline'} size={14} color={colors.text} />
                <Text style={styles.viewText}>View</Text>
              </Pressable>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function Reviews({ r }) {
  return (
    <View style={{ padding: spacing.lg, gap: spacing.md }}>
      {r.topTags.length > 0 && (
        <View style={styles.tags}>
          {r.topTags.map((t) => (
            <View key={t.tag} style={styles.tag}><Text style={styles.tagText}>{t.tag} · {t.n}</Text></View>
          ))}
        </View>
      )}
      {r.recent.filter((x) => x.comment).slice(0, 6).map((x, i) => (
        <View key={i} style={styles.review}>
          <Text style={styles.reviewStars}>{'★'.repeat(x.rating)}<Text style={styles.muted}>  {fmt(x.at)}</Text></Text>
          <Text style={styles.reviewText}>{x.comment}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xl, paddingVertical: spacing.md },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { ...type.h2, color: colors.text },
  scroll: { padding: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.xxxl },
  muted: { ...type.small, color: colors.textMuted },

  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  avatar: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.surfaceMuted },
  avatarEmpty: { alignItems: 'center', justifyContent: 'center' },
  role: { ...type.eyebrow, color: colors.textMuted },
  name: { ...type.h1, color: colors.text },
  badges: { flexDirection: 'row', gap: spacing.sm, marginVertical: spacing.xs },
  levelPill: { paddingHorizontal: spacing.sm + 2, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: colors.primarySoft },
  levelText: { ...type.micro, color: colors.primaryDark },
  okPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.sm + 2, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: colors.successSoft },
  okText: { ...type.micro, color: colors.success },
  call: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },

  stats: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xl },
  stat: { flex: 1, paddingVertical: spacing.lg, paddingHorizontal: spacing.sm, borderRadius: radius.xl, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center' },
  statValue: { ...type.h2, color: colors.text },
  statLabel: { ...type.micro, color: colors.textMuted, textAlign: 'center', marginTop: 2 },

  section: { ...type.eyebrow, color: colors.textMuted, marginBottom: spacing.sm },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, overflow: 'hidden' },
  plate: { ...type.h2, color: colors.text },
  carPhoto: { width: 120, height: 84, borderRadius: radius.md, backgroundColor: colors.surfaceMuted },
  photoLabel: { ...type.micro, color: colors.textMuted, marginTop: 4 },

  docRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, padding: spacing.lg, borderBottomWidth: 1, borderBottomColor: colors.divider },
  docName: { ...type.bodyBold, color: colors.text },
  docStatus: { ...type.small, marginTop: 1 },
  viewBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 2, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
  viewText: { ...type.caption, color: colors.text },

  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tag: { paddingHorizontal: spacing.md, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colors.surfaceMuted },
  tagText: { ...type.caption, color: colors.text },
  review: { gap: 2 },
  reviewStars: { ...type.caption, color: colors.warn || colors.text },
  reviewText: { ...type.small, color: colors.text },
});
