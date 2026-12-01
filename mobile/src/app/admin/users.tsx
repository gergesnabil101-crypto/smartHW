import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { Screen } from '../../components/Screen';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { Loading, EmptyState, ErrorState } from '../../components/Feedback';
import { listAdminUsers, adminUpdateUser, adminDeleteUser } from '../../lib/services';
import { useAuth } from '../../store/AuthContext';
import { colors, radius, typography } from '../../theme';

interface AdminUser {
  id?: string;
  uid?: string;
  name?: string;
  email?: string;
  phone?: string;
  subject?: string;
  role?: string;
  admin?: boolean;
  subscription_type?: string;
  subscription_status?: string;
  is_suspended?: boolean;
  tokens_used?: number;
  tokens_used_today?: number;
  tokens_used_total?: number;
  extra_tokens?: number;
  remaining_tokens?: number;
  custom_tokens_millions?: number;
  subscription_end_date?: string;
  trial_extended_until?: string;
  isPendingRequestOnly?: boolean;
  created_at?: string;
}

const DAY_MS = 86400000;
const endDateOf = (u: AdminUser): Date | null => {
  const d = u.subscription_end_date ? new Date(u.subscription_end_date) : null;
  return d && !isNaN(d.getTime()) ? d : null;
};
const daysLeft = (u: AdminUser): number | null => {
  const end = endDateOf(u);
  if (!end) return null;
  return Math.ceil((end.getTime() - Date.now()) / DAY_MS);
};
const isExpired = (u: AdminUser): boolean => {
  const days = daysLeft(u);
  return u.subscription_status === 'expired' || (days !== null && days < 0);
};

const STATUS_LABEL: Record<string, string> = {
  active: 'نشط', trial: 'تجريبي', expired: 'منتهي', admin: 'مدير', pending: 'معلق',
};

export default function AdminUsersScreen() {
  const { user, profile, initialized } = useAuth();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<'trial' | 'active' | 'closed'>('active');
  const [tokenTarget, setTokenTarget] = useState<AdminUser | null>(null);
  const [tokenAmount, setTokenAmount] = useState('');
  const [actTarget, setActTarget] = useState<AdminUser | null>(null);
  const [actModel, setActModel] = useState<'flash' | 'pro'>('flash');
  const [actDays, setActDays] = useState(30);
  const [actMillions, setActMillions] = useState(1);

  const isAdmin = profile?.isAdmin === true || profile?.role === 'admin';

  const load = useCallback(async () => {
    setError('');
    try {
      setUsers(await listAdminUsers());
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل المستخدمين.');
      setUsers([]);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Mirrors the server's triage in auditAndSyncAllPlatformUsersServer: a trial
  // account only counts while inside its 5-day window (created_at + 5d, or
  // trial_extended_until) — expired trials fall to closed, not trial.
  const TRIAL_DAYS = 5;
  const trialEndOf = (u: AdminUser): Date | null => {
    if (u.trial_extended_until) {
      const ext = new Date(u.trial_extended_until);
      if (!isNaN(ext.getTime())) return ext;
    }
    const c = u.created_at ? new Date(u.created_at) : null;
    return c && !isNaN(c.getTime()) ? new Date(c.getTime() + TRIAL_DAYS * DAY_MS) : null;
  };
  const categoryOf = (u: AdminUser): 'trial' | 'active' | 'closed' => {
    if (u.is_suspended) return 'closed';
    const s = (u.subscription_status || '').toLowerCase();
    if (s === 'inactive' || s === 'cancelled' || s === 'expired') return 'closed';
    if (s === 'admin' || u.admin === true || u.role === 'admin') return 'active';
    const end = endDateOf(u);
    // A recorded end date in the past means expired even if status still says 'active'.
    if ((end && end.getTime() >= Date.now()) || (s === 'active' && !end)) return 'active';
    if (u.isPendingRequestOnly || s === 'pending' || s === 'pending_approval') return 'trial';
    const tEnd = trialEndOf(u);
    if (!tEnd || Date.now() <= tEnd.getTime()) return 'trial';
    return 'closed';
  };

  const counts = useMemo(() => {
    const c = { trial: 0, active: 0, closed: 0 };
    (users || []).forEach((u) => { c[categoryOf(u)]++; });
    return c;
  }, [users]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = (users || []).filter((u) => categoryOf(u) === tab);
    if (!q) return list;
    return list.filter((u) => `${u.name} ${u.email} ${u.phone || ''} ${u.subject || ''}`.toLowerCase().includes(q));
  }, [users, search, tab]);

  const toggleSuspend = async (u: AdminUser) => {
    const uid = u.uid || u.id;
    if (!uid) return;
    const next = !u.is_suspended;
    setBusyId(uid);
    try {
      await adminUpdateUser(uid, u.email, { is_suspended: next });
      setUsers((p) => p?.map((x) => ((x.uid || x.id) === uid ? { ...x, is_suspended: next } : x)) || []);
    } catch (e: any) {
      Alert.alert('خطأ', e?.message || 'فشل تحديث الحساب.');
    } finally {
      setBusyId(null);
    }
  };

  const resetAccount = (u: AdminUser) => {
    const uid = u.uid || u.id;
    if (!uid) return;
    Alert.alert('تصفير الحساب', `تصفير استهلاك التوكنز لـ ${u.name || u.email}؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'تصفير', onPress: async () => {
          setBusyId(uid);
          try {
            await adminUpdateUser(uid, u.email, { tokens_used: 0, tokens_used_today: 0, tokens_used_total: 0 });
            setUsers((p) => p?.map((x) => ((x.uid || x.id) === uid ? { ...x, tokens_used: 0, tokens_used_today: 0, tokens_used_total: 0 } : x)) || []);
          } catch (e: any) {
            Alert.alert('خطأ', e?.message || 'فشل تصفير الحساب.');
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const activateAccount = async () => {
    const u = actTarget;
    const uid = u?.uid || u?.id;
    if (!u || !uid) return;
    setBusyId(uid);
    try {
      const planId = `${actModel === 'pro' ? 'pro_' : ''}token_${actMillions}M`;
      await adminUpdateUser(uid, u.email, {
        subscription_status: 'active',
        subscription_type: planId,
        billing_cycle: actDays >= 365 ? 'yearly' : 'monthly',
        subscription_duration_days: actDays,
        subscription_start_date: new Date().toISOString(),
        subscription_end_date: new Date(Date.now() + actDays * 86400000).toISOString(),
        custom_tokens_millions: actMillions,
        preferred_ai_model: actModel === 'pro' ? 'gemini_pro' : 'gemini_flash',
        hasAccess: true,
        is_suspended: false,
        hasPendingSubscription: false,
      });
      setActTarget(null);
      await load();
      Alert.alert('تم التفعيل ✅', `${u.name || u.email}: نظام ${actModel === 'pro' ? 'برو 👑' : 'فلاش ⚡'} — ${actMillions} مليون توكن لمدة ${actDays} يوم`);
    } catch (e: any) {
      Alert.alert('فشل التفعيل', e?.message || 'حاول مرة أخرى.');
    } finally {
      setBusyId(null);
    }
  };

  const addExtraTokens = async () => {
    const u = tokenTarget;
    const uid = u?.uid || u?.id;
    const amount = Math.floor(Number(tokenAmount));
    if (!u || !uid) return;
    if (!amount || amount <= 0) return Alert.alert('قيمة غير صحيحة', 'أدخل عدد توكنز صحيح أكبر من صفر.');
    setBusyId(uid);
    try {
      const next = (Number(u.extra_tokens) || 0) + amount;
      await adminUpdateUser(uid, u.email, { extra_tokens: next });
      setUsers((p) => p?.map((x) => ((x.uid || x.id) === uid ? { ...x, extra_tokens: next } : x)) || []);
      setTokenTarget(null);
      setTokenAmount('');
    } catch (e: any) {
      Alert.alert('خطأ', e?.message || 'فشل إضافة التوكنز.');
    } finally {
      setBusyId(null);
    }
  };

  const deleteAccount = (u: AdminUser) => {
    const uid = u.uid || u.id;
    if (!uid) return;
    Alert.alert(
      '⚠️ حذف الحساب نهائياً',
      `سيتم حذف حساب ${u.name || u.email} وجميع بياناته (اختبارات، نتائج، طلاب) بشكل نهائي ولا يمكن التراجع. متابعة؟`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف نهائي', style: 'destructive', onPress: async () => {
            setBusyId(uid);
            try {
              await adminDeleteUser(uid, u.email, u.name);
              setUsers((p) => p?.filter((x) => (x.uid || x.id) !== uid) || []);
            } catch (e: any) {
              Alert.alert('خطأ', e?.message || 'فشل حذف الحساب.');
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  const normWaPhone = (raw?: string): string => {
    let phone = String(raw || '').trim().replace(/[^0-9+]/g, '');
    if (phone.startsWith('+')) phone = phone.substring(1);
    if (phone.startsWith('01')) phone = '2' + phone;
    else if (phone.startsWith('1') && phone.length === 10) phone = '20' + phone;
    return phone;
  };

  const openWhatsApp = (u: AdminUser, welcome = false) => {
    const phone = normWaPhone(u.phone);
    if (!phone) return Alert.alert('لا يوجد رقم', 'لا يوجد رقم هاتف مسجل لهذا المستخدم.');
    const msg = welcome
      ? `مرحباً ${u.name || ''} 👋\nأهلاً بك في «مصحح الواجبات الذكي» — منصة التصحيح الإلكتروني بالذكاء الاصطناعي.\nاشتراكك: ${STATUS_LABEL[u.subscription_status || 'trial'] || u.subscription_status}\nلأي استفسار نحن في خدمتك.`
      : undefined;
    const url = msg ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/${phone}`;
    Linking.openURL(url).catch(() => Alert.alert('خطأ', 'تعذر فتح واتساب.'));
  };

  if (initialized && !user) return <Redirect href="/(auth)/login" />;
  if (initialized && user && !isAdmin && users !== null && !error) {
    return (
      <Screen edges={['left','right','bottom']}>
        <EmptyState title="غير مصرح" hint="هذه الصفحة مخصصة لمديري المنصة فقط." />
      </Screen>
    );
  }
  if (users === null && !error) return <Screen edges={['left','right','bottom']}><Loading text="جاري تحميل المستخدمين..." /></Screen>;

  return (
    <Screen scroll={false} edges={['left','right','bottom']}>
      <View style={styles.searchWrap}>
        <Input placeholder="ابحث بالاسم أو البريد أو الهاتف..." value={search} onChangeText={setSearch} />
        <View style={styles.tabsRow}>
          {([
            { key: 'trial' as const, label: `تجريبي (${counts.trial})` },
            { key: 'active' as const, label: `مفعّل (${counts.active})` },
            { key: 'closed' as const, label: `مغلق (${counts.closed})` },
          ]).map((t) => (
            <Pressable key={t.key} onPress={() => setTab(t.key)} style={[styles.tabChip, tab === t.key && styles.tabChipOn]}>
              <Text style={[styles.tabText, tab === t.key && styles.tabTextOn]}>{t.label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.headRow}>
          <Text style={typography.caption}>{filtered.length} مستخدم</Text>
          <View style={{ flexDirection: 'row-reverse', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 1, maxWidth: '78%' }}>
            <Pressable onPress={() => router.push('/admin/notifications')} style={styles.actionChip}>
              <Text style={[styles.actionText, { color: colors.warning }]}>🔔 إشعارات</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/admin/students')} style={styles.actionChip}>
              <Text style={[styles.actionText, { color: colors.primary }]}>👥 سجلات</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/admin/usage')} style={styles.actionChip}>
              <Text style={[styles.actionText, { color: colors.primary }]}>📊 استهلاك</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/admin/pricing')} style={styles.actionChip}>
              <Text style={[styles.actionText, { color: colors.primary }]}>⚙️ تسعير</Text>
            </Pressable>
          </View>
        </View>
      </View>
      {error ? <ErrorState message={error} onRetry={load} /> : null}
      <FlatList
        data={filtered}
        keyExtractor={(u) => String(u.uid || u.id || u.email)}
        refreshing={refreshing}
        onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }}
        contentContainerStyle={styles.list}
        ListEmptyComponent={<EmptyState title="لا يوجد مستخدمون" />}
        renderItem={({ item }) => {
          const status = item.subscription_status || 'trial';
          const suspended = !!item.is_suspended;
          const expired = isExpired(item);
          const days = daysLeft(item);
          const tokenMillions =
            Number(item.custom_tokens_millions) ||
            Number(String(item.subscription_type || '').match(/(\d+)\s*M/i)?.[1] || 0);
          const tokenQuota = tokenMillions * 1e6 + Number(item.extra_tokens || 0);
          const tokensLeft = tokenQuota > 0 ? Math.max(0, tokenQuota - Number(item.tokens_used || 0)) : null;
          const isAdminUser = item.admin === true || item.role === 'admin' || (item.email || '').toLowerCase().trim() === 'gergesnabil101@gmail.com';
          const uid = item.uid || item.id;
          const busy = busyId === uid;
          return (
            <Card>
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={typography.h3} numberOfLines={1}>
                    {item.name || item.email || '—'}{isAdminUser ? ' 👑' : ''}
                  </Text>
                  <Text style={typography.caption} numberOfLines={1}>{item.email}</Text>
                  <Text style={typography.caption} numberOfLines={1}>
                    {item.subject || '—'}{item.subscription_type ? ` • ${item.subscription_type}` : ''}
                  </Text>
                  {days !== null ? (
                    <Text style={[typography.caption, { color: expired ? colors.danger : days <= 7 ? colors.warning : colors.textSecondary }]} numberOfLines={1}>
                      ⏳ {expired ? 'انتهى الاشتراك' : days === 0 ? 'اليوم الأخير' : `متبقي ${days} يوم`} — {endDateOf(item)!.toLocaleDateString('ar-EG')}
                    </Text>
                  ) : null}
                  <Text style={typography.caption} numberOfLines={1}>
                    🪙 اليوم: {Number(item.tokens_used_today || 0).toLocaleString('en')} • الإجمالي: {Number(item.tokens_used || 0).toLocaleString('en')}
                  </Text>
                  {tokensLeft !== null ? (
                    <Text style={[typography.caption, { color: tokensLeft <= 0 ? colors.danger : colors.textSecondary }]} numberOfLines={1}>
                      💎 رصيد التوكنز: {tokensLeft.toLocaleString('en')} متبقي من {tokenQuota.toLocaleString('en')}
                    </Text>
                  ) : null}
                </View>
                <View style={[styles.badge, suspended || expired ? styles.badgeSuspended : status === 'active' || isAdminUser ? styles.badgeActive : styles.badgeTrial]}>
                  <Text style={styles.badgeText}>{suspended ? 'موقوف' : isAdminUser ? 'مدير' : expired ? 'منتهي' : (STATUS_LABEL[status] || status)}</Text>
                </View>
              </View>
              {!isAdminUser ? (
                <View style={styles.actionsRow}>
                  <Pressable onPress={() => toggleSuspend(item)} disabled={busy} style={styles.actionChip}>
                    <Text style={[styles.actionText, { color: suspended ? colors.success : colors.warning }]}>
                      {suspended ? '▶️ تفعيل' : '⏸ تعليق'}
                    </Text>
                  </Pressable>
                  <Pressable onPress={() => resetAccount(item)} disabled={busy} style={styles.actionChip}>
                    <Text style={[styles.actionText, { color: colors.primary }]}>🔄 تصفير</Text>
                  </Pressable>
                  <Pressable onPress={() => { setActTarget(item); setActModel('flash'); setActDays(30); setActMillions(1); }} disabled={busy} style={styles.actionChip}>
                    <Text style={[styles.actionText, { color: colors.primary }]}>⚡ تفعيل/تجديد</Text>
                  </Pressable>
                  <Pressable onPress={() => { setTokenTarget(item); setTokenAmount(''); }} disabled={busy} style={styles.actionChip}>
                    <Text style={[styles.actionText, { color: colors.primary }]}>➕ توكنز</Text>
                  </Pressable>
                  <Pressable onPress={() => deleteAccount(item)} disabled={busy} style={styles.actionChip}>
                    <Text style={[styles.actionText, { color: colors.danger }]}>🗑 حذف</Text>
                  </Pressable>
                  <Pressable onPress={() => openWhatsApp(item, true)} disabled={busy} style={styles.actionChip}>
                    <Text style={[styles.actionText, { color: colors.success }]}>👋 ترحيب</Text>
                  </Pressable>
                  <Pressable onPress={() => openWhatsApp(item)} disabled={busy} style={styles.actionChip}>
                    <Text style={[styles.actionText, { color: colors.success }]}>💬 تواصل</Text>
                  </Pressable>
                </View>
              ) : null}
            </Card>
          );
        }}
      />
      <Modal visible={!!tokenTarget} transparent animationType="fade" onRequestClose={() => setTokenTarget(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={typography.h3}>➕ إضافة توكنز استثنائية</Text>
            <Text style={typography.caption}>
              {tokenTarget?.name || tokenTarget?.email} — الرصيد الإضافي الحالي: {Number(tokenTarget?.extra_tokens || 0).toLocaleString('en')}
            </Text>
            <Input placeholder="عدد التوكنز (مثال: 500000)" value={tokenAmount} onChangeText={setTokenAmount} keyboardType="numeric" />
            <View style={{ flexDirection: 'row-reverse', gap: 8 }}>
              <Button title="إضافة" onPress={addExtraTokens} loading={busyId === (tokenTarget?.uid || tokenTarget?.id)} />
              <Button title="إلغاء" variant="secondary" onPress={() => setTokenTarget(null)} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Manual activation modal — نظام + مدة + ملايين */}
      <Modal visible={!!actTarget} transparent animationType="fade" onRequestClose={() => setActTarget(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={typography.h3}>⚡ تفعيل اشتراك يدوي</Text>
            <Text style={typography.caption}>{actTarget?.name || actTarget?.email}</Text>
            <Text style={typography.label}>النظام:</Text>
            <View style={styles.pickRow}>
              {([{ k: 'flash' as const, t: '⚡ فلاش' }, { k: 'pro' as const, t: '👑 برو' }]).map((m) => (
                <Pressable key={m.k} onPress={() => setActModel(m.k)} style={[styles.pickChip, actModel === m.k && styles.pickChipOn]}>
                  <Text style={[styles.pickText, actModel === m.k && styles.pickTextOn]}>{m.t}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={typography.label}>مدة الاشتراك:</Text>
            <View style={styles.pickRow}>
              {[30, 90, 180, 365].map((d) => (
                <Pressable key={d} onPress={() => setActDays(d)} style={[styles.pickChip, actDays === d && styles.pickChipOn]}>
                  <Text style={[styles.pickText, actDays === d && styles.pickTextOn]}>{d} يوم</Text>
                </Pressable>
              ))}
            </View>
            <Text style={typography.label}>ملايين التوكنز:</Text>
            <View style={styles.pickRow}>
              {[1, 2, 3, 5, 10].map((m) => (
                <Pressable key={m} onPress={() => setActMillions(m)} style={[styles.pickChip, actMillions === m && styles.pickChipOn]}>
                  <Text style={[styles.pickText, actMillions === m && styles.pickTextOn]}>{m}M</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: 'row-reverse', gap: 8, marginTop: 4 }}>
              <Button title="تفعيل الآن" onPress={activateAccount} loading={busyId === (actTarget?.uid || actTarget?.id)} />
              <Button title="إلغاء" variant="secondary" onPress={() => setActTarget(null)} />
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  searchWrap: { padding: 16, paddingBottom: 4 },
  headRow: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' },
  tabsRow: { flexDirection: 'row-reverse', gap: 8, marginTop: 8, marginBottom: 4 },
  tabChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  tabChipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  tabTextOn: { color: '#fff' },
  list: { padding: 16, flexGrow: 1 },
  row: { flexDirection: 'row-reverse', alignItems: 'center', gap: 12 },
  badge: { borderRadius: radius.md, paddingHorizontal: 10, paddingVertical: 5 },
  badgeActive: { backgroundColor: colors.successSoft },
  badgeTrial: { backgroundColor: colors.warningSoft },
  badgeSuspended: { backgroundColor: colors.dangerSoft },
  badgeText: { fontWeight: '800', fontSize: 12, color: colors.text },
  actionsRow: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8, marginTop: 8, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 },
  actionChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  actionText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 24 },
  modalCard: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 20, gap: 12 },
  pickRow: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8 },
  pickChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  pickChipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  pickText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  pickTextOn: { color: '#fff' },
});
