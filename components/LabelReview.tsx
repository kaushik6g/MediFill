import React, { useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Check, RotateCcw, X } from 'lucide-react-native';
import { Colors } from '../constants/theme';
import { LabelFields, parseLabel, validDate, expiryChoices, scannedExpiries } from '../utils/labelScan';

const fields: [keyof LabelFields, string, string][] = [
  ['name', 'Medicine name', 'Check the printed name'],
  ['strength', 'Printed strength', 'e.g. 500 mg'],
  ['quantity', 'Pack quantity', 'Count of individual units'],
  ['expiry', 'Expiry date', 'e.g. Dec 2028, 31/12/28 or 2028-12-31'],
  ['manufacturer', 'Manufacturer · optional', 'Leave blank to omit'],
];

export default function LabelReview({ uri, text, retry }: { uri: string; text: string; retry: () => void }) {
  const [scan] = useState(() => parseLabel(text));
  const [data, setData] = useState(scan);
  const [checked, setChecked] = useState(false);
  const combination = scan.strength.includes(' + ');
  // An isolated logo is only a suggestion. It can also identify a distributor.
  const logo = text.split(/\r?\n/).map(line => line.match(/^\s*&\s+([a-z][a-z .'-]{2,38})$/i)?.[1]).find(Boolean);
  const [expanded, setExpanded] = useState(false);
  const [detectedDates] = useState(() => scannedExpiries(text));
  const choices = data.expiry.trim() ? expiryChoices(data.expiry) : detectedDates;
  const selectedDate = data.expiry.trim() && choices.length === 1 ? choices[0] : '';
  const [year, month] = selectedDate.split('-').map(Number);
  const monthOnly = selectedDate.length === 7;
  const expiry = monthOnly ? validDate(year, month, new Date(year, month, 0).getDate()) : selectedDate;
  const invalid = !!data.expiry.trim() && !expiry;
  const needsCheck = combination && !checked && !!data.strength.trim();
  function apply() {
    if (needsCheck || invalid) return;
    const extra = data.manufacturer.trim() ? 'Manufacturer: ' + data.manufacturer.trim() : '';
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
              onChangeText={value => {
                if (key === 'strength' || key === 'name') setChecked(false);
                setData(prev => ({ ...prev, [key]: key === 'quantity' ? value.replace(/\D/g, '') : value }));
              }} />
            {key === 'strength' && combination && !!data.strength.trim() && (
              <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked }}
                onPress={() => setChecked(value => !value)}
                style={{ marginTop: 10, padding: 12, borderRadius: 12, backgroundColor: checked ? Colors.primaryLight : Colors.warningLight }}>
                <Text style={styles.hint}>The scanner grouped multiple strengths. Compare each number, unit and separator with the photo. Clear this field if unsure.</Text>
                <Text style={[styles.link, { marginTop: 8 }]}>{checked ? '☑' : '☐'} I checked the name and strengths</Text>
              </TouchableOpacity>
            )}
            {key === 'manufacturer' && !data.manufacturer && logo && (
              <TouchableOpacity onPress={() => setData(prev => ({ ...prev, manufacturer: logo.trim() }))}>
                <Text style={[styles.link, { paddingVertical: 10 }]}>Use “{logo.trim()}” if it’s the manufacturer</Text>
              </TouchableOpacity>
            )}
            {key === 'expiry' && choices.length > 1 && (
              <View style={{ marginTop: 8 }}>
                <Text style={styles.hint}>Which expiry is printed on the label?</Text>
                {choices.map(date => (
                  <TouchableOpacity key={date} onPress={() => setData(prev => ({ ...prev, expiry: date }))}>
                    <Text style={[styles.link, { paddingVertical: 10 }]}>{date}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {key === 'expiry' && expiry && !monthOnly ? <Text style={styles.hint}>Date to use: {expiry}</Text> : null}
            {key === 'expiry' && choices.length === 0 && invalid && <Text style={{ color: Colors.danger }}>Check the date format or clear this field.</Text>}
            {key === 'expiry' && monthOnly && expiry !== '' &&
              <Text style={styles.hint}>Only the month is shown. The form will use {expiry}, the last day of that month. Edit or clear it if needed.</Text>}
          </View>
        ))}
        <Text style={styles.hint}>The manufacturer goes into Notes. Applying these fields replaces the current medicine details. Nothing is saved until you confirm on the Add screen.</Text>
        <TouchableOpacity disabled={invalid || needsCheck} style={[styles.apply, (invalid || needsCheck) && { opacity: 0.4 }]} onPress={apply}>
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
