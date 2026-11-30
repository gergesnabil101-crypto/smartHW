import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { Pressable } from 'react-native';
import { Screen } from '../../components/Screen';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { Loading, ErrorState } from '../../components/Feedback';
import { getPricing, adminUpdatePricing, PricingConfig } from '../../lib/services';
import { PLANS, CURRENCIES } from '../../lib/plans';
import { useAuth, isAdminUser } from '../../store/AuthContext';
import { colors, typography } from '../../theme';

/** Admin pricing panel: token profit margin (billing multipliers) + per-plan prices. */
export default function AdminPricingScreen() {
  const { user, profile, initialized } = useAuth();
  const isAdmin = isAdminUser(profile as any, user?.email);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [flashMult, setFlashMult] = useState('5');
  const [proMult, setProMult] = useState('6');
  const [flashPrice, setFlashPrice] = useState('200');
  const [proPrice, setProPrice] = useState('250');
  const [planPrices, setPlanPrices] = useState<Record<string, { monthly: string; yearly: string }>>({});
  const [currency, setCurrency] = useState('EGP');
  const [currencyLabel, setCurrencyLabel] = useState('ج.م');
  const [flashModel, setFlashModel] = useState('gemini-3.8-flash');
  const [proModel, setProModel] = useState('gemini-3.1-pro-preview');
  const [imageModel, setImageModel] = useState('gemini-3.1-flash-image');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const cfg: PricingConfig = await getPricing();
      if (cfg.flash_output_multiplier != null) setFlashMult(String(cfg.flash_output_multiplier));
      if (cfg.pro_output_multiplier != null) setProMult(String(cfg.pro_output_multiplier));
      if (cfg.flash_price_per_million != null) setFlashPrice(String(cfg.flash_price_per_million));
      if (cfg.pro_price_per_million != null) setProPrice(String(cfg.pro_price_per_million));
      if (cfg.currency) setCurrency(String(cfg.currency).toUpperCase());
      if (cfg.currency_label) setCurrencyLabel(String(cfg.currency_label));
      if (cfg.flash_model) setFlashModel(String(cfg.flash_model));
      if (cfg.pro_model) setProModel(String(cfg.pro_model));
      if (cfg.image_model) setImageModel(String(cfg.image_model));
      const pp: Record<string, { monthly: string; yearly: string }> = {};
      for (const p of PLANS) {
        const o = cfg.plan_prices?.[p.id];
        pp[p.id] = { monthly: String(o?.monthly ?? p.monthlyPrice), yearly: String(o?.yearly ?? p.yearlyPrice) };
      }
      setPlanPrices(pp);
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل إعدادات التسعير.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (user) load(); }, [user]);

  const save = async () => {
    const num = (s: string) => {
      const n = Number(s);
      return isFinite(n) && n > 0 ? n : null;
    };
    const fm = num(flashMult); const pm = num(proMult);
    const fp = num(flashPrice); const pp = num(proPrice);
    if (!fm || !pm) return Alert.alert('قيمة غير صالحة', 'مضاعف التوكنز يجب أن يكون رقماً موجباً.');
    if (!fp || !pp) return Alert.alert('قيمة غير صالحة', 'سعر المليون يجب أن يكون رقماً موجباً.');
    const modelOk = (s: string) => /^[a-z0-9][a-z0-9.\-_]{2,63}$/i.test(s.trim()) && s.trim().toLowerCase().includes('gemini');
    const fModel = flashModel.trim(); const pModel = proModel.trim(); const iModel = imageModel.trim();
    if (!modelOk(fModel) || !modelOk(pModel) || !modelOk(iModel)) {
      return Alert.alert('قيمة غير صالحة', 'اسم النموذج يجب أن يكون معرّف Gemini صحيحاً (مثل gemini-3.8-flash).');
    }
    const prices: Record<string, { monthly?: number; yearly?: number }> = {};
    for (const [id, v] of Object.entries(planPrices)) {
      const m = num(v.monthly); const y = num(v.yearly);
      if (!m || !y) return Alert.alert('قيمة غير صالحة', `راجع أسعار الباقة: ${id}`);
      prices[id] = { monthly: m, yearly: y };
    }
    setSaving(true);
    try {
      await adminUpdatePricing({
        flash_output_multiplier: fm,
        pro_output_multiplier: pm,
        flash_price_per_million: fp,
        pro_price_per_million: pp,
        plan_prices: prices,
        currency,
        currency_label: currencyLabel.trim() || CURRENCIES[currency] || currency,
        flash_model: fModel,
        pro_model: pModel,
        image_model: iModel,
      });
      Alert.alert('تم الحفظ', 'تم تحديث إعدادات التسعير والنماذج.');
    } catch (e: any) {
      Alert.alert('فشل الحفظ', e?.message || 'حاول مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  if (initialized && !user) return <Redirect href="/(auth)/login" />;
  // Gate AFTER the pricing fetch resolves — profile may still be loading on cold start.
  if (initialized && user && !isAdmin && !loading) {
    return <Screen edges={['left','right','bottom']}><ErrorState message="غير مصرح — هذه الصفحة متاحة لمديري المنصة فقط." /></Screen>;
  }

  return (
    <Screen edges={['left','right','bottom']}>
      <Text style={[typography.h2, { marginBottom: 4 }]}>⚙️ إعدادات التسعير</Text>
      <Text style={[typography.caption, styles.hint]}>
        مضاعف التوكنز هو هامش الربح: عدد التوكنز المحتسبة على العميل مقابل كل توكن يستهلكه النموذج فعلياً.
      </Text>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <>
          <Card>
            <Text style={typography.h3}>🪙 هامش ربح التوكنز</Text>
            <Input label="مضاعف فلاش (توكنز محتسبة لكل توكن فعلي)" value={flashMult} onChangeText={setFlashMult} keyboardType="decimal-pad" />
            <Input label="مضاعف برو" value={proMult} onChangeText={setProMult} keyboardType="decimal-pad" />
          </Card>
          <Card>
            <Text style={typography.h3}>🌍 عملة التسعير</Text>
            <Text style={[typography.caption, { textAlign: 'right', marginBottom: 8 }]}>
              العملة المعروضة للمشتركين في جميع الأسعار — اختر كود العملة ويمكنك تخصيص الرمز الظاهر.
            </Text>
            <View style={styles.curRow}>
              {Object.keys(CURRENCIES).map((c) => (
                <Pressable
                  key={c}
                  style={[styles.curChip, currency === c && styles.curChipOn]}
                  onPress={() => { setCurrency(c); setCurrencyLabel(CURRENCIES[c]); }}
                >
                  <Text style={[styles.curChipText, currency === c && styles.curChipTextOn]}>{c} {CURRENCIES[c]}</Text>
                </Pressable>
              ))}
            </View>
            <Input label="الرمز المعروض (مثال: ج.م / $ / ر.س)" value={currencyLabel} onChangeText={setCurrencyLabel} />
          </Card>
          <Card>
            <Text style={typography.h3}>🤖 نماذج Gemini</Text>
            <Text style={[typography.caption, { textAlign: 'right', marginBottom: 8 }]}>
              معرّفات النماذج المستخدمة في التوليد والتصحيح — غيّرها عند صدور نسخة أحدث دون تحديث التطبيق. تُطبّق على السيرفر خلال دقيقة.
            </Text>
            <Input label="نموذج فلاش (التوليد والتصحيح العادي)" value={flashModel} onChangeText={setFlashModel} autoCapitalize="none" autoCorrect={false} />
            <Input label="نموذج برو (التصحيح المتقدم)" value={proModel} onChangeText={setProModel} autoCapitalize="none" autoCorrect={false} />
            <Input label="نموذج الصور و OCR" value={imageModel} onChangeText={setImageModel} autoCapitalize="none" autoCorrect={false} />
          </Card>
          <Card>
            <Text style={typography.h3}>💵 سعر المليون توكن ({currencyLabel || 'ج.م'})</Text>
            <Input label="سعر مليون توكن — فلاش" value={flashPrice} onChangeText={setFlashPrice} keyboardType="decimal-pad" />
            <Input label="سعر مليون توكن — برو" value={proPrice} onChangeText={setProPrice} keyboardType="decimal-pad" />
          </Card>
          <Card>
            <Text style={typography.h3}>📦 أسعار الباقات (شهري / سنوي)</Text>
            {PLANS.map((p) => (
              <View key={p.id} style={styles.planRow}>
                <Text style={styles.planName} numberOfLines={1}>{p.name}</Text>
                <View style={styles.planInputs}>
                  <Input
                    label="شهري"
                    value={planPrices[p.id]?.monthly ?? String(p.monthlyPrice)}
                    onChangeText={(t) => setPlanPrices((s) => ({ ...s, [p.id]: { ...(s[p.id] || { yearly: String(p.yearlyPrice) }), monthly: t } }))}
                    keyboardType="decimal-pad"
                    style={styles.planInput}
                  />
                  <Input
                    label="سنوي"
                    value={planPrices[p.id]?.yearly ?? String(p.yearlyPrice)}
                    onChangeText={(t) => setPlanPrices((s) => ({ ...s, [p.id]: { ...(s[p.id] || { monthly: String(p.monthlyPrice) }), yearly: t } }))}
                    keyboardType="decimal-pad"
                    style={styles.planInput}
                  />
                </View>
              </View>
            ))}
          </Card>
          <Button title={saving ? 'جاري الحفظ...' : '💾 حفظ إعدادات التسعير'} onPress={save} loading={saving} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hint: { marginBottom: 12, writingDirection: 'rtl', textAlign: 'right' },
  planRow: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, marginTop: 10 },
  planName: { ...typography.label, marginBottom: 4 },
  planInputs: { flexDirection: 'row-reverse', gap: 10 },
  planInput: { flex: 1 },
  curRow: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  curChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  curChipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  curChipText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  curChipTextOn: { color: '#fff' },
});
