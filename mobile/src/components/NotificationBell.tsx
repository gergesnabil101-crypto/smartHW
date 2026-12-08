import React, { useEffect, useState } from 'react';
import { FlatList, Image, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../store/AuthContext';
import { colors, radius, typography } from '../theme';

const DISMISSED_KEY = 'teacher_notif_dismissed';
interface TeacherNotif { id: string; title: string; message: string; targetType?: string; targetValue?: string; created_at?: string; image?: string; link?: string }

/** Header bell — live admin broadcasts for teachers (badge + dropdown). */
export function NotificationBell() {
  const { user, profile } = useAuth();
  const [notifs, setNotifs] = useState<TeacherNotif[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    const meName = String(profile?.name || user?.displayName || '').trim();
    const meEmail = String(user?.email || '').trim().toLowerCase();
    const unsub = onSnapshot(
      collection(db, 'notifications'),
      async (snap) => {
        const list: TeacherNotif[] = [];
        snap.forEach((d) => {
          const n = { id: d.id, ...(d.data() as any) } as TeacherNotif;
          const v = String(n.targetValue || '').trim();
          if (n.targetType === 'teachers') list.push(n);
          else if (n.targetType === 'teacher_direct' && (v === meName || v.toLowerCase() === meEmail)) list.push(n);
        });
        list.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        const raw = await AsyncStorage.getItem(DISMISSED_KEY).catch(() => null);
        const done = new Set<string>(raw ? JSON.parse(raw) : []);
        setDismissed(done);
        setNotifs(list.filter((n) => !done.has(n.id)));
      },
      () => { /* notifications are best-effort */ }
    );
    return unsub;
  }, [user?.uid, profile?.name, user?.displayName, user?.email]);

  const dismiss = async (id: string) => {
    const next = new Set(dismissed);
    next.add(id);
    setDismissed(next);
    setNotifs((l) => l.filter((n) => n.id !== id));
    await AsyncStorage.setItem(DISMISSED_KEY, JSON.stringify(Array.from(next))).catch(() => null);
  };

  return (
    <>
      <Pressable onPress={() => setOpen(true)} hitSlop={10} style={styles.bell}>
        <Ionicons name="notifications-outline" size={24} color={colors.text} />
        {notifs.length > 0 && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{notifs.length > 9 ? '9+' : notifs.length}</Text>
          </View>
        )}
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <View style={styles.card}>
            <Text style={styles.title}>الإشعارات</Text>
            <FlatList
              data={notifs}
              keyExtractor={(n) => n.id}
              style={{ maxHeight: 360 }}
              ListEmptyComponent={<Text style={styles.empty}>لا توجد إشعارات جديدة</Text>}
              renderItem={({ item }) => (
                <View style={styles.notif}>
                  <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={styles.notifTitle}>🔔 {item.title}</Text>
                    <Pressable onPress={() => dismiss(item.id)} hitSlop={8}>
                      <Text style={styles.notifClose}>✕</Text>
                    </Pressable>
                  </View>
                  <Text style={styles.notifMsg}>{item.message}</Text>
                  {item.image ? <Image source={{ uri: item.image }} style={styles.notifImage} resizeMode="cover" /> : null}
                  {item.link ? (
                    <Pressable onPress={() => Linking.openURL(item.link!).catch(() => {})} hitSlop={4}>
                      <Text style={styles.notifLink}>🔗 فتح الرابط المرفق</Text>
                    </Pressable>
                  ) : null}
                  <Text style={styles.notifMeta}>إشعار من الإدارة{item.created_at ? ` • ${new Date(item.created_at).toLocaleDateString('ar-EG')}` : ''}</Text>
                </View>
              )}
            />
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  bell: { paddingHorizontal: 10, paddingVertical: 4 },
  badge: { position: 'absolute', top: 0, left: 4, backgroundColor: colors.danger, borderRadius: 9, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', paddingTop: 90, paddingHorizontal: 16 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, maxHeight: '75%' },
  title: { fontSize: 16, fontWeight: '800', color: colors.text, textAlign: 'right', marginBottom: 8 },
  empty: { ...typography.caption, textAlign: 'center', paddingVertical: 24 },
  notif: { backgroundColor: '#b45309', borderRadius: radius.md, padding: 12, marginBottom: 8 },
  notifTitle: { color: '#fff', fontWeight: '800', fontSize: 14, textAlign: 'right', flex: 1 },
  notifMsg: { color: '#fef3c7', fontSize: 12, lineHeight: 20, textAlign: 'right', writingDirection: 'rtl', marginTop: 4 },
  notifMeta: { color: '#fde68a', fontSize: 10, textAlign: 'right', marginTop: 6 },
  notifClose: { color: '#fff', fontWeight: '800', fontSize: 14, paddingHorizontal: 6 },
  notifImage: { width: '100%', height: 120, borderRadius: radius.sm, marginTop: 8 },
  notifLink: { color: '#fff', fontWeight: '800', fontSize: 12, textAlign: 'right', marginTop: 8, textDecorationLine: 'underline' },
});
