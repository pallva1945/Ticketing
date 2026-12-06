import { useMemo } from 'react';
import { useLanguage } from '../../contexts/LanguageContext';
import { monthLabel, translate, translateAutoSummary, vocab, type BkLang, type Vocabulary } from './i18n';

/** Bookkeeping translation helpers bound to the portal's EN/IT switch. */
export function useBk() {
  const { language } = useLanguage();
  const lang: BkLang = language === 'it' ? 'it' : 'en';
  return useMemo(() => ({
    lang,
    t: (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars),
    v: (kind: Vocabulary, value: string | null | undefined) => vocab(lang, kind, value),
    month: (m: string | null | undefined, long = false) => monthLabel(lang, m, long),
    summary: (text: string | null | undefined) => translateAutoSummary(lang, text),
    count: (n: number, one: string, many: string) => translate(lang, n === 1 ? one : many, { n: n.toLocaleString('it-IT') }),
  }), [lang]);
}
export type Bk = ReturnType<typeof useBk>;
