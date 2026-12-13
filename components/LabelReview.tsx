import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Camera, ImageIcon, Check, RotateCcw, X } from 'lucide-react-native';
import { Colors } from '../constants/theme';
import * as ImagePicker from 'expo-image-picker';
import { mergeAngles } from '../utils/scanAngles';
import type { Angle, Field } from '../utils/scanAngles';
import { readAngle } from '../services/angleScan';
import { LabelFields, validDate, expiryChoices } from '../utils/labelScan';

const fields: [keyof LabelFields, string, string][] = [
  ['name', 'Medicine name', 'Check the printed name'],
  ['strength', 'Printed strength', 'e.g. 500 mg'],
  ['quantity', 'Pack quantity', 'Count of individual units'],
  ['expiry', 'Expiry date', 'e.g. Dec 2028, 31/12/28 or 2028-12-31'],
  ['manufacturer', 'Manufacturer · optional', 'Leave blank to omit'],
];

export default function LabelReview({ first, retry }: { first: Angle; retry: () => void }) {
  const [angles, setAngles] = useState([first]);
  const [selected, setSelected] = useState(0);
  const [edits, setEdits] = useState<Partial<LabelFields>>({});
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { fields: detected, options, reviewExpiry } = useMemo(() => mergeAngles(angles), [angles]);
  const data = { ...detected, expiry: reviewExpiry, ...edits };
  const combination = data.strength.includes('+');
  const angle = angles[selected];
  const edit = (key: Field, value: string) => {
    if (key === 'strength' || key === 'name') setChecked(false);
    setEdits(prev => ({ ...prev, [key]: key === 'quantity' ? value.replace(/\D/g, '') : value }));
  };

  async function addAngle(camera: boolean) {
    if (busy || angles.length >= 4) return;
    setBusy(true);
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        Alert.alert('Camera unavailable', 'Choose a photo from your gallery or allow camera access in Settings.');
        return;
      }
      const pick = camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
      const result = await pick({ mediaTypes: ['images'], quality: 0.95 });
      if (result.canceled || !result.assets[0]) return;
      const next = await readAngle(result.assets[0].uri);
      setAngles([...angles, next]);
      setSelected(angles.length);
      setChecked(false);
      setExpanded(false);
    } catch {
      Alert.alert('Could not read this angle', 'Try moving closer or changing the light. Your earlier scans are still here.');
    } finally { setBusy(false); }
  }

  function removeAngle() {
    setAngles(angles.filter((_, index) => index !== selected));
    setSelected(0);
    setChecked(false);
    setExpanded(false);
    // Manual edits belong to the review, while OCR suggestions are recomputed.
  }

  const choices = data.expiry.trim() ? expiryChoices(data.expiry) : [];
  const selectedDate = data.expiry.trim() && choices.length === 1 ? choices[0] : '';
  const [year, month] = selectedDate.split('-').map(Number);
  const monthOnly = selectedDate.length === 7;
  const expiry = monthOnly ? validDate(year, month, new Date(year, month, 0).getDate()) : selectedDate;
  const verifyDate = edits.expiry === undefined && options.expiry.length === 1 && !options.expiry[0].reliable;
  const invalid = (!!data.expiry.trim() && !expiry) || verifyDate;
  const readable = (iso: string) => {
    const [y, m, d] = iso.split('-');
    return [d, ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(m)-1], y].filter(Boolean).join(' ');
  };
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const expired = choices.length > 0 && choices.every(iso => {
    const [y, m, d] = iso.split('-').map(Number);
    return (d ? new Date(y, m - 1, d) : new Date(y, m, 0)) < today;
  });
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
        <View style={{ gap: 10 }}>
          <View style={styles.row}>
            <Text style={styles.label}>Angle {selected + 1} of {angles.length}</Text>
            {angles.length > 1 && <TouchableOpacity disabled={busy} onPress={removeAngle} hitSlop={8}>
              <Text style={{ color: Colors.danger, fontWeight: '600' }}>Remove photo</Text>
            </TouchableOpacity>}
          </View>
          <Image source={{ uri: angle.uri }} resizeMode="contain" style={styles.image} />
          {angles.length > 1 && <View style={{ flexDirection: 'row', gap: 8 }}>
            {angles.map((entry, index) => (
              <TouchableOpacity key={index} accessibilityRole="button" accessibilityLabel={'View angle ' + (index + 1)}
                accessibilityState={{ selected: index === selected }} onPress={() => { setSelected(index); setExpanded(false); }}
                style={[styles.thumb, index === selected && { borderColor: Colors.primary }]}>
                <Image source={{ uri: entry.uri }} style={{ flex: 1 }} />
              </TouchableOpacity>
            ))}
          </View>}
          {busy ? <View style={styles.retry}><ActivityIndicator color={Colors.primary} />
            <Text style={styles.link}>Reading label on device…</Text></View> : angles.length < 4 && (
            <>
              <Text style={styles.hint}>Rotate the same pack to show the expiry or side label. Keep the text facing you and avoid glare.</Text>
              <View style={styles.row}>
                <TouchableOpacity style={styles.angleButton} onPress={() => addAngle(true)}>
                  <Camera size={18} color={Colors.primaryDark} /><Text style={styles.link}>Add angle</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.angleButton} onPress={() => addAngle(false)}>
                  <ImageIcon size={18} color={Colors.primaryDark} /><Text style={styles.link}>Gallery</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>

        <Text style={styles.hint}>Read on this device. Check each field against the label. Strength is not a dosing instruction. You’ll choose your schedule separately.</Text>
        <TouchableOpacity onPress={() => setExpanded(!expanded)}>
          <Text style={styles.link}>{expanded ? 'Hide detected text' : 'View detected text'}</Text>
        </TouchableOpacity>
        {expanded && angle.passes.map(pass => (
          <View key={pass.mode}>
            <Text style={styles.label}>{pass.mode}</Text>
            <Text selectable style={styles.raw}>{pass.lines.map(line => line.text).join('\n')}</Text>
          </View>
        ))}
        {fields.map(([key, label, placeholder]) => (
          <View key={key}>
            <Text style={styles.label}>{label}</Text>
            <TextInput accessibilityLabel={label} placeholder={placeholder} placeholderTextColor={Colors.textMuted}
              style={styles.input} value={data[key]} autoCorrect={false}
              keyboardType={key === 'quantity' ? 'number-pad' : 'default'}
              onChangeText={value => edit(key, value)} />
            {(key !== 'expiry' || (!data.expiry && options.expiry.length > 1)) && options[key].length > 0 && (options[key].length > 1 || !options[key][0].reliable) && (
              <View style={{ gap: 6, marginTop: 8 }}>
                <Text style={styles.hint}>{options[key].length > 1
                  ? 'Readings differ. Check the pack and choose or type a value.'
                  : 'Uncertain reading. Check the photo before selecting.'}</Text>
                {options[key].map(option => (
                  <TouchableOpacity key={option.value} style={styles.option} onPress={() => edit(key, option.value)}>
                    <Text style={[styles.link, { flex: 1 }]}>{option.value}</Text>
                    <Text style={{ color: Colors.textSecondary, fontSize: 12 }}>Photo {option.sources.map(i => i + 1).join(', ')}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {key === 'strength' && combination && !!data.strength.trim() && (
              <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked }}
                onPress={() => setChecked(value => !value)}
                style={{ marginTop: 10, padding: 12, borderRadius: 12, backgroundColor: checked ? Colors.primaryLight : Colors.warningLight }}>
                <Text style={styles.hint}>The scanner grouped multiple strengths. Compare each number, unit and separator with the photo. Clear this field if unsure.</Text>
                <Text style={[styles.link, { marginTop: 8 }]}>{checked ? '☑' : '☐'} I checked the name and strengths</Text>
              </TouchableOpacity>
            )}
            {key === 'expiry' && expired && (
              <Text style={{ color: Colors.danger, marginTop: 6 }}>This date has passed. Check the expiry on the package.</Text>
            )}
            {key === 'expiry' && verifyDate && (
              <TouchableOpacity onPress={() => edit('expiry', data.expiry)} style={styles.option}>
                <Text style={styles.link}>Check the label and confirm {readable(data.expiry)}</Text>
              </TouchableOpacity>
            )}
            {key === 'expiry' && choices.length > 1 && (
              <View style={{ marginTop: 8 }}>
                <Text style={styles.hint}>Confirm the date order on the package.</Text>
                {choices.map(date => (
                  <TouchableOpacity key={date} onPress={() => edit('expiry', date)}>
                    <Text style={[styles.link, { paddingVertical: 10 }]}>{readable(date)} ({date})</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {key === 'expiry' && expiry && !monthOnly ? <Text style={styles.hint}>Date to use: {readable(expiry)}</Text> : null}
            {key === 'expiry' && choices.length === 0 && invalid && <Text style={{ color: Colors.danger }}>Check the date format or clear this field.</Text>}
            {key === 'expiry' && monthOnly && expiry !== '' &&
              <Text style={styles.hint}>Only the month is shown. The form will use {expiry}, the last day of that month. Edit or clear it if needed.</Text>}
          </View>
        ))}
        <Text style={styles.hint}>Manual edits stay in the form when photos change. The manufacturer goes into Notes. Applying these fields replaces the current medicine details. Nothing is saved until you confirm on the Add screen.</Text>
        <TouchableOpacity disabled={busy || invalid || needsCheck} style={[styles.apply, (busy || invalid || needsCheck) && { opacity: 0.4 }]} onPress={apply}>
          <Check color="white" size={20} /><Text style={{ color: 'white', fontWeight: '700', fontSize: 16 }}>Use reviewed details</Text>
        </TouchableOpacity>
        <TouchableOpacity disabled={busy} style={styles.retry} onPress={retry}>
          <RotateCcw color={Colors.primaryDark} size={16} /><Text style={styles.link}>Start over</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  thumb: { width: 62, height: 66, borderRadius: 10, overflow: 'hidden', borderWidth: 3, borderColor: Colors.border },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.primaryLight, padding: 12, borderRadius: 10 },
  angleButton: { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, borderColor: Colors.primary, borderWidth: 1, paddingVertical: 13, borderRadius: 12 },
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
