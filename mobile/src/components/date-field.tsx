import React, { useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../lib/theme';
import { s } from './ui';
import { t } from '../lib/i18n';
import { lagosDateStr, addDaysToDateStr } from '../lib/rules';

// Native date/time picker (Batch 6). Values stay the app's Africa/Lagos
// strings (YYYY-MM-DD / HH:MM); the picker instant is converted to Lagos
// wall time. Web keeps the chip + typed fallback in the screens, so this
// renders nothing there.
function lagosTimeStr(instant: Date): string {
  const d = new Date(instant.getTime() + 60 * 60 * 1000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export function NativeDateButton({ value, onChange, maxDays = 90 }: {
  value: string; onChange: (dateStr: string) => void; maxDays?: number;
}) {
  const [open, setOpen] = useState(false);
  if (Platform.OS === 'web') return null;
  const today = lagosDateStr(new Date());
  const initial = /^\d{4}-\d{2}-\d{2}$/.test(value || '')
    ? new Date(`${value}T12:00:00Z`) : new Date();
  return (
    <View>
      <Pressable accessibilityLabel={t('Pick a date')} onPress={() => setOpen(true)}
        style={[s.ghost, s.row, { justifyContent: 'center', gap: 8 }]}>
        <Ionicons name="calendar-outline" size={19} color={C.tealDark} />
        <Text style={s.ghostT}>{t('Pick a date')}</Text>
      </Pressable>
      {open ? (
        <DateTimePicker
          value={initial}
          mode="date"
          display="default"
          minimumDate={new Date(`${today}T00:00:00Z`)}
          maximumDate={new Date(`${addDaysToDateStr(today, maxDays)}T23:59:59Z`)}
          onChange={(event: any, date?: Date) => {
            setOpen(false);
            if (event?.type === 'set' && date) onChange(lagosDateStr(date));
          }}
        />
      ) : null}
    </View>
  );
}

export function NativeTimeButton({ value, onChange }: {
  value: string; onChange: (timeStr: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (Platform.OS === 'web') return null;
  const m = /^(\d{2}):(\d{2})$/.exec(value || '');
  const initial = new Date();
  if (m) initial.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return (
    <View>
      <Pressable accessibilityLabel={t('Pick a time')} onPress={() => setOpen(true)}
        style={[s.ghost, s.row, { justifyContent: 'center', gap: 8 }]}>
        <Ionicons name="time-outline" size={19} color={C.tealDark} />
        <Text style={s.ghostT}>{t('Pick a time')}</Text>
      </Pressable>
      {open ? (
        <DateTimePicker
          value={initial}
          mode="time"
          display="default"
          is24Hour
          onChange={(event: any, date?: Date) => {
            setOpen(false);
            if (event?.type === 'set' && date) onChange(lagosTimeStr(date));
          }}
        />
      ) : null}
    </View>
  );
}
