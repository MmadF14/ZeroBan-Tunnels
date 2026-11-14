import React, { createContext, useContext, useState, useEffect } from 'react';
import { fa } from '../i18n/fa';
import { en } from '../i18n/en';

type Lang = 'fa' | 'en';
type Translations = typeof fa;

interface LanguageContextType {
  lang: Lang;
  dir: 'rtl' | 'ltr';
  t: Translations;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Lang>(() => {
    return (localStorage.getItem('zb_lang') as Lang) || 'fa';
  });

  const dir = lang === 'fa' ? 'rtl' : 'ltr';
  const t = lang === 'fa' ? fa : en;

  useEffect(() => {
    document.documentElement.setAttribute('dir', dir);
    document.documentElement.setAttribute('lang', lang);
    localStorage.setItem('zb_lang', lang);
  }, [lang, dir]);

  const setLang = (newLang: Lang) => {
    setLangState(newLang);
  };

  const toggleLang = () => {
    setLangState((prev) => (prev === 'fa' ? 'en' : 'fa'));
  };

  return (
    <LanguageContext.Provider value={{ lang, dir, t, setLang, toggleLang }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
