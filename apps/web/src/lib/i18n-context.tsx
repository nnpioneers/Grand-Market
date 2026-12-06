'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import type { AppLocale } from '@grand-market/shared';
import enMessages from '../../messages/en.json';
import taMessages from '../../messages/ta.json';

type Messages = typeof enMessages;

const CATALOG: Record<AppLocale, Messages> = {
  en: enMessages,
  ta: taMessages,
};

interface LocaleContextValue {
  locale: AppLocale;
  t: Messages;
  toggleLocale: () => void;
  setLocale: (next: AppLocale) => void;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

const STORAGE_KEY = 'gm_locale';

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<AppLocale>('en');

  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'ta') {
      setLocaleState(saved);
      document.documentElement.lang = saved;
    }
  }, []);

  const setLocale = (next: AppLocale) => {
    setLocaleState(next);
    window.localStorage.setItem(STORAGE_KEY, next);
    document.documentElement.lang = next;
  };

  const toggleLocale = () => {
    setLocale(locale === 'en' ? 'ta' : 'en');
  };

  return (
    <LocaleContext.Provider
      value={{
        locale,
        t: CATALOG[locale],
        toggleLocale,
        setLocale,
      }}
    >
      {children}
    </LocaleContext.Provider>
  );
}

export function useLocale() {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    throw new Error('useLocale must be used inside LocaleProvider');
  }
  return ctx;
}
