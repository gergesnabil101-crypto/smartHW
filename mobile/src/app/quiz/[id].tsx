import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Screen } from '../../components/Screen';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { Loading, ErrorState } from '../../components/Feedback';
import { QuestionEditor } from '../../features/builder/QuestionEditor';
import { AiGenerateSheet } from '../../features/builder/AiGenerateSheet';
import { StudentCodesEditor } from '../../features/builder/StudentCodesEditor';
import { SwitchRow } from '../../components/SwitchRow';
import { getQuizForEdit, saveQuiz, listFolders } from '../../lib/services';
import { API_BASE_URL, LIMITS } from '../../config';
import { GRADE_LEVELS } from '../../constants';
import { useAuth } from '../../store/AuthContext';
import type { Folder, Question, Quiz } from '../../types';
import { colors, radius, typography } from '../../theme';

let qCounter = 0;
const newQuestionId = () => `q_${Date.now()}_${qCounter++}`;

const emptyQuestion = (): Question => ({
  id: newQuestionId(),
  text: '',
  type: 'multiple-choice',
  options: ['', '', '', ''],
  correctOptionIndex: 0,
  points: 1,
});

export default function QuizEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const router = useRouter();
  const { user, initialized } = useAuth();

  const [quiz, setQuiz] = useState<Quiz | null>(isNew ? {
    id: `quiz_${Date.now()}`,
    title: '',
    questions: [],
    showResultsToStudent: true,
    is_active: true,
    maxAttempts: 1,
  } : null);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Question | null>(null);
  const [showAi, setShowAi] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [expiresInput, setExpiresInput] = useState('');
  const [folders, setFolders] = useState<Folder[]>([]);

  useEffect(() => {
    listFolders().then((f) => setFolders(Array.isArray(f) ? f : [])).catch(() => {});
  }, []);

  const commitExpires = () => {
    const raw = expiresInput.trim();
    if (!raw) return update({ expires_at: null });
    const t = Date.parse(raw);
    if (isNaN(t)) return Alert.alert('تاريخ غير صالح', 'اكتب التاريخ بصيغة YYYY-MM-DD مثل 2026-12-31');
    const end = new Date(t);
    end.setHours(23, 59, 59, 999);
    update({ expires_at: end.toISOString() });
  };

  const load = useCallback(async () => {
    if (isNew) return;
    try {
      const q = await getQuizForEdit(id!);
      setQuiz(q);
      setExpiresInput(q.expires_at ? new Date(q.expires_at).toISOString().slice(0, 10) : '');
    } catch (e: any) {
      setLoadError(e?.message || 'تعذر تحميل الاختبار.');
    }
  }, [id, isNew]);

  useEffect(() => { load(); }, [load]);

  const update = (patch: Partial<Quiz>) => setQuiz((q) => (q ? { ...q, ...patch } : q));

  const upsertQuestion = (q: Question) => {
    setQuiz((prev) => {
      if (!prev) return prev;
      const idx = prev.questions.findIndex((x) => x.id === q.id);
      const questions = idx >= 0
        ? prev.questions.map((x) => (x.id === q.id ? q : x))
        : [...prev.questions, q];
      return { ...prev, questions };
    });
    setEditing(null);
  };

  const removeQuestion = (qid: string) => {
    setQuiz((prev) => prev ? { ...prev, questions: prev.questions.filter((x) => x.id !== qid) } : prev);
  };

  const shareUrl = useMemo(() => (quiz && !isNew ? `${API_BASE_URL}/?id=${quiz.id}` : ''), [quiz, isNew]);

  const copyLink = async () => {
    await Clipboard.setStringAsync(shareUrl);
    Alert.alert('تم النسخ', 'تم نسخ رابط الاختبار — أرسله لطلابك.');
  };

  const save = async () => {
    if (!quiz) return;
    if (!quiz.title.trim()) return Alert.alert('العنوان مطلوب', 'أدخل عنوان الاختبار قبل الحفظ.');
    if (quiz.questions.length === 0) return Alert.alert('لا توجد أسئلة', 'أضف سؤالاً واحداً على الأقل.');
    const invalid = quiz.questions.find((q) => !q.text.trim());
    if (invalid) return Alert.alert('سؤال ناقص', 'يوجد سؤال بدون نص — أكمله أو احذفه.');
    setSaving(true);
    try {
      await saveQuiz({
        id: quiz.id,
        title: quiz.title.trim(),
        data: quiz,
        folder_id: quiz.folder_id || null,
        grade_level: quiz.grade_level || null,
        expires_at: quiz.expires_at || null,
      });
      Alert.alert('تم الحفظ', 'تم حفظ الاختبار بنجاح.', [
        { text: 'حسناً', onPress: () => router.back() },
      ]);
    } catch (e: any) {
      Alert.alert('فشل الحفظ', e?.message || 'حاول مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  if (initialized && !user) return <Redirect href="/(auth)/login" />;
  if (loadError) return <Screen edges={['left','right','bottom']}><ErrorState message={loadError} onRetry={load} /></Screen>;
  if (!quiz) return <Screen edges={['left','right','bottom']}><Loading text="جاري تحميل الاختبار..." /></Screen>;

  return (
    <Screen scroll={false} edges={['left','right','bottom']}>
      <FlatList
        data={quiz.questions}
        keyExtractor={(q) => q.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View>
            <Input
              label="عنوان الاختبار"
              value={quiz.title}
              onChangeText={(t) => update({ title: t })}
              placeholder="مثال: اختبار الوحدة الأولى — قوانين نيوتن"
              maxLength={LIMITS.quizTitleMax}
            />
            <Input
              label="المادة"
              value={quiz.subject || ''}
              onChangeText={(t) => update({ subject: t })}
              placeholder="مثال: فيزياء"
            />

            <Pressable onPress={() => setShowSettings((s) => !s)} style={styles.settingsToggle}>
              <Text style={styles.settingsToggleText}>{showSettings ? '▾ إخفاء الإعدادات' : '▸ إعدادات إضافية'}</Text>
            </Pressable>
            {showSettings ? (
              <Card>
                <Text style={typography.label}>الصف الدراسي</Text>
                <View style={styles.chipsWrap}>
                  {GRADE_LEVELS.map((g) => {
                    const selected = Array.isArray(quiz.grade_level)
                      ? quiz.grade_level.includes(g.value)
                      : quiz.grade_level === g.value;
                    return (
                      <Pressable
                        key={g.value}
                        onPress={() => {
                          const cur = Array.isArray(quiz.grade_level) ? quiz.grade_level : quiz.grade_level ? [quiz.grade_level] : [];
                          update({ grade_level: selected ? cur.filter((v) => v !== g.value) : [...cur, g.value] });
                        }}
                        style={[styles.chip, selected && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, selected && styles.chipTextActive]}>{g.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Input
                  label="مدة الاختبار بالدقائق (فارغ = وقت مفتوح)"
                  value={quiz.time_limit ? String(quiz.time_limit) : ''}
                  onChangeText={(t) => update({ time_limit: t ? Math.max(1, parseInt(t) || 1) : undefined })}
                  keyboardType="numeric"
                />
                <Input
                  label="تاريخ انتهاء الاختبار (YYYY-MM-DD، فارغ = بلا انتهاء)"
                  value={expiresInput}
                  onChangeText={setExpiresInput}
                  onBlur={commitExpires}
                  placeholder="2026-12-31"
                />
                <Text style={typography.label}>المجلد</Text>
                <View style={styles.chipsWrap}>
                  {[{ id: null, name: 'بدون مجلد' } as any, ...folders].map((f: any) => {
                    const selected = (quiz.folder_id || null) === f.id;
                    return (
                      <Pressable
                        key={String(f.id ?? 'none')}
                        onPress={() => update({ folder_id: f.id || undefined })}
                        style={[styles.chip, selected && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, selected && styles.chipTextActive]}>{f.id ? `📁 ${f.name}` : f.name}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Input
                  label="الحد الأقصى للمحاولات (الافتراضي 1 — فارغ = بلا حد)"
                  value={quiz.maxAttempts ? String(quiz.maxAttempts) : ''}
                  onChangeText={(t) => update({ maxAttempts: t ? parseInt(t) : undefined })}
                  keyboardType="numeric"
                />
                <SwitchRow
                  label="إظهار النتيجة للطالب بعد التسليم"
                  value={quiz.showResultsToStudent !== false}
                  onChange={(v) => update({ showResultsToStudent: v })}
                />
                <SwitchRow
                  label="الاختبار مفعّل (يستطيع الطلاب الدخول)"
                  value={quiz.is_active !== false}
                  onChange={(v) => update({ is_active: v })}
                />
                <SwitchRow
                  label="يتطلب كود دخول لكل طالب"
                  hint="وزّع على كل طالب كوداً خاصاً — يُستخدم مرة واحدة"
                  value={!!quiz.require_student_code}
                  onChange={(v) => update({ require_student_code: v })}
                />
                {quiz.require_student_code ? (
                  <StudentCodesEditor
                    codes={quiz.student_codes || []}
                    onChange={(student_codes) => update({ student_codes })}
                  />
                ) : null}

                <Text style={[typography.label, { marginTop: 8 }]}>بيانات الطالب المطلوبة</Text>
                <Text style={[typography.caption, { textAlign: 'right', marginBottom: 6 }]}>
                  تحكم في الحقول التي تظهر للطالب قبل بدء الاختبار (اسم الطالب إلزامي دائماً)
                </Text>
                {([
                  ['center_name', 'اسم السنتر / المجموعة'],
                  ['parent_phone', 'رقم ولي الأمر'],
                  ['student_phone', 'رقم الطالب'],
                  ['grade_level', 'المرحلة الدراسية'],
                ] as const).map(([key, label]) => {
                  const mode = quiz.fields_config?.[key] || 'optional';
                  return (
                    <View key={key} style={styles.fieldCfgRow}>
                      <Text style={styles.fieldCfgLabel}>{label}</Text>
                      <View style={styles.fieldCfgChips}>
                        {([['required', 'إلزامي'], ['optional', 'اختياري'], ['hidden', 'إخفاء']] as const).map(([m, ml]) => (
                          <Pressable
                            key={m}
                            onPress={() => update({ fields_config: { ...(quiz.fields_config || {}), [key]: m } })}
                            style={[styles.chip, mode === m && styles.chipActive]}
                          >
                            <Text style={[styles.chipText, mode === m && styles.chipTextActive]}>{ml}</Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  );
                })}

                <Text style={[typography.label, { marginTop: 8 }]}>حقول مخصصة إضافية</Text>
                {(quiz.custom_fields || []).map((f, idx) => (
                  <View key={f.id} style={styles.customFieldRow}>
                    <View style={{ flex: 1 }}>
                      <Input
                        label={`عنوان الحقل ${idx + 1}`}
                        value={f.label}
                        onChangeText={(t) => {
                          const next = [...(quiz.custom_fields || [])];
                          next[idx] = { ...f, label: t };
                          update({ custom_fields: next });
                        }}
                        placeholder="مثال: اسم المدرسة"
                      />
                    </View>
                    <Pressable
                      onPress={() => {
                        const next = [...(quiz.custom_fields || [])];
                        next[idx] = { ...f, required: !f.required };
                        update({ custom_fields: next });
                      }}
                      style={[styles.chip, f.required && styles.chipActive, { alignSelf: 'center', marginTop: 14 }]}
                    >
                      <Text style={[styles.chipText, f.required && styles.chipTextActive]}>{f.required ? 'إلزامي' : 'اختياري'}</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => update({ custom_fields: (quiz.custom_fields || []).filter((x) => x.id !== f.id) })}
                      hitSlop={8}
                      style={{ alignSelf: 'center', marginTop: 14 }}
                    >
                      <Text style={{ color: colors.danger, fontSize: 16, fontWeight: '700' }}>🗑</Text>
                    </Pressable>
                  </View>
                ))}
                <Button
                  title="+ إضافة حقل مخصص"
                  variant="ghost"
                  onPress={() => update({ custom_fields: [...(quiz.custom_fields || []), { id: `cf_${Date.now()}`, label: '', required: false }] })}
                />
              </Card>
            ) : null}

            {!isNew ? (
              <Pressable onPress={copyLink} style={styles.linkBox}>
                <Text style={styles.linkLabel}>🔗 رابط الطلاب — اضغط للنسخ</Text>
                <Text style={styles.linkText} numberOfLines={1}>{shareUrl}</Text>
              </Pressable>
            ) : null}

            <View style={styles.addRow}>
              <Button title="+ سؤال" onPress={() => setEditing(emptyQuestion())} style={{ flex: 1 }} />
              <Button title="✨ توليد بالذكاء" variant="secondary" onPress={() => setShowAi(true)} style={{ flex: 1 }} />
            </View>

            <Text style={[typography.h3, { marginTop: 8, marginBottom: 4 }]}>
              الأسئلة ({quiz.questions.length})
            </Text>
          </View>
        }
        renderItem={({ item, index }) => (
          <Card onPress={() => setEditing(item)}>
            <View style={styles.qRow}>
              <Text style={typography.body} numberOfLines={2}>
                {index + 1}. {item.text || '(سؤال فارغ)'}
              </Text>
              <Pressable onPress={() => removeQuestion(item.id)} hitSlop={8}>
                <Text style={styles.removeText}>✕</Text>
              </Pressable>
            </View>
            <Text style={typography.caption}>
              {item.type === 'essay' ? 'مقالي' : item.type === 'true-false' ? 'صح/خطأ' : 'اختيارات'} • {item.points || 1} درجة
            </Text>
          </Card>
        )}
        ListFooterComponent={
          <Button title={saving ? 'جاري الحفظ...' : 'حفظ الاختبار'} onPress={save} loading={saving} style={{ marginVertical: 16 }} />
        }
      />

      <Modal visible={!!editing} animationType="slide" onRequestClose={() => setEditing(null)}>
        <Screen edges={['left','right','bottom']}>
          {editing ? <QuestionEditor initial={editing} onSave={upsertQuestion} onCancel={() => setEditing(null)} /> : null}
        </Screen>
      </Modal>

      <Modal visible={showAi} animationType="slide" onRequestClose={() => setShowAi(false)}>
        <Screen edges={['left','right','bottom']}>
          <AiGenerateSheet
            subject={quiz.subject}
            onQuestions={(qs) => setQuiz((prev) => prev ? { ...prev, questions: [...prev.questions, ...qs] } : prev)}
            onClose={() => setShowAi(false)}
          />
        </Screen>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16 },
  settingsToggle: { paddingVertical: 8 },
  settingsToggleText: { color: colors.primary, fontWeight: '700', textAlign: 'right', writingDirection: 'rtl' },
  chipsWrap: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 6, marginVertical: 8 },
  fieldCfgRow: { marginBottom: 8 },
  fieldCfgLabel: { fontSize: 13, fontWeight: '600', color: colors.text, textAlign: 'right', writingDirection: 'rtl', marginBottom: 4 },
  fieldCfgChips: { flexDirection: 'row-reverse', gap: 6 },
  customFieldRow: { flexDirection: 'row-reverse', gap: 8, alignItems: 'flex-start' },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 12, color: colors.textSecondary },
  chipTextActive: { color: '#fff' },
  switchRow: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
  switch: { width: 44, height: 24, borderRadius: 12, backgroundColor: colors.border, padding: 2, justifyContent: 'center' },
  switchOn: { backgroundColor: colors.primary },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff', alignSelf: 'flex-start' },
  knobOn: { alignSelf: 'flex-end' },
  linkBox: { backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: 12, marginBottom: 12 },
  linkLabel: { fontSize: 13, fontWeight: '700', color: colors.primary, textAlign: 'right', writingDirection: 'rtl' },
  linkText: { fontSize: 12, color: colors.textSecondary, marginTop: 4 },
  addRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  qRow: { flexDirection: 'row-reverse', alignItems: 'flex-start', gap: 8 },
  removeText: { color: colors.danger, fontSize: 16, fontWeight: '700', padding: 4 },
});
