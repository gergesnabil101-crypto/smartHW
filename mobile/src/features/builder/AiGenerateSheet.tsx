import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { aiGenerate } from '../../lib/services';
import { api } from '../../lib/api';
import { useAuth } from '../../store/AuthContext';
import type { Question } from '../../types';
import { colors, radius, typography } from '../../theme';

interface Props {
  subject?: string;
  onQuestions: (qs: Question[]) => void;
  onClose: () => void;
}

let counter = 0;
const newId = () => `q_${Date.now()}_${counter++}`;

/** Normalized [ymin, xmin, ymax, xmax] box (0-1000) of a question's figure. */
interface ImageBox { ymin: number; xmin: number; ymax: number; xmax: number; page: number }
type ExtractedQuestion = Question & { imageBox?: ImageBox };

function parseBox(q: any): ImageBox | undefined {
  const b = q?.imageBox;
  if (!Array.isArray(b) || b.length !== 4 || b.some((n: any) => typeof n !== 'number')) return undefined;
  const [ymin, xmin, ymax, xmax] = b.map((n: number) => Math.min(1000, Math.max(0, Math.round(n))));
  if (ymax - ymin < 15 || xmax - xmin < 15) return undefined;
  const page = Math.max(1, Math.round(Number(q?.imagePage) || 1));
  return { ymin, xmin, ymax, xmax, page };
}

function parseQuestionsJson(raw: string): ExtractedQuestion[] {
  const cleaned = (raw || '').replace(/```json|```/g, '').trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end === -1) return [];
  try {
    const arr = JSON.parse(cleaned.slice(start, end + 1));
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((q) => q && typeof q.text === 'string' && q.text.trim())
      .map((q) => ({
        id: newId(),
        text: String(q.text).trim(),
        type: ['multiple-choice', 'true-false', 'essay'].includes(q.type) ? q.type : 'multiple-choice',
        options: Array.isArray(q.options) ? q.options.map(String) : [],
        correctOptionIndex: typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : 0,
        modelAnswer: q.modelAnswer ? String(q.modelAnswer) : undefined,
        imageBox: parseBox(q),
        points: 1,
      }));
  } catch {
    return [];
  }
}

const RESPONSE_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      text: { type: 'STRING' },
      type: { type: 'STRING' },
      options: { type: 'ARRAY', items: { type: 'STRING' } },
      correctAnswer: { type: 'STRING' },
      correctOptionIndex: { type: 'INTEGER' },
      modelAnswer: { type: 'STRING' },
      imageBox: { type: 'ARRAY', items: { type: 'INTEGER' } },
      imagePage: { type: 'INTEGER' },
    },
    required: ['text', 'type', 'options', 'correctAnswer', 'correctOptionIndex', 'modelAnswer'],
  },
};

const EXTRACTION_INSTRUCTIONS = `أنت خبير تربوي ومعد اختبارات أول. حوّل محتوى هذا الملف/الصورة إلى بنك أسئلة دقيق لاختبار تعليمي، مع حل كل مسألة بدقة علمية تامة.

قواعد إلزامية:
1. استخرج كل سؤال وتمرين ومسألة في الملف من أوله لآخره دون استثناء — ممنوع الاكتفاء بعينة.
   - انتبه للصفحات متعددة الأعمدة: اقرأ كل الأعمدة بالكامل.
   - الأسئلة الفرعية (أ، ب، ج) تُستخرج كل منها كسؤال مستقل.
2. دقة فائقة في قراءة الرموز العلمية والرياضية والفيزيائية والكيميائية (أولوية قصوى):
   - الأرقام السفلية والعلوية والأسس: H₂O لا تُقرأ H2O خطأً والعكس — ميّز بين الرقم السفلي في الصيغة ($H_{2}O$) والمعامل قبلها ($2H_{2}O$).
   - المعادلات والمتباينات والكسور والجذور والتكاملات والزوايا: اكتبها بتنسيق LaTeX القياسي داخل $...$ (مثل $\\frac{a}{b}$, $\\sqrt{x}$, $x^{2}$, $v^{\\circ}$, $\\Delta$, $\\theta$, $\\pi$, $\\alpha$, $\\Omega$, $\\mu$).
   - وحدات القياس الفيزيائية والرموز العلمية والحروف اليونانية ورموز العناصر بحالة أحرفها الصحيحة (Na لا Na، Fe لا FE).
   - الأرقام العشرية والفواصل بدقة تامة (0.5 لا تصبح 5).
3. دقة فائقة في قراءة المرفق والتمييز البصري داخله (أولوية قصوى):
   - اقرأ الملف بأقصى درجات الدقة مهما كانت جودة الصورة أو المسح الضوئي أو خط اليد، ولا تخمّن كلمة غامضة إلا بسياق علمي سليم.
   - أي كلمة تحتها خط في الأصل يجب إحاطتها بوسم <u>الكلمة</u> في نص السؤال أو الخيارات.
   - أي نص مكتوب بلون مختلف عن باقي المستند (أحمر/أزرق/أخضر...) أو مظلّل/مميّز بهايلايت: اقرأه بدقة تامة — في أوراق العمل يعلّم غالباً الإجابة الصحيحة أو نقطة مهمة؛ إن كان يعلّم إجابة فاستخدمه لتحديد correctOptionIndex الصحيح.
4. حل كل مسألة بنفسك بدقة علمية عالية: حدد الإجابة الصحيحة (correctOptionIndex مطابق لنص correctAnswer)، واكتب الإجابة النموذجية وخطوات الحل في modelAnswer مع الحفاظ على دقة الرموز العلمية والرياضية نفسها (LaTeX داخل $...$). ممنوع التخمين أو وضع 0 افتراضياً دون حل.
5. الأنواع: 'multiple-choice' (4 خيارات)، 'true-false' (["True","False"] إنجليزي أو ["صح","خطأ"] عربي)، 'essay' (options: []).
6. ربط الأشكال بالأسئلة (مهم جداً): إذا كان السؤال يعتمد على شكل/رسم/مخطط/جدول مصوّر داخل الصفحة (مثل «الشكل المقابل» أو رسم هندسي أو منحنى):
   - أضف الحقل "imageBox": [ymin, xmin, ymax, xmax] — إحداثيات مُطبَّعة على مقياس 0-1000 من أعلى-يسار الصفحة تحيط بالشكل وحده بإحكام (بدون نص السؤال أو نصوص أخرى قدر الإمكان).
   - وأضف "imagePage": رقم الصفحة التي يوجد فيها الشكل (الصفحة الأولى = 1).
   - في نص السؤال أبقِ إشارة الشكل كما هي («في الشكل المقابل...») — سيُرفق الشكل بالسؤال تلقائياً.
   - إن لم يكن للسؤال شكل مرتبط فاحذف الحقلين تماماً.
7. حافظ على لغة المستند الأصلية — ممنوع الترجمة.
8. أخرج JSON فقط كمصفوفة كائنات بالحقول: text, type, options, correctAnswer, correctOptionIndex, modelAnswer, imageBox (اختياري), imagePage (اختياري).`;

const DIFFICULTIES = [
  { key: 'easy' as const, label: 'بسيط', desc: 'أسئلة مباشرة تناسب التأسيس والمراجعة السريعة' },
  { key: 'medium' as const, label: 'متوسط', desc: 'أسئلة متوسطة الصعوبة تحتاج فهماً جيداً' },
  { key: 'hard' as const, label: 'متقدم', desc: 'أسئلة متقدمة تحتاج تحليلاً واستنتاجاً وربطاً بين الأفكار' },
  { key: 'mixed' as const, label: 'متدرج', desc: 'وزّع الأسئلة بتدرج واضح: ابدأ بالبسيط المباشر ثم المتوسط ثم المتقدم بحيث يصعب كل سؤال عن سابقه' },
];
type Difficulty = (typeof DIFFICULTIES)[number]['key'];

interface GenParams {
  topic: string;
  grade: string;
  difficulty: Difficulty;
  mcqCount: number;
  tfCount: number;
  essayCount: number;
  sample: string;
  subject?: string;
  hasImage: boolean;
}

function buildPrompt(p: GenParams): string {
  const diff = DIFFICULTIES.find((d) => d.key === p.difficulty) || DIFFICULTIES[1];
  return `أنت خبير تربوي ومعد اختبارات أول. أنشئ اختباراً تعليمياً عن الموضوع التالي: "${p.topic}"${p.grade ? ` — للمرحلة/الصف: ${p.grade}` : ''}${p.subject ? ` في مادة ${p.subject}` : ''}.
${p.hasImage ? '\nأرفقتُ صورة/صور محتوى الدرس — اقرأ محتواها بدقة تامة وابنِ الأسئلة عليها تحديداً (المفاهيم والأمثلة والمصطلحات الواردة فيها).' : ''}
المطلوب بالضبط:
${p.mcqCount > 0 ? `- ${p.mcqCount} سؤال اختيار من متعدد ('type': 'multiple-choice') بأربعة خيارات لكل سؤال مع تحديد correctOptionIndex الصحيح بعد التأكد من الحل.` : ''}
${p.tfCount > 0 ? `- ${p.tfCount} سؤال صح أو خطأ ('type': 'true-false') وخياراته بالضبط ["صح","خطأ"] — correctOptionIndex = 0 إن كانت العبارة صحيحة و 1 إن كانت خاطئة.` : ''}
${p.essayCount > 0 ? `- ${p.essayCount} سؤال مقالي ('type': 'essay') مع إجابة نموذجية شاملة في modelAnswer تتضمن خطوات الحل.` : ''}
- مستوى الصعوبة: ${diff.desc}.
${p.sample.trim() ? `- قلّد أسلوب وصياغة الأسئلة التالية بأقصى درجة (نفس النمط والطول وطريقة الصياغة، مع تغيير المحتوى طبعاً):\n"""\n${p.sample.trim()}\n"""\n` : ''}- استخدم تدوين LaTeX القياسي (محاطاً بـ $...$) لكل المعادلات والرموز الرياضية والفيزيائية والكيميائية — بدقة فائقة في الأرقام السفلية ($H_{2}O$) والعلوية والأسس والكسور والحروف اليونانية والوحدات.
- اكتب في 'modelAnswer' لكل سؤال الإجابة النموذجية مع التفسير وخطوات الحل بنفس دقة الرموز العلمية.
- اكتب في 'correctAnswer' نص الخيار الصحيح المطابق تماماً للخيار في 'options'.
${p.hasImage ? `- إذا اعتمد سؤال على شكل/رسم/جدول مصوّر في الصورة المرفقة: أضف "imageBox": [ymin, xmin, ymax, xmax] بإحداثيات مُطبَّعة 0-1000 تحيط بالشكل بإحكام، و"imagePage": 1 — سيُقتص الشكل ويُرفق بالسؤال تلقائياً. وإلا فاحذف الحقلين.\n` : ''}- حافظ على نفس لغة الموضوع المطلوب.
- أخرج JSON فقط كمصفوفة كائنات بدون أي نص إضافي.`;
}

type Mode = 'topic' | 'file';
interface PickedFile { name: string; mimeType: string; base64: string }

/** Modal sheet: generate questions from a topic, or extract them from a file/image. */
export function AiGenerateSheet({ subject, onQuestions, onClose }: Props) {
  const { profile } = useAuth();
  const [mode, setMode] = useState<Mode>('topic');
  const [topic, setTopic] = useState('');
  const [grade, setGrade] = useState('');
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [mcqCount, setMcqCount] = useState('5');
  const [tfCount, setTfCount] = useState('0');
  const [essayCount, setEssayCount] = useState('0');
  const [sample, setSample] = useState('');
  const [lessonImage, setLessonImage] = useState<PickedFile | null>(null);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [pageFrom, setPageFrom] = useState('');
  const [pageTo, setPageTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const finish = async (raw: string | undefined) => {
    const questions = parseQuestionsJson(raw || '');
    if (questions.length === 0) {
      setError('لم يتم استخراج أسئلة صالحة. جرب ملفاً أو صياغة أوضح.');
      return;
    }
    // Attach the actual figure to each question that referenced one — the
    // server crops the source file (or lesson photo) by the reported boxes.
    const cropSource = file || lessonImage;
    if (cropSource && questions.some((q) => q.imageBox)) {
      try {
        const regions = questions
          .map((q, i) => (q.imageBox ? { key: String(i), ...q.imageBox } : null))
          .filter(Boolean);
        const res = await api.post<{ crops?: { key: string; dataUrl: string }[] }>(
          '/api/images/crop-question-figures',
          { mimeType: cropSource.mimeType, data: cropSource.base64, regions },
          { timeoutMs: 120000 }
        );
        const byKey = new Map((res?.crops || []).map((c) => [c.key, c.dataUrl]));
        questions.forEach((q, i) => {
          const url = byKey.get(String(i));
          if (url) q.image = url;
        });
      } catch { /* crop is best-effort — keep the questions without figures */ }
    }
    questions.forEach((q) => delete q.imageBox);
    onQuestions(questions);
    onClose();
  };

  const aiConfig = { responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA, maxOutputTokens: 8192 };
  const aiMeta = {
    subjectName: subject || profile?.subject,
    planId: profile?.subscription_type,
  };

  const clampCount = (v: string, max = 30) => Math.min(max, Math.max(0, parseInt(v) || 0));

  const generate = async () => {
    if (!topic.trim() && !lessonImage) return setError('اكتب موضوع الاختبار أو أرفق صورة الدرس أولاً.');
    const mcq = clampCount(mcqCount);
    const tf = clampCount(tfCount);
    const essay = clampCount(essayCount);
    if (mcq + tf + essay < 1) return setError('حدد عدداً أكبر من صفر لنوع واحد على الأقل من الأسئلة.');
    if (mcq + tf + essay > 30) return setError('الإجمالي كبير جداً — اجعل مجموع الأسئلة 30 على الأكثر.');
    setBusy(true);
    setError('');
    try {
      const params: GenParams = {
        topic: topic.trim() || 'محتوى الدرس المرفق بالصورة',
        grade: grade.trim(),
        difficulty,
        mcqCount: mcq,
        tfCount: tf,
        essayCount: essay,
        sample,
        subject,
        hasImage: !!lessonImage,
      };
      const parts: any[] = [];
      if (lessonImage) parts.push({ inlineData: { mimeType: lessonImage.mimeType, data: lessonImage.base64 } });
      parts.push({ text: buildPrompt(params) });
      const res = await aiGenerate<{ text?: string }>({
        contents: { parts },
        operation: 'generate_quiz',
        ...aiMeta,
        config: aiConfig,
      });
      finish(res?.text);
    } catch (err: any) {
      setError(err?.message || 'فشل التوليد. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  /** Attach a photo of the lesson (camera or gallery) as generation source. */
  const pickLessonImage = async (useCamera: boolean) => {
    setError('');
    const opts = { quality: 0.85, base64: true as const, mediaTypes: ['images' as const] };
    const res = useCamera
      ? await ImagePicker.launchCameraAsync(opts)
      : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    if (!a.base64) return setError('تعذر قراءة الصورة.');
    setLessonImage({ name: a.fileName || 'lesson.jpg', mimeType: a.mimeType || 'image/jpeg', base64: a.base64 });
  };

  const pickDocument = async () => {
    setError('');
    // base64 is NOT requested from the picker: it loads the whole file into
    // memory and silently returns undefined on large PDFs. Read via
    // expo-file-system instead — same result, works for big files.
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*', 'text/plain',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    let base64 = a.base64 || '';
    if (!base64 && a.uri) {
      try {
        base64 = await FileSystem.readAsStringAsync(a.uri, { encoding: 'base64' });
      } catch {
        base64 = '';
      }
    }
    if (!base64) return setError('تعذر قراءة الملف. جرب ملفاً أصغر.');
    setPageFrom('');
    setPageTo('');
    setFile({ name: a.name || 'file', mimeType: a.mimeType || 'application/pdf', base64 });
  };

  const pickImage = async () => {
    setError('');
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, base64: true });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    if (!a.base64) return setError('تعذر قراءة الصورة.');
    setFile({ name: a.fileName || 'image.jpg', mimeType: a.mimeType || 'image/jpeg', base64: a.base64 });
  };

  const isPdfFile = !!file && (file.mimeType === 'application/pdf' || /\.pdf$/i.test(file.name));

  const extract = async () => {
    if (!file) return setError('اختر ملفاً أو صورة أولاً.');
    const from = Math.max(0, parseInt(pageFrom) || 0);
    const to = Math.max(0, parseInt(pageTo) || 0);
    if (isPdfFile && from > 0 && to > 0 && to < from) {
      return setError('نطاق الصفحات غير صحيح: "إلى" يجب أن تكون أكبر من "من".');
    }
    setBusy(true);
    setError('');
    try {
      let prompt = EXTRACTION_INSTRUCTIONS;
      if (isPdfFile && (from > 0 || to > 0)) {
        prompt += `\n\nمهم جداً: هذا مستند متعدد الصفحات — اقرأ واستخرج الأسئلة من الصفحة ${from || 1} إلى الصفحة ${to || 'الأخيرة'} فقط، وتجاهل كل ما عداها تماماً.`;
      }
      const res = await aiGenerate<{ text?: string }>({
        contents: { parts: [
          { inlineData: { mimeType: file.mimeType, data: file.base64 } },
          { text: prompt },
        ] },
        operation: 'extract_questions',
        ...aiMeta,
        config: aiConfig,
      });
      await finish(res?.text);
    } catch (err: any) {
      setError(err?.message || 'فشل الاستخراج. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <Text style={typography.h3}>توليد أسئلة بالذكاء الاصطناعي</Text>
      <View style={styles.modeRow}>
        <Pressable onPress={() => setMode('topic')} style={[styles.modeChip, mode === 'topic' && styles.modeChipOn]}>
          <Text style={[styles.modeText, mode === 'topic' && styles.modeTextOn]}>من موضوع</Text>
        </Pressable>
        <Pressable onPress={() => setMode('file')} style={[styles.modeChip, mode === 'file' && styles.modeChipOn]}>
          <Text style={[styles.modeText, mode === 'file' && styles.modeTextOn]}>من ملف / صورة</Text>
        </Pressable>
      </View>

      {mode === 'topic' ? (
        <View>
          <Text style={[typography.caption, { marginBottom: 12 }]}>
            اكتب الموضوع أو صوّر صفحات الدرس — وسيتم توليد أسئلة مع الإجابات النموذجية. راجعها قبل الحفظ.
          </Text>
          <Input label="موضوع الدرس" value={topic} onChangeText={setTopic} multiline placeholder="مثال: قوانين نيوتن للحركة" />
          <Input label="المرحلة / الصف (اختياري)" value={grade} onChangeText={setGrade} placeholder="مثال: الصف الثالث الإعدادي" />

          <Text style={styles.fieldLabel}>مستوى الصعوبة</Text>
          <View style={styles.diffRow}>
            {DIFFICULTIES.map((d) => (
              <Pressable key={d.key} onPress={() => setDifficulty(d.key)} style={[styles.modeChip, difficulty === d.key && styles.modeChipOn]}>
                <Text style={[styles.modeText, difficulty === d.key && styles.modeTextOn]}>{d.label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.fieldLabel}>عدد الأسئلة حسب النوع</Text>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Input label="اختيارات" value={mcqCount} onChangeText={setMcqCount} keyboardType="numeric" />
            </View>
            <View style={{ flex: 1 }}>
              <Input label="صح / خطأ" value={tfCount} onChangeText={setTfCount} keyboardType="numeric" />
            </View>
            <View style={{ flex: 1 }}>
              <Input label="مقالي" value={essayCount} onChangeText={setEssayCount} keyboardType="numeric" />
            </View>
          </View>

          <Input
            label="عينة أسئلة للتقليد (اختياري)"
            value={sample}
            onChangeText={setSample}
            multiline
            placeholder="الصق هنا مثالاً أو أكثر من أسئلة بأسلوبك وسيقلّد الذكاء أسلوبها"
          />

          <Text style={styles.fieldLabel}>صورة الدرس (اختياري)</Text>
          <View style={styles.row}>
            <Button title="📷 تصوير الدرس" variant="secondary" onPress={() => pickLessonImage(true)} style={{ flex: 1 }} />
            <Button title="🖼 من المعرض" variant="secondary" onPress={() => pickLessonImage(false)} style={{ flex: 1 }} />
          </View>
          {lessonImage ? (
            <View style={styles.fileBox}>
              <Text style={typography.body} numberOfLines={1}>🖼 {lessonImage.name}</Text>
              <Pressable onPress={() => setLessonImage(null)}><Text style={styles.removeFile}>إزالة</Text></Pressable>
            </View>
          ) : null}

          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.actions}>
            <Button title={busy ? 'جاري التوليد...' : 'توليد الأسئلة'} onPress={generate} loading={busy} style={{ flex: 1 }} />
            <Button title="إلغاء" variant="ghost" onPress={onClose} disabled={busy} />
          </View>
        </View>
      ) : (
        <View>
          <Text style={[typography.caption, { marginBottom: 12 }]}>
            ارفع ملف PDF أو Word أو صورة ورقة أسئلة — سيستخرج الذكاء كل الأسئلة ويحلها.
          </Text>
          <View style={styles.row}>
            <Button title="📄 اختيار ملف" variant="secondary" onPress={pickDocument} style={{ flex: 1 }} />
            <Button title="🖼 اختيار صورة" variant="secondary" onPress={pickImage} style={{ flex: 1 }} />
          </View>
          {file ? (
            <View style={styles.fileBox}>
              <Text style={typography.body} numberOfLines={1}>📎 {file.name}</Text>
              <Pressable onPress={() => setFile(null)}><Text style={styles.removeFile}>إزالة</Text></Pressable>
            </View>
          ) : null}
          {isPdfFile ? (
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Input label="من صفحة (اختياري)" value={pageFrom} onChangeText={setPageFrom} keyboardType="numeric" placeholder="1" />
              </View>
              <View style={{ flex: 1 }}>
                <Input label="إلى صفحة (اختياري)" value={pageTo} onChangeText={setPageTo} keyboardType="numeric" placeholder="الأخيرة" />
              </View>
            </View>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.actions}>
            <Button title={busy ? 'جاري الاستخراج...' : 'استخراج الأسئلة'} onPress={extract} loading={busy} disabled={!file} style={{ flex: 1 }} />
            <Button title="إلغاء" variant="ghost" onPress={onClose} disabled={busy} />
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  modeRow: { flexDirection: 'row-reverse', gap: 8, marginVertical: 12 },
  modeChip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  modeChipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  modeText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  modeTextOn: { color: '#fff' },
  row: { flexDirection: 'row', gap: 10 },
  fieldLabel: { fontSize: 13, fontWeight: '700', color: colors.textSecondary, textAlign: 'right', writingDirection: 'rtl', marginTop: 8, marginBottom: 6 },
  diffRow: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  error: { color: colors.danger, textAlign: 'right', writingDirection: 'rtl', marginBottom: 10 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  fileBox: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: 10, marginTop: 10 },
  removeFile: { color: colors.danger, fontWeight: '700', fontSize: 12 },
});
