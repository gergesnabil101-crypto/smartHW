import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, onSnapshot } from 'firebase/firestore';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as ScreenCapture from 'expo-screen-capture';
import { Screen } from '../../components/Screen';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Loading, ErrorState } from '../../components/Feedback';
import { QuestionCard } from '../../components/QuestionCard';
import { checkAttempts, getQuizPublic, startAttempt, submitQuiz } from '../../lib/services';
import { db } from '../../lib/firebase';
import { LIMITS } from '../../config';
import type { Quiz } from '../../types';
import { colors, radius, typography } from '../../theme';

interface Notif { id: string; title: string; message: string; targetType?: string; targetValue?: string; created_at?: string; image?: string; link?: string }

type Phase = 'intro' | 'quiz' | 'done';

export default function TakeQuizScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [loadError, setLoadError] = useState('');
  const [phase, setPhase] = useState<Phase>('intro');
  const [submitting, setSubmitting] = useState(false);

  // Student info
  const [studentName, setStudentName] = useState('');
  const [centerName, setCenterName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [gradeLevel, setGradeLevel] = useState('');
  const [studentCode, setStudentCode] = useState('');
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');

  // Attempt state
  const [attemptToken, setAttemptToken] = useState('');
  const [answers, setAnswers] = useState<Record<string, number | string>>({});
  const startTimeRef = useRef<number>(0);
  const [result, setResult] = useState<{ score?: number; total?: number; feedback?: Record<string, any> } | null>(null);
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [dismissedNotifs, setDismissedNotifs] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);

  // Anti-cheat counters (refs so auto-submit always reads the latest values)
  const leftAppRef = useRef(0);
  const shotsRef = useRef(0);
  const [leftAppCount, setLeftAppCount] = useState(0);

  useEffect(() => {
    if (!id) return;
    getQuizPublic(id)
      .then(setQuiz)
      .catch((e) => setLoadError(e?.message || 'تعذر تحميل الاختبار.'));
  }, [id]);

  // Platform announcements for students — live via onSnapshot so broadcasts
  // appear without reopening the quiz (same filter as the legacy web view).
  useEffect(() => {
    if (!quiz) return;
    const grade = Array.isArray(quiz.grade_level) ? quiz.grade_level[0] : quiz.grade_level;
    const unsub = onSnapshot(
      collection(db, 'notifications'),
      async (snap) => {
        const list: Notif[] = [];
        snap.forEach((d) => {
          const n = { id: d.id, ...(d.data() as any) } as Notif;
          const v = String(n.targetValue || '').trim();
          const ok =
            !n.targetType || n.targetType === 'all' ||
            (n.targetType === 'grade' && !!v && (v === 'الكل' || v === String(grade || '').trim())) ||
            (n.targetType === 'subject' && !!v && (v === 'الكل' || v === String(quiz.subject || '').trim())) ||
            (n.targetType === 'teacher' && !!v && (v === 'الكل' || v === String(quiz.teacher_name || '').trim()));
          if (ok) list.push(n);
        });
        list.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        const raw = await AsyncStorage.getItem('student_notif_dismissed').catch(() => null);
        const done = new Set<string>(raw ? JSON.parse(raw) : []);
        setDismissedNotifs(done);
        setNotifs(list.filter((n) => !done.has(n.id)));
      },
      () => { /* announcements are best-effort */ }
    );
    return unsub;
  }, [quiz]);

  const dismissNotif = async (nid: string) => {
    const next = new Set(dismissedNotifs);
    next.add(nid);
    setDismissedNotifs(next);
    setNotifs((l) => l.filter((n) => n.id !== nid));
    await AsyncStorage.setItem('student_notif_dismissed', JSON.stringify(Array.from(next))).catch(() => null);
  };

  const timeLimitMin = useMemo(() => (quiz?.time_limit ? Number(quiz.time_limit) : null), [quiz]);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  // Countdown timer — auto-submits when the quiz time limit expires
  useEffect(() => {
    if (phase !== 'quiz' || !timeLimitMin) return;
    setSecondsLeft(timeLimitMin * 60);
    const iv = setInterval(() => {
      setSecondsLeft((s) => {
        if (s === null) return s;
        if (s <= 1) {
          clearInterval(iv);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [phase, timeLimitMin]);

  const submittedRef = useRef(false);
  useEffect(() => {
    if (secondsLeft === 0 && !submittedRef.current) {
      submittedRef.current = true;
      submit(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft]);

  // Anti-cheat: block screenshots and count app-background exits during the quiz
  useEffect(() => {
    if (phase !== 'quiz') return;
    ScreenCapture.preventScreenCaptureAsync('quiz').catch(() => {});
    const shotSub = ScreenCapture.addScreenshotListener(() => {
      shotsRef.current += 1;
      Alert.alert('محاولة لقطة شاشة ⚠️', 'أخذ لقطات شاشة أثناء الاختبار مسجّل وسيظهر للمعلم.');
    });
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') return;
      leftAppRef.current += 1;
      setLeftAppCount(leftAppRef.current);
      if (leftAppRef.current >= 3 && !submittedRef.current) {
        submittedRef.current = true;
        Alert.alert('تم تسليم الاختبار تلقائياً', 'تجاوزت حد الخروج من التطبيق أثناء الاختبار.');
        submit(true);
      } else {
        Alert.alert(
          'تحذير من الغش ⚠️',
          `خروجك من التطبيق أثناء الاختبار مسجّل وسيظهر للمعلم (${leftAppRef.current}/3).\nعند الخروج الثالث سيتم تسليم الاختبار تلقائياً.`
        );
      }
    });
    return () => {
      shotSub?.remove();
      appSub?.remove();
      ScreenCapture.allowScreenCaptureAsync('quiz').catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const fieldMode = (key: 'center_name' | 'parent_phone' | 'student_phone' | 'grade_level') =>
    (quiz?.fields_config?.[key]) || 'optional';

  const start = async () => {
    setFormError('');
    if (!quiz) return;
    if (!studentName.trim() || studentName.trim().length > LIMITS.studentNameMax) {
      return setFormError('أدخل اسم الطالب كاملاً.');
    }
    if (fieldMode('center_name') === 'required' && !centerName.trim()) {
      return setFormError('أدخل اسم السنتر / المجموعة — الحقل إلزامي.');
    }
    if (fieldMode('parent_phone') === 'required' && !parentPhone.trim()) {
      return setFormError('أدخل رقم ولي الأمر — الحقل إلزامي.');
    }
    if (fieldMode('student_phone') === 'required' && !studentPhone.trim()) {
      return setFormError('أدخل رقم الطالب — الحقل إلزامي.');
    }
    if (fieldMode('grade_level') === 'required' && !gradeLevel.trim()) {
      return setFormError('أدخل المرحلة الدراسية — الحقل إلزامي.');
    }
    for (const cf of quiz.custom_fields || []) {
      if (cf.required && !(customAnswers[cf.id] || '').trim()) {
        return setFormError(`أدخل «${cf.label || 'الحقل المطلوب'}» — الحقل إلزامي.`);
      }
    }
    try {
      setSubmitting(true);
      const check = await checkAttempts(quiz.id, {
        student_name: studentName.trim(),
        parent_phone: parentPhone.trim(),
        student_phone: studentPhone.trim(),
        student_code: quiz.require_student_code ? studentCode.trim() : undefined,
      });
      if (check.allowed === false) {
        setFormError(check.error || 'غير مسموح لك بأداء هذا الاختبار.');
        return;
      }
      const started = await startAttempt(quiz.id, {
        student_name: studentName.trim(),
        student_code: quiz.require_student_code ? studentCode.trim() : undefined,
      });
      if (started.error) {
        setFormError(started.error);
        return;
      }
      setAttemptToken(started.attemptToken || '');
      startTimeRef.current = Date.now();
      setPhase('quiz');
    } catch (e: any) {
      setFormError(e?.message || 'تعذر بدء الاختبار. حاول مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  const submit = async (force = false) => {
    if (!quiz || submitting) return;
    const unanswered = quiz.questions.filter((q) => answers[q.id] === undefined || answers[q.id] === '').length;
    if (unanswered > 0 && secondsLeft !== 0 && !force) {
      const proceed = await new Promise<boolean>((resolve) => {
        Alert.alert('أسئلة بدون إجابة', `لديك ${unanswered} سؤال بدون إجابة. هل تريد التسليم؟`, [
          { text: 'رجوع', style: 'cancel', onPress: () => resolve(false) },
          { text: 'تسليم', style: 'destructive', onPress: () => resolve(true) },
        ]);
      });
      if (!proceed) return;
    }
    setSubmitting(true);
    try {
      const res = await submitQuiz(quiz.id, {
        student_name: studentName.trim(),
        center_name: centerName.trim(),
        parent_phone: parentPhone.trim(),
        student_phone: studentPhone.trim(),
        grade_level: gradeLevel.trim(),
        student_code: studentCode.trim() || undefined,
        student_answers: answers,
        custom_answers: (quiz.custom_fields || []).length
          ? Object.fromEntries((quiz.custom_fields || []).map((cf) => [cf.label || cf.id, (customAnswers[cf.id] || '').trim()]))
          : undefined,
        attemptToken: attemptToken || undefined,
        time_spent_seconds: Math.floor((Date.now() - startTimeRef.current) / 1000),
        left_app_count: leftAppRef.current,
        screenshot_attempts: shotsRef.current,
      });
      if (res.error) {
        Alert.alert('خطأ', res.error);
        return;
      }
      setResult({ score: res.score, total: res.total, feedback: res.feedback });
      setPhase('done');
    } catch (e: any) {
      Alert.alert('فشل التسليم', e?.message || 'تحقق من الإنترنت وحاول مجدداً.');
    } finally {
      setSubmitting(false);
    }
  };

  // Student-facing PDF: the quiz with their answers + grading notes
  const exportMyResult = async () => {
    if (!quiz || !result) return;
    setExporting(true);
    try {
      const esc = (s: any) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const answerText = (q: any, a: number | string | undefined) => {
        if (a === undefined || a === '') return '<i>بدون إجابة</i>';
        if (typeof a === 'number') return esc(q.options?.[a] ?? `اختيار ${a + 1}`);
        return esc(a);
      };
      const qHtml = quiz.questions.map((q, i) => {
        const fb = result.feedback?.[q.id];
        const score = fb ? Number(fb.score ?? 0) : null;
        const pts = Number(q.points) || 1;
        const ok = fb?.isCorrect === true || fb?.status === 'correct' || score === pts;
        const color = score === null ? '#64748b' : ok ? '#16a34a' : (score as number) > 0 ? '#d97706' : '#dc2626';
        const steps = Array.isArray(fb?.steps)
          ? fb.steps.map((s: any) => `<li>${esc(typeof s === 'string' ? s : s?.text || s?.description || '')}</li>`).join('')
          : '';
        return `<div class="q">
          <div class="qhead"><b>س${i + 1}.</b> ${esc(q.text)} ${score !== null ? `<span class="pts" style="color:${color}">(${score} / ${pts})</span>` : ''}</div>
          <div class="ans"><b>إجابتك:</b> ${answerText(q, answers[q.id])}</div>
          ${fb?.feedback ? `<div class="fb"><b>ملاحظات التصحيح:</b> ${esc(fb.feedback)}</div>` : ''}
          ${steps ? `<ul class="steps">${steps}</ul>` : ''}
          ${fb?.correctExample ? `<div class="model"><b>الإجابة النموذجية:</b> ${esc(fb.correctExample)}</div>` : ''}
        </div>`;
      }).join('');
      const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><style>
        body{font-family:Arial,'Segoe UI';direction:rtl;padding:24px;color:#0f172a}
        h1{font-size:20px} .meta{color:#475569;font-size:13px;margin:4px 0}
        .score{font-size:26px;font-weight:800;color:#b91c1c;margin:12px 0}
        .q{border:1px solid #e2e8f0;border-radius:10px;padding:12px;margin:12px 0}
        .qhead{font-size:15px;line-height:1.7} .ans,.fb,.model{font-size:13px;margin-top:8px;color:#334155}
        .fb{background:#f8fafc;padding:8px;border-radius:8px}
        .model{color:#16a34a} .steps{font-size:12px;color:#475569;margin:6px 0;padding-right:18px}
        .pts{font-size:12px;font-weight:700}
        .foot{margin-top:24px;font-size:11px;color:#94a3b8;text-align:center}
      </style></head><body>
        <h1>${esc(quiz.title)}</h1>
        <div class="meta">الطالب: ${esc(studentName)}${centerName ? ` • السنتر: ${esc(centerName)}` : ''}${quiz.teacher_name ? ` • المعلم: ${esc(quiz.teacher_name)}` : ''}</div>
        <div class="meta">التاريخ: ${new Date().toLocaleString('ar-EG')}</div>
        <div class="score">الدرجة: ${result.score ?? '—'} / ${result.total ?? '—'}</div>
        ${qHtml}
        <div class="foot">تم إنشاء هذا التقرير عبر تطبيق مصحح الواجبات الذكي</div>
      </body></html>`;
      const file = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: 'نتيجة الاختبار' });
      } else {
        await Print.printAsync({ html });
      }
    } catch {
      Alert.alert('فشل التصدير', 'تعذر إنشاء ملف PDF — حاول مرة أخرى.');
    } finally {
      setExporting(false);
    }
  };

  if (loadError) {
    return <Screen><ErrorState message={loadError} onRetry={() => router.replace(`/take/${id}`)} /></Screen>;
  }
  if (!quiz) {
    return <Screen><Loading text="جاري تحميل الاختبار..." /></Screen>;
  }

  if (phase === 'done') {
    const showScore = quiz.showResultsToStudent !== false && result?.score !== undefined;
    return (
      <Screen>
        <View style={styles.doneWrap}>
          <Text style={styles.doneEmoji}>✅</Text>
          <Text style={typography.h1}>تم تسليم إجاباتك بنجاح</Text>
          {showScore ? (
            <Card style={styles.scoreCard}>
              <Text style={styles.scoreText}>
                {result!.score} / {result!.total}
              </Text>
              <Text style={typography.bodySecondary}>درجتك في «{quiz.title}»</Text>
            </Card>
          ) : (
            <Text style={typography.bodySecondary}>سيتم إعلان النتيجة من معلمك بعد المراجعة.</Text>
          )}
          {showScore ? (
            <Button title="📄 تحميل الاختبار مع إجاباتي والتصحيح" variant="secondary" onPress={exportMyResult} loading={exporting} style={{ alignSelf: 'stretch', marginTop: 16 }} />
          ) : null}
          {showScore && result?.feedback ? (
            <View style={{ alignSelf: 'stretch', marginTop: 16, gap: 10 }}>
              {quiz.questions
                .filter((q) => result.feedback && result.feedback[q.id])
                .map((q) => {
                  const fb = result.feedback![q.id];
                  const ok = fb.isCorrect === true || fb.status === 'correct';
                  const partial = !ok && Number(fb.score) > 0;
                  return (
                    <Card key={q.id} style={{ borderRightWidth: 4, borderRightColor: ok ? colors.success : partial ? colors.warning : colors.danger }}>
                      <Text style={[typography.h3, { textAlign: 'right' }]} numberOfLines={3}>{q.text}</Text>
                      <Text style={[typography.caption, { textAlign: 'right', marginTop: 4 }]}>
                        الدرجة: {Number(fb.score ?? 0)} / {q.points || 1} — {ok ? 'صحيحة ✅' : partial ? 'صحيحة جزئياً 🟡' : 'تحتاج مراجعة ❌'}
                      </Text>
                      {fb.feedback ? (
                        <Text style={[typography.body, { textAlign: 'right', marginTop: 8 }]}>{String(fb.feedback)}</Text>
                      ) : null}
                      {Array.isArray(fb.steps) && fb.steps.length > 0 ? (
                        <View style={{ marginTop: 8 }}>
                          {fb.steps.map((s: any, i: number) => (
                            <Text key={i} style={[typography.caption, { textAlign: 'right' }]}>
                              • {typeof s === 'string' ? s : s?.text || s?.description || JSON.stringify(s)}
                            </Text>
                          ))}
                        </View>
                      ) : null}
                      {fb.correctExample ? (
                        <Text style={[typography.caption, { textAlign: 'right', marginTop: 8, color: colors.success }]}>
                          الإجابة النموذجية: {String(fb.correctExample)}
                        </Text>
                      ) : null}
                    </Card>
                  );
                })}
            </View>
          ) : null}
        </View>
      </Screen>
    );
  }

  if (phase === 'intro') {
    return (
      <Screen>
        {notifs.length ? (
          <View style={{ gap: 8, marginBottom: 12 }}>
            {notifs.map((n) => (
              <View key={n.id} style={styles.notifCard}>
                <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={[styles.notifTitle, { flex: 1 }]}>🔔 {n.title}</Text>
                  <Pressable onPress={() => dismissNotif(n.id)} hitSlop={8}>
                    <Text style={styles.notifClose}>✕</Text>
                  </Pressable>
                </View>
                <Text style={styles.notifMsg}>{n.message}</Text>
                {n.image ? <Image source={{ uri: n.image }} style={styles.notifImage} resizeMode="cover" /> : null}
                {n.link ? (
                  <Pressable onPress={() => Linking.openURL(n.link!).catch(() => {})} hitSlop={4}>
                    <Text style={styles.notifLink}>🔗 فتح الرابط المرفق</Text>
                  </Pressable>
                ) : null}
                <Text style={styles.notifMeta}>إشعار من إدارة المنصة{n.created_at ? ` • ${new Date(n.created_at).toLocaleDateString('ar-EG')}` : ''}</Text>
              </View>
            ))}
          </View>
        ) : null}
        <Text style={[typography.h1, styles.center]}>{quiz.title}</Text>
        {quiz.teacher_name ? <Text style={[typography.bodySecondary, styles.center]}>المعلم: {quiz.teacher_name}</Text> : null}
        <Text style={[typography.caption, styles.center]}>
          {quiz.questions.length} سؤال{timeLimitMin ? ` • ${timeLimitMin} دقيقة` : ''}
        </Text>

        <Card style={{ marginTop: 16 }}>
          <Input label="اسم الطالب" value={studentName} onChangeText={setStudentName} maxLength={LIMITS.studentNameMax} />
          {fieldMode('center_name') !== 'hidden' && Array.isArray(quiz.teacher_groups) && quiz.teacher_groups.length > 0 ? (
            <View style={{ marginBottom: 10 }}>
              <Text style={typography.label}>اختر مجموعتك / ميعادك</Text>
              <View style={styles.groupsRow}>
                {quiz.teacher_groups.map((g) => {
                  const on = centerName === g;
                  return (
                    <Pressable key={g} onPress={() => setCenterName(on ? '' : g)} style={[styles.groupChip, on && styles.groupChipOn]}>
                      <Text style={[styles.groupChipText, on && styles.groupChipTextOn]}>{g}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
          {fieldMode('center_name') !== 'hidden' ? (
            <Input
              label={`${Array.isArray(quiz.teacher_groups) && quiz.teacher_groups.length > 0 ? 'أو اكتب مجموعة أخرى' : 'اسم السنتر / المجموعة'}${fieldMode('center_name') === 'required' ? '' : ' (اختياري)'}`}
              value={centerName}
              onChangeText={setCenterName}
              maxLength={LIMITS.centerNameMax}
            />
          ) : null}
          {fieldMode('grade_level') !== 'hidden' ? (
            <Input label={`المرحلة الدراسية${fieldMode('grade_level') === 'required' ? '' : ' (اختياري)'}`} value={gradeLevel} onChangeText={setGradeLevel} maxLength={100} />
          ) : null}
          {fieldMode('parent_phone') !== 'hidden' ? (
            <Input label={`رقم ولي الأمر${fieldMode('parent_phone') === 'required' ? '' : ' (اختياري)'}`} value={parentPhone} onChangeText={setParentPhone} keyboardType="phone-pad" maxLength={LIMITS.phoneMax} />
          ) : null}
          {fieldMode('student_phone') !== 'hidden' ? (
            <Input label={`رقم الطالب${fieldMode('student_phone') === 'required' ? '' : ' (اختياري)'}`} value={studentPhone} onChangeText={setStudentPhone} keyboardType="phone-pad" maxLength={LIMITS.phoneMax} />
          ) : null}
          {(quiz.custom_fields || []).filter((cf) => cf.label.trim()).map((cf) => (
            <Input
              key={cf.id}
              label={`${cf.label}${cf.required ? '' : ' (اختياري)'}`}
              value={customAnswers[cf.id] || ''}
              onChangeText={(t) => setCustomAnswers((prev) => ({ ...prev, [cf.id]: t }))}
              maxLength={300}
            />
          ))}
          {quiz.require_student_code ? (
            <Input label="كود الطالب" value={studentCode} onChangeText={setStudentCode} autoCapitalize="characters" />
          ) : null}
          {formError ? <Text style={styles.error}>{formError}</Text> : null}
          <Button title="بدء الاختبار" onPress={start} loading={submitting} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Text style={[typography.h2, styles.center]}>{quiz.title}</Text>
      {secondsLeft !== null ? (
        <Text style={[styles.timer, secondsLeft <= 60 && styles.timerUrgent]}>
          ⏱ {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
        </Text>
      ) : null}
      {leftAppCount > 0 ? (
        <Text style={styles.cheatWarn}>⚠️ خروج من التطبيق مسجّل: {leftAppCount}/3</Text>
      ) : null}
      {quiz.questions.map((q, i) => (
        <QuestionCard
          key={q.id}
          question={q}
          index={i}
          value={answers[q.id] ?? null}
          onChange={(v) => setAnswers((prev) => ({ ...prev, [q.id]: v }))}
        />
      ))}
      <Button title="تسليم الإجابات" onPress={submit} loading={submitting} style={styles.submit} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center', marginTop: 8 },
  error: { color: colors.danger, textAlign: 'right', writingDirection: 'rtl', marginBottom: 10 },
  submit: { marginVertical: 16 },
  doneWrap: { alignItems: 'center', marginTop: 60, gap: 12 },
  doneEmoji: { fontSize: 56 },
  timer: { textAlign: 'center', fontSize: 18, fontWeight: '800', color: colors.textSecondary, marginTop: 8 },
  timerUrgent: { color: colors.danger },
  scoreCard: { alignItems: 'center', padding: 24, alignSelf: 'stretch' },
  scoreText: { fontSize: 40, fontWeight: '800', color: colors.pen },
  notifCard: { backgroundColor: '#b45309', borderRadius: radius.md, padding: 12 },
  notifTitle: { color: '#fff', fontWeight: '800', fontSize: 14, textAlign: 'right' },
  notifMsg: { color: '#fef3c7', fontSize: 12, lineHeight: 20, textAlign: 'right', writingDirection: 'rtl', marginTop: 4 },
  notifMeta: { color: '#fde68a', fontSize: 10, textAlign: 'right', marginTop: 6 },
  notifImage: { width: '100%', height: 130, borderRadius: radius.sm, marginTop: 8 },
  notifLink: { color: '#fff', fontWeight: '800', fontSize: 12, textAlign: 'right', marginTop: 8, textDecorationLine: 'underline' },
  notifClose: { color: '#fff', fontWeight: '800', fontSize: 14, paddingHorizontal: 6 },
  cheatWarn: { textAlign: 'center', fontSize: 12, fontWeight: '700', color: colors.danger, marginTop: 4 },
  groupsRow: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  groupChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  groupChipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  groupChipText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  groupChipTextOn: { color: '#fff' },
});
