import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeLocale,
  getDirection,
  escapeHTML,
  localizedValue,
  validateRegistration,
  validateStorySubmission,
  safeExternalUrl
} from "./domain.mjs";

test("normalizes Arabic and English locale tags", () => {
  assert.equal(normalizeLocale("ar-EG"), "ar");
  assert.equal(normalizeLocale("AR_eg"), "ar");
  assert.equal(normalizeLocale("en-US"), "en");
  assert.equal(normalizeLocale("fr-FR"), "en");
  assert.equal(normalizeLocale("fr-FR", "ar"), "ar");
});

test("maps locales to the correct writing direction", () => {
  assert.equal(getDirection("ar"), "rtl");
  assert.equal(getDirection("en"), "ltr");
  assert.equal(getDirection("ar-EG"), "rtl");
});

test("escapes all HTML-sensitive characters", () => {
  assert.equal(
    escapeHTML("<img src=x onerror=\"alert(1)\">&'"),
    "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&#39;"
  );
});

test("prefers translated content and falls back to the source field", () => {
  const row = { title: "Hello", title_ar: "أهلاً" };
  assert.equal(localizedValue(row, "title", "ar"), "أهلاً");
  assert.equal(localizedValue(row, "title", "en"), "Hello");
  assert.equal(localizedValue({}, "title", "ar"), "");
});

test("validates account registration and requires consent", () => {
  const good = validateRegistration({
    displayName: "  Salma   Ahmed ",
    email: "SALMA@example.com",
    password: "a-long-secure-password",
    termsAccepted: true
  });
  assert.equal(good.valid, true);
  assert.equal(good.values.displayName, "Salma Ahmed");
  assert.equal(good.values.email, "salma@example.com");

  const bad = validateRegistration({
    displayName: "A",
    email: "not-an-email",
    password: "short",
    termsAccepted: false
  });
  assert.equal(bad.valid, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), [
    "displayName", "email", "password", "termsAccepted"
  ]);
});

test("validates stories without requiring a public display name for anonymous posts", () => {
  const valid = validateStorySubmission({
    anonymous: true,
    displayName: "",
    story: "A detailed story that is at least thirty characters long.",
    consent: true
  });
  assert.equal(valid.valid, true);

  const invalid = validateStorySubmission({
    anonymous: false,
    displayName: "A",
    story: "Too short",
    consent: false
  });
  assert.equal(invalid.valid, false);
  assert.deepEqual(Object.keys(invalid.errors).sort(), [
    "consent", "displayName", "story"
  ]);
});

test("accepts HTTPS links and rejects unsafe schemes", () => {
  assert.equal(safeExternalUrl("https://example.com/path"), "https://example.com/path");
  assert.equal(safeExternalUrl("javascript:alert(1)"), "");
  assert.equal(safeExternalUrl("http://example.com"), "");
  assert.equal(safeExternalUrl("not a url"), "");
});
