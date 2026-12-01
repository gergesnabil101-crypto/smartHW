import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect } from 'expo-router';
import Constants from 'expo-constants';
import * as ImagePicker from 'expo-image-picker';
import { doc, setDoc, updateDoc, collection } from 'firebase/firestore';
import { useAuth } from '../store/AuthContext';
import { db } from '../lib/firebase';
import { getPricing, verifyPlayPurchase } from '../lib/services';
import { useIAP, fetchProducts as fetchStoreProducts } from 'expo-iap';
import { PLANS, currencyLabel, type PlanOption } from '../lib/plans';
import { Screen } from '../components/Screen';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import { Loading } from '../components/Feedback';
import { colors, radius, typography } from '../theme';

const SUPPORT_PHONE = '201223819680';
const MAX_RECEIPT_CHARS = 2_900_000;
// 'iap' = Google Play Billing only (store-compliant). 'manual' = receipt upload
// flow used on the web. Controlled via expo.extra.paymentsMode in app.json.
const PAYMENTS_MODE = (Constants.expoConfig?.extra as any)?.paymentsMode === 'manual' ? 'manual' : 'iap';
// expo-iap's native module doesn't exist inside Expo Go — mounting useIAP there
// only produces a console error, so the bridge component is skipped entirely.
// Require a known executionEnvironment: if the constant is missing, stay off.
const IAP_AVAILABLE =
  PAYMENTS_MODE === 'iap' &&
  Constants.executionEnvironment != null &&
  Constants.executionEnvironment !== 'storeClient' &&
  Constants.appOwnership !== 'expo';

// Google Play SKUs are fixed products — when paying via the store the millions
// counter can only pick sizes that exist as Play subscriptions.
const IAP_SIZES = [1, 2, 3, 5, 10];
const MAX_MILLIONS = 50;

const SYSTEMS: { group: 'tokens' | 'pro_tokens'; pro: boolean; title: string; desc: string }[] = [
  { group: 'tokens', pro: false, title: 'نظام فلاش ⚡', desc: 'نموذج فلاش فائق السرعة — الأنسب للتصحيح اليومي السريع' },
  { group: 'pro_tokens', pro: true, title: 'نظام برو 👑', desc: 'استدلال وتفكير عميق (Gemini Pro) — الأدق للمقالات والأسئلة المعقدة' },
];

interface IapApi {
  connected: boolean;
  subscriptions: any[];
  requestPurchase: (req: any) => Promise<unknown>;
  finishTransaction: (req: { purchase: any; isConsumable?: boolean }) => Promise<unknown>;
}

/** Mounts useIAP and reports the store API back to the parent. Renders nothing. */
function PlayBillingBridge({
  onApi,
  onPurchaseSuccess,
  onPurchaseError,
}: {
  onApi: (api: IapApi) => void;
  onPurchaseSuccess: (purchase: any) => void;
  onPurchaseError: (error: any) => void;
}) {
  const iap = useIAP({ onPurchaseSuccess, onPurchaseError, onError: () => {} });

  useEffect(() => {
    onApi({
      connected: iap.connected,
      subscriptions: iap.subscriptions as any[],
      requestPurchase: iap.requestPurchase,
      finishTransaction: iap.finishTransaction,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iap.connected, iap.subscriptions]);

  useEffect(() => {
    if (iap.connected) {
      iap.fetchProducts({ skus: PLANS.map((p) => p.id), type: 'subs' }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iap.connected]);

  return null;
}

export default function SubscriptionScreen() {
  const { initialized, user, profile, refreshProfile } = useAuth();
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [selected, setSelected] = useState<PlanOption | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null); // data URL
  const [submitting, setSubmitting] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [pricePerMillion, setPricePerMillion] = useState({ flash: 200, pro: 250 });
  const [cur, setCur] = useState('ج.م');
  const [verifying, setVerifying] = useState(false);
  const [iapApi, setIapApi] = useState<IapApi>({ connected: false, subscriptions: [], requestPurchase: async () => {}, finishTransaction: async () => {} });
  const { connected, subscriptions } = iapApi;
  // عداد الملايين لكل نظام — المستخدم يختار كم مليون توكن يريد ويظهر سعر الدفع.
  const [millions, setMillions] = useState<Record<'tokens' | 'pro_tokens', number>>({ tokens: 2, pro_tokens: 2 });

  const handlePurchaseSuccess = async (purchase: any) => {
    try {
      setVerifying(true);
      const token = purchase?.purchaseToken ?? purchase?.purchaseTokenAndroid;
      const productId = String(purchase?.productId ?? purchase?.id ?? '');
      if (!token || !productId) throw new Error('بيانات الشراء ناقصة من المتجر.');
      await verifyPlayPurchase(productId, String(token));
      await iapApi.finishTransaction({ purchase, isConsumable: false }).catch(() => {});
      await refreshProfile?.().catch(() => {});
      setSelected(null);
      Alert.alert('تم تفعيل اشتراكك ✅', 'شكراً! تم تفعيل باقتك عبر Google Play ورصيدك الجديد جاهز.');
    } catch (e: any) {
      Alert.alert('تعذر تفعيل الاشتراك', 'تم الدفع لدى المتجر لكن فشل التفعيل — تواصل معنا عبر واتساب وسنفعّله يدوياً فوراً.\n' + (e?.message || ''));
    } finally {
      setVerifying(false);
    }
  };

  const handlePurchaseError = (error: any) => {
    if (String(error?.code || '') === 'user-cancelled') return;
    Alert.alert('فشل الشراء', error?.message || 'حدث خطأ أثناء الدفع عبر Google Play.');
  };

  const playPrice = (p: PlanOption): string | null => {
    const s = (subscriptions as any[]).find((x) => String(x.id ?? x.productId ?? '') === p.id);
    return s?.displayPrice ?? s?.localizedPrice ?? null;
  };

  const buyWithPlay = async (p: PlanOption) => {
    if (!connected) {
      return Alert.alert('المتجر غير متصل', 'الشراء داخل التطبيق يعمل على النسخة المثبتة من Google Play. في Expo Go الميزة معطلة.', [
        { text: 'حسناً', style: 'cancel' },
        { text: 'واتساب', onPress: askWhatsApp },
      ]);
    }
    // When the yearly cycle is selected, pick the product's 'yearly' base plan.
    // expo-iap returns ProductSubscriptionAndroid.subscriptionOffers with
    // basePlanIdAndroid / offerTokenAndroid / period fields. We fetch fresh at
    // purchase time because the eager hook fetch can silently leave state empty.
    let subscriptionOffers: { sku: string; offerToken: string }[] | undefined;
    if (cycle === 'yearly') {
      let offers: any[] =
        (subscriptions as any[]).find((x) => String(x.id ?? x.productId ?? '') === p.id)?.subscriptionOffers || [];
      if (!offers.length) {
        try {
          const fresh = (await fetchStoreProducts({ skus: [p.id], type: 'subs' })) as any[] | null;
          offers = (fresh || []).find((x) => String(x?.id ?? '') === p.id)?.subscriptionOffers || [];
        } catch { /* fall through to the diagnostic alert */ }
      }
      const yearly = offers.find((o) =>
        String(o?.basePlanIdAndroid || o?.basePlanId || o?.basePlan?.id || '') === 'yearly' ||
        o?.period?.unit === 'year' ||
        String(
          o?.pricingPhasesAndroid?.pricingPhaseList?.[0]?.billingPeriod ||
          o?.pricingPhases?.pricingPhaseList?.[0]?.billingPeriod || ''
        ) === 'P1Y'
      );
      const offerToken = yearly?.offerTokenAndroid || yearly?.offerToken;
      if (offerToken) {
        subscriptionOffers = [{ sku: p.id, offerToken }];
      } else {
        const ids = offers.map((o) => String(o?.basePlanIdAndroid || o?.basePlanId || '?')).join(', ') || 'لا توجد عروض';
        Alert.alert('الخطة السنوية غير متاحة بعد', `لم يظهر العرض السنوي لهذا المنتج في المتجر بعد (الخطط الحالية: ${ids}). تأكد من تفعيل الخطة الأساسية «yearly» في Play Console ثم أعد المحاولة.`);
        return;
      }
    }
    iapApi.requestPurchase({
      request: { google: { skus: [p.id], subscriptionOffers, obfuscatedAccountId: user?.uid || undefined } },
      type: 'subs',
    }).catch(() => {});
  };

  useEffect(() => {
    getPricing()
      .then((cfg) => {
        setPricePerMillion({
          flash: Number(cfg?.flash_price_per_million) > 0 ? Number(cfg.flash_price_per_million) : 200,
          pro: Number(cfg?.pro_price_per_million) > 0 ? Number(cfg.pro_price_per_million) : 250,
        });
        setCur(currencyLabel(cfg));
      })
      .catch(() => {});
  }, []);

  // Prices are fully automatic: monthly = millions × price-per-million for that
  // system (flash/pro), yearly = 10 months (2 months free).
  const price = useMemo(
    () => (p: PlanOption) => Number(cycle === 'monthly' ? p.monthlyPrice : p.yearlyPrice) || p.monthlyPrice,
    [cycle]
  );

  // --- Millions counter: builds a plan from "price per million × chosen millions" ---
  const setM = (g: 'tokens' | 'pro_tokens', v: number) =>
    setMillions((prev) => ({ ...prev, [g]: Math.min(MAX_MILLIONS, Math.max(1, Math.round(v) || 1)) }));

  const stepM = (g: 'tokens' | 'pro_tokens', dir: 1 | -1) => {
    const m = millions[g] || 1;
    if (IAP_AVAILABLE) {
      // Snap to the sizes that actually exist as Play store products.
      const i = IAP_SIZES.indexOf(m);
      setM(g, IAP_SIZES[Math.min(IAP_SIZES.length - 1, Math.max(0, i + dir))]);
    } else {
      setM(g, m + dir);
    }
  };

  const planFor = (g: 'tokens' | 'pro_tokens'): PlanOption => {
    const m = millions[g] || 1;
    const pro = g === 'pro_tokens';
    const ppm = pro ? pricePerMillion.pro : pricePerMillion.flash;
    const sku = `${pro ? 'pro_' : ''}token_${m}m`;
    const base = PLANS.find((p) => p.id === sku);
    return {
      id: sku,
      name: `باقة ${m} مليون توكن${pro ? ' برو 👑' : ''}`,
      group: g,
      monthlyPrice: m * ppm,
      yearlyPrice: m * ppm * 10,
      popular: m === 2,
      features: base?.features || [
        pro ? 'استدلال وتفكير عميق (Gemini Pro)' : 'نموذج فلاش فائق السرعة',
        `تكفي ~${Math.round(m * (pro ? 1600 : 2000)).toLocaleString('en')} إجابة مقالية`,
      ],
    };
  };

  // IAP can only purchase sizes that exist as Play products.
  const iapBuyable = (p: PlanOption | null) =>
    !IAP_AVAILABLE || IAP_SIZES.includes(Number(((p?.id.match(/(\d+)m/) || [])[1]) || 0));


  const MILLION = 1_000_000;
  const isPro = profile?.preferred_ai_model === 'pro' || (profile?.preferred_ai_model as any) === 'gemini_pro' || String(profile?.subscription_type || '').startsWith('pro_');

  // Remaining-token upgrade cost — mirrors web calculateProUpgradeCost()
  const upgradeCalc = useMemo(() => {
    const p: any = profile || {};
    let limit = Number(p.tokens_limit || p.token_balance || p.total_tokens || 0) || 0;
    if (!limit && Number(p.custom_tokens_millions) > 0) limit = Number(p.custom_tokens_millions) * MILLION;
    if (!limit) {
      const plan = PLANS.find((pl) => pl.id === p.subscription_type || pl.id === p.subscriptionPlan);
      if (plan) {
        const n = plan.id.match(/(\d+(?:\.\d+)?)\s*M/i);
        limit = n ? parseFloat(n[1]) * MILLION : MILLION;
      } else {
        const m = String(p.subscription_type || '').match(/(\d+(?:\.\d+)?)\s*[mM]/);
        limit = m ? parseFloat(m[1]) * MILLION : MILLION;
      }
      if (String(p.billing_cycle || '') === 'yearly' && limit < 10 * MILLION) limit *= 12;
    }
    const totalLimit = limit + Math.max(0, Number(p.extra_tokens) || 0);
    const used = Math.max(0, Number(p.tokens_used) || 0);
    const remaining = Math.max(0, totalLimit - used);
    const excess = Math.max(0, used - totalLimit);
    const diffPerMillion = Math.max(0, pricePerMillion.pro - pricePerMillion.flash);

    let upgradeCost = 0;
    if (remaining > 0) {
      upgradeCost = remaining <= MILLION ? diffPerMillion : Math.round((remaining / MILLION) * diffPerMillion);
    }
    const excessCost = excess > 0 ? Math.round((excess / MILLION) * pricePerMillion.flash) : 0;
    let total = upgradeCost + excessCost;
    if (total === 0 && remaining === 0) total = pricePerMillion.pro;
    return { totalLimit, used, remaining, excess, diffPerMillion, upgradeCost, excessCost, total };
  }, [profile, pricePerMillion]);

  if (!initialized) return <Screen edges={['left','right','bottom']}><Loading /></Screen>;
  if (!user) return <Redirect href="/(auth)/login" />;

  const pickReceipt = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.5,
      base64: true,
    });
    if (res.canceled || !res.assets?.[0]?.base64) return;
    const asset = res.assets[0];
    const dataUrl = `data:image/jpeg;base64,${asset.base64}`;
    if (dataUrl.length > MAX_RECEIPT_CHARS) {
      return Alert.alert('الصورة كبيرة جداً', 'اختر صورة أوضح وأصغر (لقطة شاشة للإيصال تكفي).');
    }
    setReceipt(dataUrl);
  };

  const submitRequest = async () => {
    if (!selected || !user?.uid) return;
    if (!receipt) return Alert.alert('صورة الإيصال مطلوبة', 'ارفع صورة إيصال الدفع ليتم مراجعة طلبك وتفعيل اشتراكك.');
    setSubmitting(true);
    try {
      const ref = doc(collection(db, 'subscription_requests'));
      const mNum = Number((selected.id.match(/(\d+)m/) || [])[1]) || 1;
      await setDoc(ref, {
        id: ref.id,
        user_id: user.uid,
        user_name: profile?.name || user.displayName || '',
        user_email: user.email || '',
        user_phone: profile?.phone || '',
        user_subject: profile?.subject || '',
        plan: selected.id,
        tokens_millions: mNum,
        custom_details: JSON.stringify({
          plan_name: selected.name,
          system: selected.group === 'pro_tokens' ? 'gemini_pro' : 'gemini_flash',
          amount: price(selected),
          currency: cur,
        }),
        billing_cycle: cycle,
        screenshot_data: receipt,
        status: 'pending',
        created_at: new Date().toISOString(),
      });
      await updateDoc(doc(db, 'users', user.uid), { hasPendingSubscription: true }).catch(() => {});
      setSelected(null);
      setReceipt(null);
      refreshProfile?.().catch(() => {});
      Alert.alert('تم إرسال الطلب ✅', 'وصلنا طلب اشتراكك وصورة الإيصال. سيتم مراجعة الدفع وتفعيل حسابك قريباً.');
    } catch (e: any) {
      Alert.alert('فشل إرسال الطلب', e?.message || 'تأكد من الاتصال وحاول مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitUpgrade = async () => {
    if (!user?.uid) return;
    if (!receipt) return Alert.alert('صورة الإيصال مطلوبة', 'ارفع صورة إيصال دفع فارق الترقية ليتم مراجعتها وتفعيل نظام برو.');
    setSubmitting(true);
    try {
      const ref = doc(collection(db, 'subscription_requests'));
      await setDoc(ref, {
        id: ref.id,
        user_id: user.uid,
        user_name: profile?.name || user.displayName || '',
        user_email: user.email || '',
        user_phone: profile?.phone || '',
        user_subject: profile?.subject || '',
        plan: 'upgrade_to_pro',
        billing_cycle: 'monthly',
        custom_details: JSON.stringify({
          type: 'upgrade_to_pro',
          plan_name: 'ترقية إلى نظام جيميناي برو (Gemini Pro)',
          target_model: 'gemini_pro',
          amount_egp: upgradeCalc.total,
          upgrade_difference_cost: upgradeCalc.total,
          remaining_tokens_at_upgrade: upgradeCalc.remaining,
          excess_tokens_at_upgrade: upgradeCalc.excess,
        }),
        screenshot_data: receipt,
        status: 'pending',
        created_at: new Date().toISOString(),
      });
      await updateDoc(doc(db, 'users', user.uid), { hasPendingSubscription: true }).catch(() => {});
      setUpgradeOpen(false);
      setReceipt(null);
      refreshProfile?.().catch(() => {});
      Alert.alert('تم إرسال طلب الترقية ✅', `وصلنا طلب الترقية إلى برو وإيصال فارق السعر بمبلغ ${upgradeCalc.total} ${cur}. سيتم تفعيل نظام برو لحسابك فور مراجعة الدفع.`);
    } catch (e: any) {
      Alert.alert('فشل إرسال الطلب', e?.message || 'تأكد من الاتصال وحاول مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  const askWhatsApp = () => {
    const msg = `مرحباً، أريد الاشتراك/التجديد في مصحح الواجبات الذكي.\nالاسم: ${profile?.name || ''}\nالبريد: ${user?.email || ''}`;
    Linking.openURL(`https://wa.me/${SUPPORT_PHONE}?text=${encodeURIComponent(msg)}`).catch(() => {});
  };

  return (
    <Screen edges={['left','right','bottom']}>
      {IAP_AVAILABLE ? (
        <PlayBillingBridge onApi={setIapApi} onPurchaseSuccess={handlePurchaseSuccess} onPurchaseError={handlePurchaseError} />
      ) : null}
      {/* Billing cycle toggle */}
      <View style={styles.cycleRow}>
        {(['monthly', 'yearly'] as const).map((c) => (
          <Pressable key={c} onPress={() => setCycle(c)} style={[styles.cycleChip, cycle === c && styles.cycleChipOn]}>
            <Text style={[styles.cycleText, cycle === c && styles.cycleTextOn]}>
              {c === 'monthly' ? 'شهري' : 'سنوي (شهرين مجاناً)'}
            </Text>
          </Pressable>
        ))}
      </View>

      {!IAP_AVAILABLE && !isPro && profile?.hasAccess !== false ? (
        <Card style={styles.upgradeCard}>
          <Text style={styles.upgradeTitle}>👑 ترقية إلى نظام برو (Gemini Pro)</Text>
          <Text style={styles.upgradeLine}>
            النموذج الحالي: فلاش ⚡ • التوكنز المتبقية: {upgradeCalc.remaining.toLocaleString('en')}
          </Text>
          <Text style={styles.upgradeLine}>
            {upgradeCalc.remaining > 0
              ? `ادفع فارق السعر فقط على رصيدك المتبقي (${upgradeCalc.diffPerMillion} ${cur} لكل مليون توكن): ${upgradeCalc.upgradeCost} ${cur}`
              : `رصيدك منتهٍ — فعّل باقة برو جديدة (1 مليون توكن): ${upgradeCalc.total} ${cur}`}
            {upgradeCalc.excessCost > 0 ? ` + تسوية تجاوز ${upgradeCalc.excess.toLocaleString('en')} توكن: ${upgradeCalc.excessCost} ${cur}` : ''}
          </Text>
          {profile?.hasPendingSubscription ? (
            <Text style={styles.upgradePending}>⏳ لديك طلب اشتراك قيد المراجعة بالفعل</Text>
          ) : (
            <Pressable onPress={() => { setReceipt(null); setUpgradeOpen(true); }} style={styles.upgradeBtn}>
              <Text style={styles.upgradeBtnText}>🚀 ترقية الآن بفارق {upgradeCalc.total} {cur}</Text>
            </Pressable>
          )}
        </Card>
      ) : null}

      {SYSTEMS.map((s) => {
        const m = millions[s.group] || 1;
        const ppm = s.pro ? pricePerMillion.pro : pricePerMillion.flash;
        const plan = planFor(s.group);
        const total = cycle === 'monthly' ? plan.monthlyPrice : plan.yearlyPrice;
        const buyable = iapBuyable(plan);
        return (
          <Card key={s.group} style={s.pro ? styles.popularCard : undefined}>
            <View style={styles.planHead}>
              <View style={{ flex: 1 }}>
                <Text style={typography.h3}>{s.title}</Text>
                <Text style={[typography.caption, { textAlign: 'right' }]}>{s.desc}</Text>
              </View>
              <View style={styles.priceBox}>
                <Text style={styles.priceNum}>{ppm}</Text>
                <Text style={styles.priceUnit}>{cur} / مليون توكن</Text>
              </View>
            </View>

            {/* عداد الملايين */}
            <View style={styles.millionsRow}>
              <Text style={styles.millionsLabel}>عدد الملايين</Text>
              <View style={styles.stepper}>
                <Pressable onPress={() => stepM(s.group, 1)} style={styles.stepBtn} accessibilityLabel="زيادة">
                  <Text style={styles.stepText}>+</Text>
                </Pressable>
                <TextInput
                  style={styles.millionsInput}
                  keyboardType="number-pad"
                  value={String(m)}
                  onChangeText={(t) => {
                    const digits = t.replace(/[^0-9]/g, '');
                    if (digits === '') return;
                    setM(s.group, Number(digits));
                  }}
                />
                <Pressable onPress={() => stepM(s.group, -1)} style={styles.stepBtn} accessibilityLabel="نقصان">
                  <Text style={styles.stepText}>−</Text>
                </Pressable>
              </View>
            </View>

            {/* سعر الدفع المحسوب */}
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>سعر الدفع</Text>
              <Text style={styles.totalValue}>
                {IAP_AVAILABLE && buyable && playPrice(plan)
                  ? playPrice(plan)
                  : `${total.toLocaleString('en')} ${cur}`}
                {' / '}{cycle === 'monthly' ? 'شهر' : 'سنة'}
              </Text>
            </View>
            <Text style={styles.totalHint}>
              {cycle === 'monthly'
                ? `${m} مليون × ${ppm} ${cur} — تُخصم التوكنز من رصيدك حسب الاستخدام الفعلي`
                : `${m} مليون × ${ppm} ${cur} × 10 أشهر (شهرين مجاناً)`}
            </Text>
            {!buyable ? (
              <Text style={[styles.totalHint, { color: colors.warning }]}>
                الشراء عبر المتجر متاح بأحجام 1/2/3/5/10 مليون فقط — الأحجام الأخرى عبر التحويل اليدوي على واتساب.
              </Text>
            ) : null}

            <Pressable
              onPress={() => { setReceipt(null); setSelected(plan); }}
              disabled={!buyable}
              style={[styles.subscribeBtn, !buyable && { opacity: 0.45 }]}
            >
              <Text style={styles.subscribeText}>اشترك الآن — {total.toLocaleString('en')} {cur}</Text>
            </Pressable>
          </Card>
        );
      })}

      <Pressable onPress={askWhatsApp} style={styles.waRow}>
        <Text style={styles.waText}>💬 محتاج مساعدة في الاختيار؟ كلمنا واتساب</Text>
      </Pressable>

      {/* Subscribe / payment sheet */}
      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <ScrollView>
              <Text style={typography.h2}>{selected?.name}</Text>
              <Text style={styles.modalPrice}>
                {selected ? price(selected) : 0} {cur} / {cycle === 'monthly' ? 'شهر' : 'سنة'}
              </Text>
              {selected?.features.map((f, i) => (
                <Text key={i} style={styles.feature}>• {f}</Text>
              ))}
              {IAP_AVAILABLE ? (
                <>
                  <Text style={styles.payHint}>
                    الدفع يتم بأمان عبر Google Play بعملتك المحلية ووسيلة الدفع المسجلة لديك — يتجدد شهرياً ويمكن إلغاؤه من إعدادات متجر Play في أي وقت.
                  </Text>
                  <Button
                    title={verifying ? 'جاري تفعيل الاشتراك...' : `💳 اشترك عبر Google Play — ${selected ? (playPrice(selected) ?? `${price(selected)} ${cur}`) : ''}`}
                    onPress={() => selected && buyWithPlay(selected)}
                    loading={verifying}
                    disabled={!iapBuyable(selected)}
                  />
                </>
              ) : (
                <>
                  <Text style={styles.payHint}>
                    حوّل المبلغ على فودافون كاش / إنستاباي على الرقم المعتمد من الإدارة، ثم ارفع صورة الإيصال وسيتم تفعيل اشتراكك بعد المراجعة.
                  </Text>
                  {receipt ? (
                    <Image source={{ uri: receipt }} style={styles.receiptImg} resizeMode="cover" />
                  ) : null}
                  <Button title={receipt ? '📷 تغيير صورة الإيصال' : '📷 رفع صورة الإيصال'} variant="secondary" onPress={pickReceipt} />
                  <View style={{ height: 8 }} />
                  <Button title={submitting ? 'جاري الإرسال...' : '✅ إرسال طلب الاشتراك'} onPress={submitRequest} loading={submitting} />
                </>
              )}
              <View style={{ height: 8 }} />
              <Button title="إلغاء" variant="secondary" onPress={() => { setSelected(null); setReceipt(null); }} />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Pro upgrade payment sheet */}
      <Modal visible={upgradeOpen} transparent animationType="slide" onRequestClose={() => setUpgradeOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <ScrollView>
              <Text style={typography.h2}>👑 ترقية إلى نظام برو</Text>
              <Text style={styles.modalPrice}>{upgradeCalc.total} {cur} — دفعة واحدة</Text>
              <Text style={styles.feature}>• الرصيد المتبقي: {upgradeCalc.remaining.toLocaleString('en')} توكن</Text>
              <Text style={styles.feature}>• فارق الترقية: {upgradeCalc.upgradeCost} {cur} ({upgradeCalc.diffPerMillion} {cur}/مليون)</Text>
              {upgradeCalc.excessCost > 0 ? (
                <Text style={styles.feature}>• تسوية تجاوز: {upgradeCalc.excessCost} {cur}</Text>
              ) : null}
              <Text style={styles.feature}>• يتحول حسابك لنموذج برو فور تفعيل الإدارة للدفعة</Text>
              <Text style={styles.payHint}>
                حوّل فارق الترقية على فودافون كاش / إنستاباي على الرقم المعتمد من الإدارة، ثم ارفع صورة الإيصال وسيتم تحويل نظامك إلى برو بعد المراجعة.
              </Text>
              {receipt ? (
                <Image source={{ uri: receipt }} style={styles.receiptImg} resizeMode="cover" />
              ) : null}
              <Button title={receipt ? '📷 تغيير صورة الإيصال' : '📷 رفع صورة الإيصال'} variant="secondary" onPress={pickReceipt} />
              <View style={{ height: 8 }} />
              <Button title={submitting ? 'جاري الإرسال...' : '✅ إرسال طلب الترقية'} onPress={submitUpgrade} loading={submitting} />
              <View style={{ height: 8 }} />
              <Button title="إلغاء" variant="secondary" onPress={() => { setUpgradeOpen(false); setReceipt(null); }} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  cycleRow: { flexDirection: 'row-reverse', gap: 8, marginBottom: 14 },
  cycleChip: { flex: 1, paddingVertical: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center' },
  cycleChipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  cycleText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  cycleTextOn: { color: '#fff' },
  millionsRow: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  millionsLabel: { fontSize: 14, fontWeight: '800', color: colors.text },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    width: 40, height: 40, borderRadius: radius.md, borderWidth: 1, borderColor: colors.primary,
    backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center',
  },
  stepText: { fontSize: 20, fontWeight: '900', color: colors.primary, lineHeight: 24 },
  millionsInput: {
    minWidth: 64, height: 40, borderRadius: radius.md, borderWidth: 2, borderColor: colors.primary,
    backgroundColor: colors.surface, textAlign: 'center', fontSize: 15, fontWeight: '800', color: colors.text,
    paddingHorizontal: 8, paddingVertical: 0,
  },
  totalRow: {
    flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between',
    marginTop: 12, paddingVertical: 10, paddingHorizontal: 12,
    borderRadius: radius.md, backgroundColor: colors.successSoft, borderWidth: 1, borderColor: colors.success,
  },
  totalLabel: { fontSize: 14, fontWeight: '800', color: colors.text },
  totalValue: { fontSize: 19, fontWeight: '900', color: colors.successDark || colors.success },
  totalHint: { fontSize: 11, color: colors.textMuted, textAlign: 'right', marginTop: 6 },
  popularCard: { borderWidth: 2, borderColor: colors.primary },
  planHead: { flexDirection: 'row-reverse', alignItems: 'center', gap: 12 },
  priceBox: { alignItems: 'center', minWidth: 70 },
  priceNum: { fontSize: 22, fontWeight: '900', color: colors.primary },
  priceUnit: { fontSize: 10, color: colors.textMuted },
  subscribeBtn: { marginTop: 10, backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: 11, alignItems: 'center' },
  subscribeText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  upgradeCard: { borderWidth: 2, borderColor: colors.warning, marginBottom: 14, backgroundColor: colors.warningSoft },
  upgradeTitle: { fontSize: 16, fontWeight: '800', color: colors.text, textAlign: 'right', marginBottom: 6 },
  upgradeLine: { fontSize: 13, color: colors.textSecondary, textAlign: 'right', marginTop: 4, lineHeight: 19 },
  upgradePending: { marginTop: 10, fontSize: 13, fontWeight: '700', color: colors.warning, textAlign: 'right' },
  upgradeBtn: { marginTop: 10, backgroundColor: colors.warning, borderRadius: radius.md, paddingVertical: 11, alignItems: 'center' },
  upgradeBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  waRow: { marginTop: 16, marginBottom: 24, alignItems: 'center' },
  waText: { color: colors.success, fontWeight: '700', fontSize: 13 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: colors.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: 20, maxHeight: '88%' },
  modalPrice: { fontSize: 20, fontWeight: '900', color: colors.primary, textAlign: 'right', marginTop: 4 },
  feature: { fontSize: 13, color: colors.textSecondary, textAlign: 'right', marginTop: 6 },
  payHint: { fontSize: 12, color: colors.textMuted, textAlign: 'right', marginVertical: 12, lineHeight: 18 },
  receiptImg: { width: '100%', height: 180, borderRadius: radius.md, marginBottom: 12, backgroundColor: colors.border },
});
