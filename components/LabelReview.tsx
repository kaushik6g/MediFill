import React, { useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Check, RotateCcw, X } from 'lucide-react-native';
import { Colors } from '../constants/theme';
import { LabelFields, parseLabel, validDate } from '../utils/labelScan';

const fields: [keyof LabelFields, string, string][] = [
  ['name', 'Medicine name', 'Check the printed name'],
  ['strength', 'Printed strength', 'e.g. 500 mg'],
  ['quantity', 'Pack quantity', 'Count of individual units'],
  ['expiry', 'Expiry date', 'YYYY-MM or YYYY-MM-DD'],
  ['batch', 'Batch number · optional', 'Leave blank to omit'],
  ['manufacturer', 'Manufacturer · optional', 'Leave blank to omit'],
];

export default function LabelReview({ uri, text, retry }: { uri: string; text: string; retry: () => void }) {
  const [data, setData] = useState(() => parseLabel(text));
  const [expanded, setExpanded] = useState(false);
  const [year, month, day] = data.expiry.split('-').map(Number);
  const monthOnly = /^\d{4}-\d{2}$/.test(data.expiry);
  const expiry = monthOnly ? validDate(year, month, new Date(year, month, 0).getDate())
    : /^\d{4}-\d{2}-\d{2}$/.test(data.expiry) ? validDate(year, month, day) : '';
  const invalid = !!data.expiry && !expiry;

  function apply() {
    const extra = [data.batch.trim() && 'Batch: ' + data.batch.trim(),
      data.manufacturer.trim() && 'Manufacturer: ' + data.manufacturer.trim()].filter(Boolean).join('\n');
    router.navigate({ pathname: '/(tabs)/add', params: {
      ocrName: data.name.trim(), ocrDosage: data.strength.trim(), ocrQuantity: data.quantity,
      ocrExpiry: expiry, ocrNotes: extra, scanId: String(Date.now()),
    } });
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: Colors.background }}>
      <View style={styles.header}>
        <Text style={styles.title}>Review label</Text>
        <TouchableOpacity accessibilityLabel="Cancel scan" onPress={() => router.back()} hitSlop={12}>
          <X color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 18, gap: 16 }}>
        <Image source={{ uri }} resizeMode="contain" style={styles.image} />
        <Text style={styles.hint}>Read on this device. Check each field against the label. Strength is not a dosing instruction. You’ll choose your schedule separately.</Text>
        <TouchableOpacity onPress={() => setExpanded(!expanded)}>
          <Text style={styles.link}>{expanded ? 'Hide detected text' : 'View detected text'}</Text>
        </TouchableOpacity>
        {expanded && <Text selectable style={styles.raw}>{text}</Text>}
        {fields.map(([key, label, placeholder]) => (
          <View key={key}>
            <Text style={styles.label}>{label}</Text>
            <TextInput accessibilityLabel={label} placeholder={placeholder} placeholderTextColor={Colors.textMuted}
              style={styles.input} value={data[key]} autoCorrect={false}
              keyboardType={key === 'quantity' ? 'number-pad' : 'default'}
              onChangeText={value => setData(prev => ({ ...prev, [key]: key === 'quantity' ? value.replace(/\D/g, '') : value }))} />
            {key === 'expiry' && invalid && <Text style={{ color: Colors.danger }}>Check the date format or clear this field.</Text>}
            {key === 'expiry' && monthOnly && expiry !== '' &&
              <Text style={styles.hint}>Only the month is shown. The form will use {expiry}, the last day of that month. Edit or clear it if needed.</Text>}
          </View>
        ))}
        <Text style={styles.hint}>Batch and manufacturer go into Notes. Applying these fields replaces the current medicine details. Nothing is saved until you confirm on the Add screen.</Text>
        <TouchableOpacity disabled={invalid} style={[styles.apply, invalid && { opacity: 0.4 }]} onPress={apply}>
          <Check color="white" size={20} /><Text style={{ color: 'white', fontWeight: '700', fontSize: 16 }}>Use reviewed details</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.retry} onPress={retry}>
          <RotateCcw color={Colors.primaryDark} size={16} /><Text style={styles.link}>Scan again</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 18, backgroundColor: Colors.white },
  title: { color: Colors.textPrimary, fontWeight: '700', fontSize: 22 },
  image: { width: '100%', height: 210, borderRadius: 16, backgroundColor: Colors.textPrimary },
  label: { color: Colors.textPrimary, fontWeight: '600', fontSize: 15, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: Colors.border, padding: 13, borderRadius: 12, backgroundColor: Colors.white, color: Colors.textPrimary, fontSize: 16 },
  hint: { color: Colors.textSecondary, fontSize: 14, lineHeight: 21 },
  link: { color: Colors.primaryDark, fontWeight: '700', fontSize: 15 },
  raw: { backgroundColor: Colors.surfaceSecondary, borderRadius: 12, padding: 14, color: Colors.textSecondary },
  apply: { backgroundColor: Colors.primaryDark, borderRadius: 14, padding: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  retry: { alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, padding: 12 },
});
