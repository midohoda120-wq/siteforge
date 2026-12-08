export const SUPPORTED_LOCALES = Object.freeze(["ar", "en"]);

export function normalizeLocale(value, fallback = "en") {
  const candidate = String(value ?? "").trim().toLowerCase().split(/[-_]/)[0];
  if (SUPPORTED_LOCALES.includes(candidate)) return candidate;
  return SUPPORTED_LOCALES.includes(fallback) ? fallback : "en";
}

export function getDirection(locale) {
  return normalizeLocale(locale) === "ar" ? "rtl" : "ltr";
}

export function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

export function localizedValue(record, field, locale, fallbackField = field) {
  if (!record || typeof record !== "object") return "";
  const localizedKey = field + "_" + normalizeLocale(locale);
  const localized = record[localizedKey];
  if (typeof localized === "string" && localized.trim()) return localized;
  const fallback = record[fallbackField];
  return typeof fallback === "string" ? fallback : "";
}

export function validateRegistration(input = {}) {
  const displayName = String(input.displayName ?? "").replace(/\s+/g, " ").trim();
  const email = String(input.email ?? "").trim().toLowerCase();
  const password = String(input.password ?? "");
  const errors = {};

  if (displayName.length < 2 || displayName.length > 80) errors.displayName = "displayName";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(email)) errors.email = "email";
  if (password.length < 12 || password.length > 128) errors.password = "password";
  if (input.termsAccepted !== true) errors.termsAccepted = "termsAccepted";

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    values: { displayName, email, password }
  };
}

export function validateStorySubmission(input = {}) {
  const story = String(input.story ?? "").trim();
  const displayName = String(input.displayName ?? "").trim();
  const anonymous = input.anonymous === true;
  const errors = {};

  if (story.length < 30 || story.length > 3000) errors.story = "story";
  if (!anonymous && (displayName.length < 2 || displayName.length > 80)) errors.displayName = "displayName";
  if (input.consent !== true) errors.consent = "consent";

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    values: { story, displayName, anonymous }
  };
}

export function safeExternalUrl(value) {
  try {
    const parsed = new URL(String(value ?? ""));
    return parsed.protocol === "https:" ? parsed.href : "";
  } catch {
    return "";
  }
}
