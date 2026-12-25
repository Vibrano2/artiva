import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import en from '../locales/en';
import ha from '../locales/ha';
import yo from '../locales/yo';
import ig from '../locales/ig';
import pcm from '../locales/pcm';

export type Lang = 'en' | 'ha' | 'yo' | 'ig' | 'pcm';
export const LANGS: [Lang, string][] = [
  ['en', 'English'], ['ha', 'Hausa'], ['yo', 'Yoruba'], ['ig', 'Igbo'], ['pcm', 'Pidgin'],
];
const DICTS: Record<string, Record<string, string>> = { en, ha, yo, ig, pcm };
const KEY = 'artiva_language_v1';

// Module-level current language so plain t() works in shared components and
// screen option objects; I18nProvider remounts the tree on change.
let current: Lang = 'en';
export function t(s: string): string {
  if (current === 'en' || typeof s !== 'string') return s;
  return DICTS[current]?.[s] || s;
}
export function currentLang(): Lang { return current; }

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'en', setLang: () => {} });
export const useI18n = () => useContext(Ctx);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en');
  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => {
      if (v && LANGS.some(([c]) => c === v)) { current = v as Lang; setLangState(v as Lang); }
    }).catch(() => {});
  }, []);
  const setLang = (l: Lang) => {
    current = l; setLangState(l);
    AsyncStorage.setItem(KEY, l).catch(() => {});
  };
  return <Ctx.Provider value={{ lang, setLang }}><React.Fragment key={lang}>{children}</React.Fragment></Ctx.Provider>;
}
