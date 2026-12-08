import { createClient } from "@supabase/supabase-js";
import {
  escapeHTML,
  localizedValue,
  normalizeLocale,
  getDirection,
  validateRegistration,
  validateStorySubmission,
  safeExternalUrl
} from "./domain.mjs";
import "./styles.css";

const SUPABASE_URL = "https://zdwawtqhmfbijgmacayq.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_cDcbGipla853RnSx5iZT5g_sx54bvqB";
const API_URL = SUPABASE_URL + "/functions/v1/back-to-x-api";
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true
  }
});

const copy = {
  en: {
    welcome:"A SPACE FOR STORIES THAT STAY WITH YOU",
    chooseLanguage:"Choose your language",
    languageNote:"You can change this any time from your account.",
    languagePrivacy:"Your language preference is saved on this device. When you create an account, it is saved to your profile too.",
    navExperience:"The experience",navEpisodes:"Episodes",navCast:"Cast",navPartners:"Partners",navStories:"Stories",navVote:"Your choice",navJoin:"Join the show",
    castEyebrow:"THE PEOPLE BEHIND THE STORY",castTitle:"Meet the people.",castIntro:"Meet the participants and people whose stories shape the experience.",
    partnersEyebrow:"WITH THE SUPPORT OF",partnersTitle:"Our partners.",partnersIntro:"The organisations supporting the experience.",visitPartner:"Visit partner",
    languageButton:"EN / AR",signIn:"Sign in",heroKicker:"A NEW KIND OF STORY PLATFORM",heroTitle:"Some stories deserve another ending.",
    heroDescription:"A place for honest stories, meaningful choices and the moments that change what comes next.",
    exploreExperience:"Explore the experience",joinBackToX:"Enter Back to X",heroNote:"Your story. Your choice. Your next chapter.",
    experienceEyebrow:"THE XORA EXPERIENCE",experienceTitle:"More than watching. Take part.",
    experienceIntro:"Follow the story, meet the people behind it and take part in the decisions that shape the journey.",
    featureBackToX:"Back to X",featureBackToXCopy:"The flagship experience. Unfinished relationships, new perspectives and the courage to choose what happens next.",
    discoverEpisodes:"Discover episodes",featureStories:"Real stories",featureStoriesCopy:"Share a story in your own words. You decide whether your name appears; every submission is reviewed first.",
    shareStory:"Share your story",featureChoices:"Audience choices",featureChoicesCopy:"Your perspective matters. Take part in active polls and see results only when the programme makes them public.",
    makeChoice:"Make your choice",episodesEyebrow:"BACK TO X / THE SERIES",episodesTitle:"The story unfolds.",
    episodesIntro:"Episodes and seasons appear here when they are approved for release.",loadingContent:"Loading the latest content…",
    voteEyebrow:"THE AUDIENCE HAS A VOICE",voteTitle:"What would you choose?",voteIntro:"When a poll is active, choose the answer that reflects your point of view. One vote per visitor session.",
    noActivePoll:"There is no active poll right now.",storiesEyebrow:"THE X WALL",storiesTitle:"Stories that stay.",
    storiesIntro:"Approved stories from the community. Your submission stays private until it has been reviewed.",
    noStories:"No stories have been published yet.",yourStoryEyebrow:"YOUR STORY MATTERS",shareYourStoryTitle:"There is room for your side.",
    shareYourStoryCopy:"Write what happened. You can share anonymously, and nothing is published before moderation.",
    displayName:"Display name",postAnonymously:"Post anonymously",yourStory:"Your story",
    storyConsent:"I agree that the team may review this story before any publication.",submitStory:"Submit story",
    joinEyebrow:"A PLACE IN THE STORY",joinTitle:"Could your next chapter begin here?",
    joinIntro:"Applications are reviewed by the production team. You must be at least 18 years old to apply.",
    joinAssurance:"Your application is private and is not shown publicly.",applicationsClosed:"Applications are currently closed.",
    fullName:"Full name",emailAddress:"Email address",age:"Age",city:"City",phone:"Phone number",
    instagram:"Instagram (optional)",tellYourStory:"Tell us about your story",
    dataConsent:"I consent to the use of my details to review this application.",
    contactConsent:"I agree that the production team may contact me about this application.",sendApplication:"Send application",
    footerLine:"Stories. Choices. The next chapter.",privacy:"Privacy",terms:"Terms",backToTop:"Back to top ↑",rights:"All rights reserved.",
    accountEyebrow:"YOUR XORA ACCOUNT",welcomeBack:"Welcome back.",createAccount:"Create account",password:"Password",
    forgotPassword:"Forgot password?",acceptTerms:"I agree to the terms and privacy notice.",
    passwordHint:"Use at least 12 characters. A verification email may be required before sign-in.",
    accountRecovery:"ACCOUNT RECOVERY",resetPassword:"Reset your password",sendRecoveryLink:"Send recovery link",
    newPassword:"New password",saveNewPassword:"Save new password",yourAccount:"Your account",
    preferredLanguage:"Preferred language",saveChanges:"Save changes",signOut:"Sign out",
    untitledEpisode:"Episode",watchEpisode:"Open episode",noEpisodes:"Episodes will appear here when the production team publishes them.",
    noCast:"Participants will be announced here.",noActivePollCopy:"The next audience choice will appear here when voting opens.",
    hiddenResults:"Results are not public for this poll.",voteRecorded:"Your choice has been recorded.",
    voteAlready:"A vote has already been recorded for this visitor session.",voteGenericError:"We could not record your choice. Please try again.",
    submissionReceived:"Submission received. Reference:",storyTooShort:"Please write at least 30 characters.",
    storyNameRequired:"Add a display name or choose anonymous posting.",storyConsentRequired:"Please confirm the review consent.",
    applicationSent:"Your application was received. Reference:",applicationFailed:"We could not submit your application.",
    accountCreated:"Your account was created. Check your email for the verification link before signing in.",
    accountReady:"Your account is ready.",recoverySent:"A password reset link has been sent if that address has an account.",
    passwordUpdated:"Your password has been updated.",profileSaved:"Your profile was updated.",signedOut:"You have signed out.",
    registrationError:"Check your name, email, password and consent.",signInError:"We could not sign you in with those details.",
    networkError:"A connection problem occurred. Please try again.",profileError:"Your account profile could not be loaded.",
    nameTooShort:"Please enter a name with at least 2 characters.",passwordTooShort:"Use a password with at least 12 characters.",
    termsRequired:"Please accept the terms and privacy notice.",emailInvalid:"Enter a valid email address.",
    voteLoading:"Recording your choice…",storyLoading:"Sending your story…",applicationLoading:"Sending your application…",
    profileLoading:"Loading account…",noContent:"Content is not available right now.",pollClosed:"Voting is not open at the moment.",
    ageRequired:"Applications are open to people aged 18 and over.",consentRequired:"Please accept both application consents.",
    privacyDraftNote:"The production privacy notice and terms must be reviewed before public account registration is enabled."
  },
  ar: {
    welcome:"مساحة للحكايات التي تترك أثرًا",
    chooseLanguage:"اختر لغتك",
    languageNote:"يمكنك تغيير اللغة في أي وقت من حسابك.",
    languagePrivacy:"سنحفظ اختيارك على هذا الجهاز، وعند إنشاء حساب سنحفظه في ملفك الشخصي أيضًا.",
    navExperience:"التجربة",navEpisodes:"الحلقات",navCast:"المشاركون",navPartners:"الشركاء",navStories:"الحكايات",navVote:"اختيارك",navJoin:"شارك في البرنامج",
    castEyebrow:"أصحاب الحكاية",castTitle:"تعرّف على المشاركين.",castIntro:"تعرّف على المشاركين والأشخاص الذين تشكّل حكاياتهم هذه التجربة.",
    partnersEyebrow:"بدعم من",partnersTitle:"شركاؤنا.",partnersIntro:"الجهات التي تدعم هذه التجربة.",visitPartner:"زيارة الشريك",
    languageButton:"ع / EN",signIn:"تسجيل الدخول",heroKicker:"منصة مختلفة للحكايات",heroTitle:"بعض الحكايات تستحق نهاية مختلفة.",
    heroDescription:"مساحة للحكايات الصادقة والاختيارات التي تعني شيئًا، واللحظات التي تغيّر ما يأتي بعدها.",
    exploreExperience:"اكتشف التجربة",joinBackToX:"ادخل إلى Back to X",heroNote:"حكايتك. اختيارك. فصلك القادم.",
    experienceEyebrow:"تجربة XORA",experienceTitle:"مشاهدة أكثر من مجرد. شارك في الحكاية.",
    experienceIntro:"تابع الحكاية، وتعرّف على أصحابها، وشارك في الاختيارات التي ترسم الطريق.",
    featureBackToX:"Back to X",featureBackToXCopy:"التجربة الرئيسية: علاقات لم تنتهِ، ووجهات نظر جديدة، وشجاعة اختيار ما سيحدث بعد ذلك.",
    discoverEpisodes:"اكتشف الحلقات",featureStories:"حكايات حقيقية",featureStoriesCopy:"احكِ قصتك بطريقتك. أنت تختار ظهور اسمك من عدمه، وكل مشاركة تخضع للمراجعة أولًا.",
    shareStory:"شارك حكايتك",featureChoices:"اختيارات الجمهور",featureChoicesCopy:"رأيك له قيمة. شارك في التصويتات المتاحة، وستظهر النتائج فقط عندما يقرر البرنامج إعلانها.",
    makeChoice:"اختر موقفك",episodesEyebrow:"BACK TO X / السلسلة",episodesTitle:"الحكاية تتكشف.",
    episodesIntro:"ستظهر المواسم والحلقات هنا بعد اعتمادها للنشر.",loadingContent:"يتم تحميل أحدث المحتوى…",
    voteEyebrow:"للجمهور صوت",voteTitle:"ماذا كنت ستختار؟",voteIntro:"عند فتح التصويت، اختر الإجابة التي تعبّر عن رأيك. صوت واحد لكل جلسة زائر.",
    noActivePoll:"لا يوجد تصويت متاح حاليًا.",storiesEyebrow:"حائط X",storiesTitle:"حكايات لا تُنسى.",
    storiesIntro:"حكايات المجتمع التي تمت الموافقة على نشرها. تظل مشاركتك خاصة حتى مراجعتها.",
    noStories:"لم يتم نشر حكايات حتى الآن.",yourStoryEyebrow:"حكايتك مهمة",shareYourStoryTitle:"هناك مساحة لسماع جانبك.",
    shareYourStoryCopy:"اكتب ما حدث. يمكنك المشاركة دون إظهار اسمك، ولن تُنشر أي حكاية قبل مراجعتها.",
    displayName:"الاسم الظاهر",postAnonymously:"النشر دون اسم",yourStory:"حكايتك",
    storyConsent:"أوافق على مراجعة فريق البرنامج للحكاية قبل نشرها.",submitStory:"إرسال الحكاية",
    joinEyebrow:"مكانك في الحكاية",joinTitle:"هل يمكن أن يبدأ فصلك القادم من هنا؟",
    joinIntro:"يراجع فريق الإنتاج طلبات المشاركة. التقديم متاح لمن يبلغ 18 عامًا فأكثر.",
    joinAssurance:"طلبك خاص ولا يظهر للعامة.",applicationsClosed:"التقديم مغلق حاليًا.",
    fullName:"الاسم بالكامل",emailAddress:"البريد الإلكتروني",age:"السن",city:"المدينة",phone:"رقم الهاتف",
    instagram:"إنستجرام (اختياري)",tellYourStory:"احكِ لنا قصتك",
    dataConsent:"أوافق على استخدام بياناتي لمراجعة طلب المشاركة.",
    contactConsent:"أوافق على تواصل فريق الإنتاج معي بخصوص الطلب.",sendApplication:"إرسال طلب المشاركة",
    footerLine:"حكايات. اختيارات. فصل جديد.",privacy:"الخصوصية",terms:"الشروط",backToTop:"العودة للأعلى ↑",rights:"جميع الحقوق محفوظة.",
    accountEyebrow:"حسابك على XORA",welcomeBack:"أهلًا بعودتك.",createAccount:"إنشاء حساب",password:"كلمة المرور",
    forgotPassword:"نسيت كلمة المرور؟",acceptTerms:"أوافق على الشروط وإشعار الخصوصية.",
    passwordHint:"استخدم 12 حرفًا على الأقل. قد تحتاج إلى تأكيد بريدك قبل تسجيل الدخول.",
    accountRecovery:"استرداد الحساب",resetPassword:"إعادة تعيين كلمة المرور",sendRecoveryLink:"إرسال رابط الاسترداد",
    newPassword:"كلمة المرور الجديدة",saveNewPassword:"حفظ كلمة المرور الجديدة",yourAccount:"حسابك",
    preferredLanguage:"اللغة المفضلة",saveChanges:"حفظ التغييرات",signOut:"تسجيل الخروج",
    untitledEpisode:"حلقة",watchEpisode:"فتح الحلقة",noEpisodes:"ستظهر الحلقات هنا بعد نشرها من فريق البرنامج.",
    noCast:"سيتم الإعلان عن المشاركين هنا.",noActivePollCopy:"سيظهر الاختيار القادم للجمهور عند فتح التصويت.",
    hiddenResults:"نتائج هذا التصويت غير معلنة.",voteRecorded:"تم تسجيل اختيارك.",
    voteAlready:"تم تسجيل صوت بالفعل من جلسة الزائر هذه.",voteGenericError:"تعذر تسجيل اختيارك. حاول مرة أخرى.",
    submissionReceived:"تم استلام المشاركة. الرقم المرجعي:",storyTooShort:"اكتب 30 حرفًا على الأقل.",
    storyNameRequired:"أضف اسمًا ظاهرًا أو اختر النشر دون اسم.",storyConsentRequired:"يرجى الموافقة على مراجعة الحكاية.",
    applicationSent:"تم استلام طلبك. الرقم المرجعي:",applicationFailed:"تعذر إرسال طلب المشاركة.",
    accountCreated:"تم إنشاء الحساب. راجع بريدك الإلكتروني لتأكيده قبل تسجيل الدخول.",
    accountReady:"حسابك جاهز.",recoverySent:"تم إرسال رابط الاسترداد إذا كان البريد مرتبطًا بحساب.",
    passwordUpdated:"تم تحديث كلمة المرور.",profileSaved:"تم تحديث ملفك الشخصي.",signedOut:"تم تسجيل خروجك.",
    registrationError:"راجع الاسم والبريد وكلمة المرور والموافقة.",signInError:"تعذر تسجيل الدخول بهذه البيانات.",
    networkError:"حدثت مشكلة في الاتصال. حاول مرة أخرى.",profileError:"تعذر تحميل ملف الحساب.",
    nameTooShort:"اكتب اسمًا لا يقل عن حرفين.",passwordTooShort:"استخدم كلمة مرور من 12 حرفًا على الأقل.",
    termsRequired:"يرجى الموافقة على الشروط وإشعار الخصوصية.",emailInvalid:"اكتب بريدًا إلكترونيًا صحيحًا.",
    voteLoading:"يتم تسجيل اختيارك…",storyLoading:"يتم إرسال حكايتك…",applicationLoading:"يتم إرسال طلبك…",
    profileLoading:"يتم تحميل الحساب…",noContent:"المحتوى غير متاح حاليًا.",pollClosed:"التصويت غير متاح حاليًا.",
    ageRequired:"التقديم متاح لمن يبلغ 18 عامًا فأكثر.",consentRequired:"يرجى الموافقة على بندَي طلب المشاركة.",
    privacyDraftNote:"يجب اعتماد إشعار الخصوصية والشروط قبل تفعيل التسجيل العام للحسابات."
  }
};

const $ = (id) => document.getElementById(id);
const state = {
  locale: null,
  user: null,
  profile: null,
  content: null,
  pollBusy: false,
  visitorId: getVisitorId()
};
let toastHandle = null;

function getVisitorId() {
  const key = "xora.visitor.v1";
  try {
    let value = localStorage.getItem(key);
    if (!value) {
      value = typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : "xora-" + Date.now() + "-" + Math.random().toString(36).slice(2);
      localStorage.setItem(key, value);
    }
    return value;
  } catch {
    return "xora-session-" + Date.now();
  }
}

function t(key) {
  return (copy[state.locale || "en"] || copy.en)[key] || copy.en[key] || key;
}

function applyTranslations() {
  document.documentElement.lang = state.locale || "en";
  document.documentElement.dir = getDirection(state.locale || "en");
  document.querySelectorAll("[data-i18n]").forEach((element) => {
    const value = t(element.dataset.i18n);
    if (value) element.textContent = value;
  });
  $("mobileMenuButton").setAttribute("aria-label", state.locale === "ar" ? "فتح القائمة" : "Open menu");
  $("accountButton").textContent = state.user ? (state.profile?.display_name || state.user.email || t("yourAccount")) : t("signIn");
  $("year").textContent = String(new Date().getFullYear());
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.remove("is-hidden");
  clearTimeout(toastHandle);
  toastHandle = setTimeout(() => toast.classList.add("is-hidden"), 4200);
}

function showSite() {
  $("languageGate").classList.add("is-hidden");
  $("site").classList.remove("is-hidden");
  applyTranslations();
  if (state.content) renderPublicContent();
}

function showLanguageGate() {
  $("site").classList.add("is-hidden");
  $("languageGate").classList.remove("is-hidden");
  document.documentElement.lang = "en";
  document.documentElement.dir = "ltr";
  document.querySelectorAll("#languageGate [data-i18n]").forEach((element) => {
    element.textContent = (copy.en[element.dataset.i18n] || element.textContent);
  });
}

function showModal(id) {
  $(id).classList.remove("is-hidden");
  document.body.classList.add("modal-open");
}

function closeModal(id) {
  $(id).classList.add("is-hidden");
  if (document.querySelectorAll(".modal:not(.is-hidden)").length === 0) {
    document.body.classList.remove("modal-open");
  }
}

function setAuthMode(mode) {
  const signup = mode === "signup";
  $("signUpForm").classList.toggle("is-hidden", !signup);
  $("signInForm").classList.toggle("is-hidden", signup);
  document.querySelectorAll("[data-auth-mode]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.authMode === mode);
  });
  $("authTitle").textContent = signup ? t("createAccount") : t("welcomeBack");
  $("authStatus").textContent = "";
}

function setLocale(locale, saveToProfile = false) {
  state.locale = normalizeLocale(locale);
  try { localStorage.setItem("xora.locale", state.locale); } catch {}
  showSite();
  if (saveToProfile && state.user) {
    saveProfile({ preferred_locale: state.locale }).catch(() => {
      showToast(t("networkError"));
    });
  }
  document.querySelectorAll("[data-profile-locale]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.profileLocale === state.locale);
  });
}

async function saveProfile(patch) {
  if (!state.user) return;
  const safePatch = { ...patch, updated_at: new Date().toISOString() };
  const { data, error } = await supabase
    .from("user_profiles")
    .upsert({ id: state.user.id, ...safePatch }, { onConflict: "id" })
    .select("id,display_name,preferred_locale,onboarding_completed")
    .single();
  if (error) throw error;
  state.profile = data;
  if (patch.preferred_locale) {
    await supabase.auth.updateUser({ data: { preferred_locale: patch.preferred_locale } });
    state.locale = normalizeLocale(data.preferred_locale);
    try { localStorage.setItem("xora.locale", state.locale); } catch {}
    applyTranslations();
  }
  return data;
}

async function loadProfile(user) {
  const { data, error } = await supabase
    .from("user_profiles")
    .select("id,display_name,preferred_locale,onboarding_completed")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw error;
  if (data) {
    state.profile = data;
  } else {
    const { data: created, error: createError } = await supabase
      .from("user_profiles")
      .insert({
        id: user.id,
        display_name: String(user.user_metadata?.display_name || "").slice(0, 80),
        preferred_locale: normalizeLocale(user.user_metadata?.preferred_locale || state.locale || "en")
      })
      .select("id,display_name,preferred_locale,onboarding_completed")
      .single();
    if (createError) throw createError;
    state.profile = created;
  }
  state.user = user;
  setLocale(state.profile.preferred_locale || user.user_metadata?.preferred_locale || state.locale || "en");
  applyTranslations();
}

function safeStatus(id, message, isError = false) {
  const element = $(id);
  if (!element) return;
  element.textContent = message || "";
  element.style.color = isError ? "var(--danger)" : "var(--success)";
}

async function publicApi(action, payload) {
  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": SUPABASE_PUBLISHABLE_KEY,
      "Authorization": "Bearer " + SUPABASE_PUBLISHABLE_KEY
    },
    body: JSON.stringify({ action, ...payload })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error || t("networkError"));
  return data;
}

async function loadPublicContent() {
  try {
    const response = await fetch(API_URL, {
      method: "GET",
      headers: {
        "apikey": SUPABASE_PUBLISHABLE_KEY,
        "Authorization": "Bearer " + SUPABASE_PUBLISHABLE_KEY
      },
      cache: "no-store"
    });
    if (!response.ok) throw new Error("Content request failed");
    state.content = await response.json();
    renderPublicContent();
  } catch (error) {
    state.content = null;
    $("episodesGrid").innerHTML = '<div class="empty-state">' + escapeHTML(t("noContent")) + "</div>";
    $("storiesGrid").innerHTML = '<div class="empty-state">' + escapeHTML(t("noContent")) + "</div>";
    $("pollPanel").innerHTML = '<div class="empty-state">' + escapeHTML(t("noContent")) + "</div>";
    console.error("Public content could not be loaded:", error);
  }
}

function contentValue(record, key, fallback) {
  return localizedValue(record, key, state.locale || "en", fallback || key);
}

function mediaUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const external = safeExternalUrl(raw);
  if (external) return external;
  const path = raw.replace(/^\/+/, "");
  const segments = path.split("/");
  if (!path || segments.some((segment) => !segment || segment === "." || segment === "..")) return "";
  return SUPABASE_URL + "/storage/v1/object/public/back-to-x-media/" + segments.map(encodeURIComponent).join("/");
}

function renderPublicContent() {
  if (!state.content) return;
  const settings = state.content.settings || {};
  const translatedHero = settings["hero_title_" + state.locale];
  if (translatedHero) {
    document.querySelector(".hero-section h1").textContent = translatedHero;
  } else if (state.locale === "en" && settings.hero_title) {
    document.querySelector(".hero-section h1").textContent = settings.hero_title.replace(/\n/g, " ");
  } else {
    document.querySelector(".hero-section h1").textContent = t("heroTitle");
  }

  const episodes = state.content.episodes || [];
  if (!episodes.length) {
    $("episodesGrid").innerHTML = '<div class="empty-state">' + escapeHTML(t("noEpisodes")) + "</div>";
  } else {
    $("episodesGrid").innerHTML = episodes.map((episode) => {
      const title = contentValue(episode, "title") || t("untitledEpisode");
      const description = contentValue(episode, "summary") || "";
      const link = safeExternalUrl(episode.video_url);
      const number = String(episode.episode_number || "").padStart(2, "0");
      return '<article class="content-card"><div class="content-art">X / ' + escapeHTML(number) + '</div>' +
        '<div class="content-card-body"><div class="content-meta">SEASON ' + escapeHTML(episode.season_number || 1) +
        ' · EPISODE ' + escapeHTML(number) + '</div><h3>' + escapeHTML(title) + '</h3><p>' +
        escapeHTML(description) + '</p>' +
        (link ? '<a href="' + escapeHTML(link) + '" target="_blank" rel="noopener noreferrer">' + escapeHTML(t("watchEpisode")) + ' ↗</a>' : "") +
        "</div></article>";
    }).join("");
  }

  const cast = state.content.cast || [];
  $("cast").classList.toggle("is-hidden", cast.length === 0);
  $("castNav").classList.toggle("is-hidden", cast.length === 0);
  if (cast.length) {
    $("castGrid").innerHTML = cast.map((person) => {
      const name = contentValue(person, "public_name") || person.public_name || person.full_name || t("noCast");
      const role = contentValue(person, "role") || person.role || "";
      const bio = contentValue(person, "bio") || person.bio || "";
      const image = mediaUrl(person.image_path);
      return '<article class="content-card cast-card">' +
        (image ? '<div class="cast-photo"><img src="' + escapeHTML(image) + '" alt="' + escapeHTML(name) + '" loading="lazy"></div>' : '<div class="cast-photo cast-photo-empty">X</div>') +
        '<div class="content-card-body"><div class="content-meta">' + escapeHTML(role) + '</div><h3>' + escapeHTML(name) + '</h3><p>' + escapeHTML(bio) + '</p></div></article>';
    }).join("");
  }

  const placements = state.content.sponsorPlacements || [];
  const sponsorCards = placements.map((placement) => {
    const related = Array.isArray(placement.sponsors) ? placement.sponsors : (placement.sponsors ? [placement.sponsors] : []);
    const sponsor = related[0] || {};
    const name = contentValue(sponsor, "display_name") || sponsor.display_name || t("partnersTitle");
    const title = contentValue(placement, "title") || placement.title || name;
    const description = contentValue(placement, "description") || placement.description || "";
    const logo = mediaUrl(sponsor.logo_path);
    const target = safeExternalUrl(placement.target_url || sponsor.website_url);
    const card = (logo ? '<img class="sponsor-logo" src="' + escapeHTML(logo) + '" alt="' + escapeHTML(name) + '" loading="lazy">' : '<span class="sponsor-mark">X</span>') +
      '<span class="sponsor-copy"><strong>' + escapeHTML(title) + '</strong><small>' + escapeHTML(name) + '</small>' +
      (description ? '<span>' + escapeHTML(description) + '</span>' : '') + '</span>';
    return { placement, target, card };
  });
  $("partners").classList.toggle("is-hidden", sponsorCards.length === 0);
  $("partnersNav").classList.toggle("is-hidden", sponsorCards.length === 0);
  $("sponsorsGrid").innerHTML = sponsorCards.map(({ placement, target, card }) => {
    if (!target) return '<article class="sponsor-card">' + card + '</article>';
    return '<a class="sponsor-card" href="' + escapeHTML(target) + '" target="_blank" rel="noopener noreferrer" data-sponsor-click="' + escapeHTML(placement.id) + '">' + card + '</a>';
  }).join("");
  $("sponsorsGrid").querySelectorAll("[data-sponsor-click]").forEach((link) => {
    link.addEventListener("click", () => {
      publicApi("public.trackEvent", {
        eventType: "sponsor_click",
        visitorId: state.visitorId,
        path: window.location.pathname,
        referrer: document.referrer,
        entityId: link.dataset.sponsorClick,
        metadata: { placement_key: String((placements.find((item) => item.id === link.dataset.sponsorClick) || {}).placement_key || "") }
      }).catch((error) => console.debug("Sponsor click tracking was not recorded:", error));
    });
  });

  const stories = state.content.stories || [];
  if (!stories.length) {
    $("storiesGrid").innerHTML = '<div class="empty-state">' + escapeHTML(t("noStories")) + "</div>";
  } else {
    $("storiesGrid").innerHTML = stories.map((story) => {
      const author = story.is_anonymous ? (state.locale === "ar" ? "مجهول" : "Anonymous") : (story.display_name || "");
      return '<article class="story-card"><blockquote>“' + escapeHTML(story.story || "") +
        '”</blockquote><small>' + escapeHTML(author) + "</small></article>";
    }).join("");
  }

  const poll = state.content.poll;
  if (!poll || !Array.isArray(poll.options) || poll.options.length < 2) {
    $("pollPanel").innerHTML = '<div class="empty-state">' + escapeHTML(t("noActivePoll")) + "<br>" +
      escapeHTML(t("noActivePollCopy")) + "</div>";
  } else {
    const question = contentValue(poll, "question") || poll.question || "";
    const description = contentValue(poll, "description") || "";
    $("pollPanel").innerHTML = '<h3>' + escapeHTML(question) + '</h3>' +
      (description ? '<p class="poll-description">' + escapeHTML(description) + "</p>" : "") +
      '<div class="poll-options">' + poll.options.map((option) => {
        const label = contentValue(option, "label") || option.label || "";
        return '<button class="poll-option" type="button" data-poll-option="' + escapeHTML(option.id) +
          '"><span>' + escapeHTML(label) + '</span><strong>→</strong></button>';
      }).join("") + '</div><p class="poll-note">' + escapeHTML(poll.results ? "" : t("hiddenResults")) + "</p>";
    $("pollPanel").querySelectorAll("[data-poll-option]").forEach((button) => {
      button.addEventListener("click", () => submitVote(poll.id, button.dataset.pollOption, button));
    });
  }

  const active = settings.application_open === true;
  $("applicationClosed").classList.toggle("is-hidden", active);
  $("applicationForm").querySelectorAll("input,textarea,button").forEach((element) => {
    element.disabled = !active;
  });
  $("applicationSubmit").disabled = !active;
  (state.content.messages || []).forEach((message) => {
    const content = contentValue(message, "body") || message.body || "";
    if (content) showToast(content);
  });
}

async function submitVote(pollId, optionId, button) {
  if (state.pollBusy) return;
  state.pollBusy = true;
  const buttons = $("pollPanel").querySelectorAll("[data-poll-option]");
  buttons.forEach((item) => { item.disabled = true; });
  safeStatus("voteStatus", t("voteLoading"));
  try {
    await publicApi("public.vote", {
      pollId,
      optionId,
      visitorId: state.visitorId
    });
    safeStatus("voteStatus", t("voteRecorded"));
    button.classList.add("is-selected");
    button.querySelector("strong").textContent = "✓";
  } catch (error) {
    const message = /already|بالفعل|مسجل/i.test(error.message) ? t("voteAlready") : t("voteGenericError");
    safeStatus("voteStatus", message, true);
    buttons.forEach((item) => { item.disabled = false; });
  } finally {
    state.pollBusy = false;
  }
}

async function submitStory(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form).entries());
  const anonymous = form.elements.anonymous.checked;
  const validation = validateStorySubmission({
    displayName: values.displayName,
    story: values.story,
    anonymous,
    consent: form.elements.consent.checked
  });
  if (!validation.valid) {
    const key = validation.errors.story ? "storyTooShort" :
      validation.errors.displayName ? "storyNameRequired" : "storyConsentRequired";
    safeStatus("storyStatus", t(key), true);
    return;
  }
  safeStatus("storyStatus", t("storyLoading"));
  try {
    const result = await publicApi("public.story", {
      displayName: validation.values.displayName,
      anonymous: validation.values.anonymous,
      story: validation.values.story,
      consent: form.elements.consent.checked
    });
    safeStatus("storyStatus", t("submissionReceived") + " " + result.reference);
    form.reset();
  } catch (error) {
    safeStatus("storyStatus", error.message || t("networkError"), true);
  }
}

async function submitApplication(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!state.content?.settings?.application_open) {
    safeStatus("applicationStatus", t("applicationsClosed"), true);
    return;
  }
  const values = Object.fromEntries(new FormData(form).entries());
  const age = Number(values.age);
  if (!Number.isInteger(age) || age < 18 || age > 100) {
    safeStatus("applicationStatus", t("ageRequired"), true);
    return;
  }
  if (!form.elements.consentData.checked || !form.elements.consentContact.checked) {
    safeStatus("applicationStatus", t("consentRequired"), true);
    return;
  }
  safeStatus("applicationStatus", t("applicationLoading"));
  try {
    const result = await publicApi("public.application", {
      name: values.name,
      email: values.email,
      age,
      city: values.city || "",
      phone: values.phone || "",
      instagram: values.instagram || "",
      story: values.story,
      consentData: form.elements.consentData.checked,
      consentContact: form.elements.consentContact.checked
    });
    safeStatus("applicationStatus", t("applicationSent") + " " + result.reference);
    form.reset();
  } catch (error) {
    safeStatus("applicationStatus", error.message || t("applicationFailed"), true);
  }
}

async function signUp(event) {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget).entries());
  const validation = validateRegistration({
    displayName: values.displayName,
    email: values.email,
    password: values.password,
    termsAccepted: event.currentTarget.elements.termsAccepted.checked
  });
  if (!validation.valid) {
    const key = validation.errors.password ? "passwordTooShort" :
      validation.errors.email ? "emailInvalid" :
      validation.errors.termsAccepted ? "termsRequired" :
      validation.errors.displayName ? "nameTooShort" : "registrationError";
    safeStatus("authStatus", t(key), true);
    return;
  }
  safeStatus("authStatus", t("profileLoading"));
  try {
    const result = await supabase.auth.signUp({
      email: validation.values.email,
      password: validation.values.password,
      options: {
        emailRedirectTo: new URL("./", window.location.href).href,
        data: {
          display_name: validation.values.displayName,
          preferred_locale: state.locale || "en"
        }
      }
    });
    if (result.error) throw result.error;
    if (result.data.session && result.data.user) {
      state.user = result.data.user;
      await loadProfile(result.data.user);
      closeModal("authModal");
      showToast(t("accountReady"));
    } else {
      safeStatus("authStatus", t("accountCreated"));
    }
  } catch (error) {
    safeStatus("authStatus", error.message || t("registrationError"), true);
  }
}

async function signIn(event) {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget).entries());
  safeStatus("authStatus", t("profileLoading"));
  try {
    const result = await supabase.auth.signInWithPassword({
      email: String(values.email || "").trim().toLowerCase(),
      password: String(values.password || "")
    });
    if (result.error) throw result.error;
    await loadProfile(result.data.user);
    closeModal("authModal");
    showToast(t("accountReady"));
  } catch (error) {
    safeStatus("authStatus", error.message || t("signInError"), true);
  }
}

async function requestPasswordReset(event) {
  event.preventDefault();
  const email = String(new FormData(event.currentTarget).get("email") || "").trim().toLowerCase();
  if (!email) {
    safeStatus("resetStatus", t("emailInvalid"), true);
    return;
  }
  safeStatus("resetStatus", t("profileLoading"));
  try {
    const result = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: new URL("./?view=recovery", window.location.href).href
    });
    if (result.error) throw result.error;
    safeStatus("resetStatus", t("recoverySent"));
  } catch (error) {
    safeStatus("resetStatus", error.message || t("networkError"), true);
  }
}

async function updateRecoveredPassword(event) {
  event.preventDefault();
  const password = String(new FormData(event.currentTarget).get("password") || "");
  if (password.length < 12) {
    safeStatus("resetStatus", t("passwordTooShort"), true);
    return;
  }
  safeStatus("resetStatus", t("profileLoading"));
  try {
    const result = await supabase.auth.updateUser({ password });
    if (result.error) throw result.error;
    safeStatus("resetStatus", t("passwordUpdated"));
    event.currentTarget.reset();
    window.history.replaceState({}, document.title, window.location.pathname);
  } catch (error) {
    safeStatus("resetStatus", error.message || t("networkError"), true);
  }
}

function openProfile() {
  if (!state.user) {
    setAuthMode("signin");
    showModal("authModal");
    return;
  }
  $("profileEmail").textContent = state.user.email || "";
  $("profileForm").elements.displayName.value = state.profile?.display_name || state.user.user_metadata?.display_name || "";
  document.querySelectorAll("[data-profile-locale]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.profileLocale === state.locale);
  });
  safeStatus("profileStatus", "");
  showModal("profileModal");
}

async function saveProfileForm(event) {
  event.preventDefault();
  const displayName = String(new FormData(event.currentTarget).get("displayName") || "").replace(/\s+/g, " ").trim();
  if (displayName.length < 2 || displayName.length > 80) {
    safeStatus("profileStatus", t("nameTooShort"), true);
    return;
  }
  try {
    await saveProfile({ display_name: displayName });
    await supabase.auth.updateUser({ data: { display_name: displayName } });
    safeStatus("profileStatus", t("profileSaved"));
    applyTranslations();
  } catch (error) {
    safeStatus("profileStatus", error.message || t("networkError"), true);
  }
}

async function signOut() {
  try {
    const result = await supabase.auth.signOut();
    if (result.error) throw result.error;
    state.user = null;
    state.profile = null;
    applyTranslations();
    closeModal("profileModal");
    showToast(t("signedOut"));
  } catch (error) {
    showToast(error.message || t("networkError"));
  }
}

function bindEvents() {
  document.querySelectorAll("[data-locale]").forEach((button) => {
    button.addEventListener("click", () => setLocale(button.dataset.locale));
  });
  $("languageButton").addEventListener("click", () => setLocale(state.locale === "ar" ? "en" : "ar", true));
  $("accountButton").addEventListener("click", () => openProfile());
  $("signInForm").addEventListener("submit", signIn);
  $("signUpForm").addEventListener("submit", signUp);
  $("storyForm").addEventListener("submit", submitStory);
  $("applicationForm").addEventListener("submit", submitApplication);
  $("profileForm").addEventListener("submit", saveProfileForm);
  $("signOutButton").addEventListener("click", signOut);
  $("forgotPasswordButton").addEventListener("click", () => {
    $("resetRequestForm").classList.remove("is-hidden");
    $("newPasswordForm").classList.add("is-hidden");
    $("resetStatus").textContent = "";
    closeModal("authModal");
    showModal("resetModal");
  });
  $("resetRequestForm").addEventListener("submit", requestPasswordReset);
  $("newPasswordForm").addEventListener("submit", updateRecoveredPassword);
  document.querySelectorAll("[data-auth-mode]").forEach((button) => {
    button.addEventListener("click", () => setAuthMode(button.dataset.authMode));
  });
  document.querySelectorAll("[data-profile-locale]").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        await saveProfile({ preferred_locale: button.dataset.profileLocale });
        setLocale(button.dataset.profileLocale);
        document.querySelectorAll("[data-profile-locale]").forEach((item) => {
          item.classList.toggle("is-active", item.dataset.profileLocale === state.locale);
        });
        safeStatus("profileStatus", t("profileSaved"));
      } catch (error) {
        safeStatus("profileStatus", error.message || t("networkError"), true);
      }
    });
  });
  document.addEventListener("click", (event) => {
    const closeButton = event.target.closest("[data-close]");
    if (closeButton) closeModal(closeButton.dataset.close === "auth" ? "authModal" : closeButton.dataset.close === "reset" ? "resetModal" : "profileModal");
    if (event.target.classList.contains("modal-backdrop")) {
      const modal = event.target.closest(".modal");
      if (modal) closeModal(modal.id);
    }
    if (event.target.closest(".main-nav a")) {
      document.querySelector(".main-nav")?.classList.remove("is-open");
      $("mobileMenuButton").setAttribute("aria-expanded", "false");
    }
  });
  $("mobileMenuButton").addEventListener("click", () => {
    const nav = document.querySelector(".main-nav");
    const open = nav.classList.toggle("is-open");
    $("mobileMenuButton").setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      ["authModal", "resetModal", "profileModal"].forEach((id) => {
        if (!$(id).classList.contains("is-hidden")) closeModal(id);
      });
    }
  });
}

async function initialize() {
  bindEvents();
  setAuthMode("signin");
  const savedLocale = (() => {
    try { return localStorage.getItem("xora.locale"); } catch { return null; }
  })();
  const recoveryView = new URLSearchParams(window.location.search).get("view") === "recovery";
  const recoveryHash = window.location.hash.includes("type=recovery");
  if (recoveryView || recoveryHash) {
    state.locale = normalizeLocale(savedLocale || "en");
    showSite();
    $("resetRequestForm").classList.add("is-hidden");
    $("newPasswordForm").classList.remove("is-hidden");
    showModal("resetModal");
  }
  try {
    const result = await supabase.auth.getSession();
    if (result.error) throw result.error;
    if (result.data.session?.user) {
      await loadProfile(result.data.session.user);
      showSite();
    } else if (savedLocale) {
      setLocale(savedLocale);
      showSite();
    } else if (!recoveryView && !recoveryHash) {
      showLanguageGate();
    }
  } catch (error) {
    console.error("Account session initialization failed:", error);
    if (savedLocale) setLocale(savedLocale);
    else if (!recoveryView && !recoveryHash) showLanguageGate();
    showToast(t("networkError"));
  }

  supabase.auth.onAuthStateChange((event, session) => {
    Promise.resolve().then(async () => {
      if (event === "SIGNED_OUT") {
        state.user = null;
        state.profile = null;
        applyTranslations();
        return;
      }
      if (event === "PASSWORD_RECOVERY") {
        if (!state.locale) setLocale(savedLocale || "en");
        $("resetRequestForm").classList.add("is-hidden");
        $("newPasswordForm").classList.remove("is-hidden");
        showModal("resetModal");
        return;
      }
      if (session?.user && event === "SIGNED_IN") {
        try {
          await loadProfile(session.user);
          showSite();
          closeModal("authModal");
        } catch (error) {
          console.error("Profile initialization failed:", error);
          showToast(t("profileError"));
        }
      }
    });
  });

  loadPublicContent();
}

initialize();
