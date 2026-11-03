import { createInstance, type BackendModule } from "i18next";
import { initReactI18next } from "react-i18next";
import { observeI18nInit } from "./init";
import type { SupportedLocale } from "./locales";
import { en } from "./resources/en";

// English is the bundled fallback. Every other locale sits behind a literal dynamic
// import so web downloads only the selected locale chunk, while native keeps all of them
// inside the single offline bundle and evaluates a locale only when it is selected.
const localeLoaders: Record<Exclude<SupportedLocale, "en">, () => Promise<object>> = {
  ar: async () => (await import("./resources/ar")).ar,
  es: async () => (await import("./resources/es")).es,
  fr: async () => (await import("./resources/fr")).fr,
  ja: async () => (await import("./resources/ja")).ja,
  ko: async () => (await import("./resources/ko")).ko,
  "pt-BR": async () => (await import("./resources/pt-BR")).ptBR,
  ru: async () => (await import("./resources/ru")).ru,
  "zh-CN": async () => (await import("./resources/zh-CN")).zhCN,
};

const bundledTranslations: BackendModule = {
  type: "backend",
  init() {},
<<<<<<< HEAD
  // Two parameters make i18next treat the returned promise as the resource result.
  async read(language, _namespace) {
    if (language === "en") {
      return en;
=======
  read(language, _namespace, callback) {
    switch (language) {
      case "en":
        callback(null, en);
        return;
      case "ar":
        callback(null, require("./resources/ar").ar);
        return;
      case "es":
        callback(null, require("./resources/es").es);
        return;
      case "fr":
        callback(null, require("./resources/fr").fr);
        return;
      case "ja":
        callback(null, require("./resources/ja").ja);
        return;
      case "ko":
        callback(null, require("./resources/ko").ko);
        return;
      case "pt-BR":
        callback(null, require("./resources/pt-BR").ptBR);
        return;
      case "ru":
        callback(null, require("./resources/ru").ru);
        return;
      case "uk":
        callback(null, require("./resources/uk").uk);
        return;
      case "zh-CN":
        callback(null, require("./resources/zh-CN").zhCN);
        return;
      default:
        callback(null, undefined);
>>>>>>> 2e796c046 (feat(i18n): add Ukrainian UI localization matching v0.15.0)
    }
    const load = localeLoaders[language as keyof typeof localeLoaders];
    return load ? load() : undefined;
  },
};

const i18n = createInstance();

observeI18nInit(
  i18n
    .use(bundledTranslations)
    .use(initReactI18next)
    .init({
      compatibilityJSON: "v4",
      fallbackLng: "en",
      lng: "en",
      partialBundledLanguages: true,
      resources: {
        en: { translation: en },
      },
      interpolation: {
        escapeValue: false,
      },
      react: {
        useSuspense: false,
      },
    }),
);

// The app loads a locale itself before selecting it. i18next remembers a failed backend read for
// the life of the page, so going through it would make one dropped download permanent. A bundle
// already in the store is never read through the backend. The backend still serves callers that
// select a language directly, such as tests.
export async function loadLocale(locale: SupportedLocale): Promise<void> {
  if (locale === "en" || i18n.hasResourceBundle(locale, "translation")) {
    return;
  }
  const resources = await localeLoaders[locale]();
  i18n.addResourceBundle(locale, "translation", resources, true, true);
}

export { i18n };
