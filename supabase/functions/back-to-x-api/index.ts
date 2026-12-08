import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SECRET_KEYS = (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); } catch { return {}; } })();
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || SECRET_KEYS.default || '';
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin',
};

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function clean(value: unknown, max = 4000): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

function base64url(bytes: Uint8Array): string {
  return base64(bytes).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return base64url(new Uint8Array(digest));
}

async function hmac(value: string): Promise<string> {
  const keyBytes = new TextEncoder().encode(SERVICE_ROLE_KEY);
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return base64url(new Uint8Array(signature));
}

async function passwordHash(password: string, saltBase64: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const decodedSalt = fromBase64(saltBase64);
  const saltBuffer = new ArrayBuffer(decodedSalt.byteLength);
  new Uint8Array(saltBuffer).set(decodedSalt);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBuffer, iterations: 210000, hash: 'SHA-256' }, key, 256);
  return base64(new Uint8Array(bits));
}

function constantTimeEqual(a: string, b: string): boolean {
  const aa = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}

function getRequestIp(request: Request): string {
  return request.headers.get('cf-connecting-ip') || request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
}

async function requestFingerprint(request: Request, extra = ''): Promise<string> {
  const material = `${getRequestIp(request)}\n${request.headers.get('user-agent') || ''}\n${extra}`;
  return await hmac(material);
}

async function logAudit(adminId: string, username: string, action: string, entityType: string, entityId: string | null = null, details: Record<string, unknown> = {}) {
  await supabase.from('audit_logs').insert({ admin_id: adminId, action, entity_type: entityType, entity_id: entityId, details: { ...details, actor: username } });
}

async function enforcePublicRateLimit(request: Request, action: string, limit: number, windowMinutes: number, extra = '') {
  const fingerprint_hash = await requestFingerprint(request, extra);
  const { data, error } = await supabase.rpc('consume_public_rate_limit', {
    p_action: action,
    p_fingerprint_hash: fingerprint_hash,
    p_limit: limit,
    p_window_seconds: Math.ceil(windowMinutes * 60),
  });
  if (error) throw error;
  return data === true;
}

async function recordLoginAttempt(username: string, ipHash: string, success: boolean) {
  await supabase.from('login_attempts').insert({ username, ip_hash: ipHash, success });
}

async function adminLogin(request: Request, body: Record<string, unknown>) {
  const username = clean(body.username, 80).toLowerCase();
  const password = String(body.password ?? '');
  if (username.length < 2 || password.length < 1 || password.length > 200) return response({ error: 'بيانات الدخول غير صحيحة.' }, 400);
  const ipHash = await requestFingerprint(request, `admin:${username}`);
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const { count, error: countError } = await supabase.from('login_attempts').select('id', { count: 'exact', head: true })
    .eq('username', username).eq('ip_hash', ipHash).eq('success', false).gte('attempted_at', since);
  if (countError) throw countError;
  if ((count || 0) >= 5) return response({ error: 'تم إيقاف محاولات الدخول مؤقتًا. حاول بعد 15 دقيقة.' }, 429);

  const { data: admin, error } = await supabase.from('admin_accounts').select('id,username,password_salt,password_hash,active,must_change_password').eq('username', username).maybeSingle();
  if (error) throw error;
  if (!admin || !admin.active) {
    await recordLoginAttempt(username, ipHash, false);
    return response({ error: 'بيانات الدخول غير صحيحة.' }, 401);
  }
  const candidateHash = await passwordHash(password, admin.password_salt);
  if (!constantTimeEqual(candidateHash, admin.password_hash)) {
    await recordLoginAttempt(username, ipHash, false);
    return response({ error: 'بيانات الدخول غير صحيحة.' }, 401);
  }

  await recordLoginAttempt(username, ipHash, true);
  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = base64url(tokenBytes);
  const expiresAt = new Date(Date.now() + 8 * 60 * 60_000).toISOString();
  const { error: sessionError } = await supabase.from('admin_sessions').insert({ admin_id: admin.id, token_hash: await sha256(token), expires_at: expiresAt });
  if (sessionError) throw sessionError;
  return response({ success: true, token, expiresAt, forcePasswordChange: admin.must_change_password === true, admin: { username: admin.username } });
}

async function requireAdmin(request: Request) {
  const bearer = request.headers.get('authorization') || '';
  const token = bearer.startsWith('Bearer ') ? bearer.slice(7).trim() : '';
  if (token.length < 30 || token.length > 200) return null;
  const tokenHash = await sha256(token);
  const now = new Date().toISOString();
  const { data: session, error } = await supabase.from('admin_sessions').select('id,admin_id,expires_at')
    .eq('token_hash', tokenHash).gt('expires_at', now).maybeSingle();
  if (error) throw error;
  if (!session) return null;
  const { data: admin, error: adminError } = await supabase.from('admin_accounts').select('id,username,active,must_change_password').eq('id', session.admin_id).maybeSingle();
  if (adminError) throw adminError;
  if (!admin?.active) return null;
  await supabase.from('admin_sessions').update({ last_seen_at: now }).eq('id', session.id);
  return { sessionId: session.id, adminId: admin.id, username: admin.username, mustChangePassword: admin.must_change_password === true };
}

const TRANSLATABLE_FIELDS: Record<string, readonly string[]> = {
  site_settings: ['hero_title','hero_subtitle','hero_description','about_text','host_name','host_role'],
  season: ['title','description'],
  episode: ['title','summary'],
  cast_member: ['public_name','role','bio'],
  poll: ['question','description'],
  poll_option: ['label','description'],
  message: ['title','body'],
  site_link: ['label'],
  sponsor: ['display_name'],
  sponsor_placement: ['title','description'],
};

function applyContentTranslations(entityType: string, records: Record<string, unknown>[], rows: Record<string, unknown>[]) {
  const allowed = TRANSLATABLE_FIELDS[entityType];
  if (!allowed) return;
  for (const record of records) {
    const entityId = entityType === 'site_settings' ? 'true' : String(record.id ?? '');
    for (const item of rows) {
      if (item.entity_type !== entityType || item.entity_id !== entityId) continue;
      const fieldKey = String(item.field_key || '');
      const locale = String(item.locale || '');
      if (!['ar','en'].includes(locale) || !allowed.includes(fieldKey)) continue;
      record[fieldKey + '_' + locale] = String(item.translated_value ?? '');
    }
  }
}

async function publicHome(request: Request) {
  const now = new Date().toISOString();
  const [settingsRes, seasonsRes, episodesRes, castRes, storiesRes, pollRes, messagesRes, linksRes, sponsorPlacementsRes] = await Promise.all([
    supabase.from('site_settings').select('*').eq('id', true).single(),
    supabase.from('seasons').select('id,season_number,title,description,premiere_date').eq('status', 'published').order('season_number'),
    supabase.from('episodes').select('id,season_id,season_number,episode_number,title,summary,video_url,thumbnail_path,duration_seconds,publish_at').or('status.eq.published,and(status.eq.scheduled,publish_at.lte.' + now + ')').order('season_number').order('display_order').order('episode_number'),
    supabase.from('cast_members').select('id,full_name,public_name,role,bio,image_path,season_number,display_order').eq('status', 'published').order('season_number').order('display_order'),
    supabase.from('stories').select('id,display_name,is_anonymous,story,image_path,submitted_at').eq('status', 'approved').order('submitted_at', { ascending: false }).limit(12),
    supabase.from('polls').select('id,question,description,display_results,starts_at,ends_at').eq('status', 'active').order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('messages').select('id,title,body,kind,starts_at,ends_at').eq('active', true).order('created_at', { ascending: false }),
    supabase.from('site_links').select('id,label,url,platform').eq('active', true).order('display_order'),
    supabase.from('sponsor_placements').select('id,placement_key,title,description,target_url,display_order,starts_at,ends_at,sponsors!inner(id,display_name,logo_path,website_url)').eq('active', true).eq('sponsors.status', 'active').order('display_order'),
  ]);
  for (const result of [settingsRes, seasonsRes, episodesRes, castRes, storiesRes, pollRes, messagesRes, linksRes, sponsorPlacementsRes]) if (result.error) throw result.error;
  const poll = pollRes.data;
  let pollPayload: Record<string, unknown> | null = null;
  if (poll && (!poll.starts_at || poll.starts_at <= now) && (!poll.ends_at || poll.ends_at >= now)) {
    const { data: options, error } = await supabase.from('poll_options').select('id,label,description,display_order').eq('poll_id', poll.id).order('display_order');
    if (error) throw error;
    pollPayload = { ...poll, options: options || [] };
    if (poll.display_results || settingsRes.data.show_vote_results) {
      const counts = await Promise.all((options || []).map(async (option) => {
        const countResult = await supabase.from('audience_votes').select('id', { count: 'exact', head: true }).eq('poll_id', poll.id).eq('option_id', option.id);
   if (countResult.error) throw countResult.error;
return { option_id: option.id, count: countResult.count || 0 };
      }));
      pollPayload.results = counts;
    }
  }
  const activeMessages = (messagesRes.data || []).filter((message) => (!message.starts_at || message.starts_at <= now) && (!message.ends_at || message.ends_at >= now));
  const activeSponsorPlacements = (sponsorPlacementsRes.data || []).filter((item) => (!item.starts_at || item.starts_at <= now) && (!item.ends_at || item.ends_at >= now));

  const translationIds = new Set<string>(['true']);
  const collectIds = (records: Record<string, unknown>[]) => {
    for (const record of records) if (record.id !== undefined && record.id !== null) translationIds.add(String(record.id));
  };
  collectIds((seasonsRes.data || []) as Record<string, unknown>[]);
  collectIds((episodesRes.data || []) as Record<string, unknown>[]);
  collectIds((castRes.data || []) as Record<string, unknown>[]);
  collectIds((messagesRes.data || []) as Record<string, unknown>[]);
  collectIds((linksRes.data || []) as Record<string, unknown>[]);
  collectIds(activeSponsorPlacements as Record<string, unknown>[]);
  if (pollPayload?.id) translationIds.add(String(pollPayload.id));
  const pollOptionsForTranslations = pollPayload && Array.isArray(pollPayload.options)
    ? pollPayload.options as Record<string, unknown>[]
    : [];
  collectIds(pollOptionsForTranslations);
  for (const placement of activeSponsorPlacements) {
    const sponsorRows = placement.sponsors as unknown as Record<string, unknown>[];
    for (const sponsor of sponsorRows || []) {
      if (sponsor?.id) translationIds.add(String(sponsor.id));
    }
  }

  const translationResult = await supabase.from('content_translations')
    .select('entity_type,entity_id,field_key,locale,translated_value')
    .in('entity_id', Array.from(translationIds)).limit(5000);
  if (translationResult.error) throw translationResult.error;
  const translationRows = (translationResult.data || []) as Record<string, unknown>[];

  if (settingsRes.data) applyContentTranslations('site_settings', [settingsRes.data as Record<string, unknown>], translationRows);
  applyContentTranslations('season', (seasonsRes.data || []) as Record<string, unknown>[], translationRows);
  applyContentTranslations('episode', (episodesRes.data || []) as Record<string, unknown>[], translationRows);
  applyContentTranslations('cast_member', (castRes.data || []) as Record<string, unknown>[], translationRows);
  applyContentTranslations('poll', (pollPayload ? [pollPayload] : []) as Record<string, unknown>[], translationRows);
  applyContentTranslations('poll_option', pollOptionsForTranslations, translationRows);
  applyContentTranslations('message', activeMessages as Record<string, unknown>[], translationRows);
  applyContentTranslations('site_link', (linksRes.data || []) as Record<string, unknown>[], translationRows);
  applyContentTranslations('sponsor_placement', activeSponsorPlacements as Record<string, unknown>[], translationRows);
  const sponsorRecords = activeSponsorPlacements
    .flatMap((placement) => (placement.sponsors || []) as unknown as Record<string, unknown>[]);
  applyContentTranslations('sponsor', sponsorRecords, translationRows);
  // Count at most one impression per IP/UA fingerprint and placement every 30 minutes.
  // This keeps ordinary refreshes and simple bot loops from inflating sponsor reporting.
  const impressionUpdates = await Promise.all(activeSponsorPlacements.map(async (item) => {
    const allowed = await enforcePublicRateLimit(request, 'sponsor-impression:' + item.id, 1, 30);
    if (!allowed) return null;
    return await supabase.rpc('record_sponsor_placement_event', {
      p_placement_id: item.id,
      p_event_type: 'sponsor_impression',
    });
  }));
  for (const update of impressionUpdates) if (update?.error) throw update.error;
  return response({
    settings: settingsRes.data,
    seasons: seasonsRes.data || [],
    episodes: episodesRes.data || [],
    cast: castRes.data || [],
    stories: storiesRes.data || [],
    poll: pollPayload,
    messages: activeMessages,
    links: linksRes.data || [],
    sponsorPlacements: activeSponsorPlacements,
  });
}

async function recordAnalyticsEvent(request: Request, eventType: string, path: string) {
  const visitorHash = await requestFingerprint(request, 'conversion:' + eventType);
  const { error } = await supabase.from('analytics_events').insert({
    event_type: eventType,
    path,
    referrer_host: (() => { try { return new URL(request.headers.get('referer') || '').hostname.slice(0, 120); } catch { return ''; } })(),
    visitor_hash: visitorHash,
    entity_id: '',
    metadata: { source: 'server-confirmed' },
  });
  if (error) throw error;
}

async function submitApplication(request: Request, body: Record<string, unknown>) {
  const name = clean(body.name, 100);
  const email = clean(body.email, 254).toLowerCase();
  const age = Number(body.age);
  const story = clean(body.story, 3000);
  if (name.length < 2) return response({ error: 'اكتب اسمًا صحيحًا.' }, 400);
  if (!EMAIL_RE.test(email)) return response({ error: 'اكتب بريدًا إلكترونيًا صحيحًا.' }, 400);
  if (!Number.isInteger(age) || age < 18 || age > 100) return response({ error: 'التقديم متاح لمن يبلغ 18 عامًا فأكثر.' }, 400);
  if (story.length < 30) return response({ error: 'احكِ قصتك في 30 حرفًا على الأقل.' }, 400);
  if (body.consentData !== true || (body.consentContact !== true && body.consentProduction !== true)) return response({ error: 'يجب تأكيد الموافقات المطلوبة قبل إرسال الطلب.' }, 400);
  const { data: settings, error: settingsError } = await supabase.from('site_settings').select('application_open').eq('id', true).single();
  if (settingsError) throw settingsError;
  if (!settings.application_open) return response({ error: 'التقديم مغلق حاليًا.' }, 403);
  if (!(await enforcePublicRateLimit(request, 'application', 2, 60))) return response({ error: 'وصلت إلى الحد المسموح من الطلبات مؤقتًا. حاول لاحقًا.' }, 429);
  const row = {
    name, email, age, story,
    phone: clean(body.phone, 30), city: clean(body.city, 80), instagram: clean(body.instagram, 120),
    consent_data: true, consent_contact: true,
    status: 'pending',
  };
  const { data, error } = await supabase.from('applications').insert(row).select('id,submitted_at').single();
  if (error) throw error;
  await recordAnalyticsEvent(request, 'application_submit', '/#apply');
  return response({ success: true, reference: data.id.slice(0, 8).toUpperCase(), message: 'وصل طلبك بنجاح. سيقوم فريق البرنامج بمراجعته.' });
}

async function submitStory(request: Request, body: Record<string, unknown>) {
  const anonymous = body.anonymous === true;
  const displayName = anonymous ? 'ANONYMOUS' : clean(body.displayName, 80);
  const story = clean(body.story, 3000);
  if (story.length < 30) return response({ error: 'القصة قصيرة جدًا؛ أضف بعض التفاصيل.' }, 400);
  if (!anonymous && displayName.length < 2) return response({ error: 'اكتب اسم العرض أو اختر النشر بدون اسم.' }, 400);
  if (body.consent !== true) return response({ error: 'يجب الموافقة على مراجعة القصة قبل نشرها.' }, 400);
  const { data: settings, error: settingsError } = await supabase.from('site_settings').select('stories_open').eq('id', true).single();
  if (settingsError) throw settingsError;
  if (!settings.stories_open) return response({ error: 'استقبال القصص مغلق حاليًا.' }, 403);
  if (!(await enforcePublicRateLimit(request, 'story', 3, 1440))) return response({ error: 'وصلت إلى الحد المسموح من القصص اليوم.' }, 429);
  const { data, error } = await supabase.from('stories').insert({ display_name: displayName, is_anonymous: anonymous, story, status: 'pending' }).select('id').single();
  if (error) throw error;
  await recordAnalyticsEvent(request, 'story_submit', '/#x-wall');
  return response({ success: true, reference: data.id.slice(0, 8).toUpperCase(), message: 'تم استلام قصتك. لن تظهر على الموقع قبل مراجعتها والموافقة عليها.' });
}


async function submitPrivacyRequest(request: Request, body: Record<string, unknown>) {
  const email = clean(body.email, 254).toLowerCase();
  const requestType = String(body.requestType || '');
  const reference = clean(body.reference, 30).toUpperCase();
  const details = clean(body.details, 1200);
  if (!EMAIL_RE.test(email)) return response({ error: 'اكتب البريد الإلكتروني المستخدم في طلبك.' }, 400);
  if (!['access','correction','deletion','withdrawal'].includes(requestType)) return response({ error: 'نوع طلب الخصوصية غير صالح.' }, 400);
  if (!(await enforcePublicRateLimit(request, 'privacy-request', 2, 1440))) return response({ error: 'تم استلام الحد الأقصى من طلبات الخصوصية لهذا اليوم.' }, 429);
  const { data, error } = await supabase.from('privacy_requests').insert({ email, submission_reference: reference, request_type: requestType, details, status: 'pending' }).select('id').single();
  if (error) throw error;
  return response({ success: true, reference: data.id.slice(0, 8).toUpperCase(), message: 'تم استلام طلب الخصوصية. سيقوم الفريق بمراجعة البيانات والتحقق من ملكية البيانات قبل اتخاذ إجراء.' });
}

async function submitVote(request: Request, body: Record<string, unknown>) {
  const pollId = String(body.pollId || '');
  const optionId = String(body.optionId || '');
  if (!UUID_RE.test(pollId) || !UUID_RE.test(optionId)) return response({ error: 'اختيار التصويت غير صالح.' }, 400);
  const { data: settings, error: settingsError } = await supabase.from('site_settings').select('voting_open,show_vote_results').eq('id', true).single();
  if (settingsError) throw settingsError;
  if (!settings.voting_open) return response({ error: 'التصويت مغلق حاليًا.' }, 403);
  const now = new Date().toISOString();
  const { data: poll, error: pollError } = await supabase.from('polls').select('id,status,starts_at,ends_at,display_results').eq('id', pollId).single();
  if (pollError || !poll || poll.status !== 'active' || (poll.starts_at && poll.starts_at > now) || (poll.ends_at && poll.ends_at < now)) return response({ error: 'هذا التصويت غير متاح الآن.' }, 404);
  const { data: option, error: optionError } = await supabase.from('poll_options').select('id').eq('id', optionId).eq('poll_id', pollId).maybeSingle();
  if (optionError) throw optionError;
  if (!option) return response({ error: 'اختيار التصويت غير صالح.' }, 400);
  const clientId = clean(body.visitorId, 100);
  if (clientId.length < 16) return response({ error: 'تعذر التحقق من جلسة التصويت. حدّث الصفحة وحاول مجددًا.' }, 400);
  const voterHash = await hmac(`poll:${pollId}:visitor:${clientId}\n${request.headers.get('user-agent') || ''}`);
  if (!(await enforcePublicRateLimit(request, 'vote-ip', 120, 60, pollId))) return response({ error: 'تم تجاوز الحد المسموح للتصويت من هذا الاتصال مؤقتًا.' }, 429);
  if (!(await enforcePublicRateLimit(request, 'vote-session', 6, 60, `${pollId}:${clientId}`))) return response({ error: 'محاولات كثيرة من هذه الجلسة. حاول بعد قليل.' }, 429);
  const { error: insertError } = await supabase.from('audience_votes').insert({ poll_id: pollId, option_id: optionId, voter_hash: voterHash });
  if (insertError?.code === '23505') return response({ error: 'تم تسجيل صوتك بالفعل في هذا التصويت.' }, 409);
  if (insertError) throw insertError;
  await recordAnalyticsEvent(request, 'vote_submit', '/#vote');
  const shouldShow = Boolean(poll.display_results || settings.show_vote_results);
  let results = null;
  if (shouldShow) {
    const { data: options, error: optionsError } = await supabase.from('poll_options').select('id').eq('poll_id', pollId);
    if (optionsError) throw optionsError;
    results = await Promise.all((options || []).map(async (item) => {
      const countResult = await supabase.from('audience_votes').select('id', { count: 'exact', head: true }).eq('poll_id', pollId).eq('option_id', item.id);
      if (countResult.error) throw countResult.error;
      return { option_id: item.id, count: countResult.count || 0 };
    }));
  }
  return response({ success: true, message: 'تم تسجيل صوتك.', results });
}

async function adminDashboard(admin: { adminId: string; username: string; mustChangePassword?: boolean }) {
  if (admin.mustChangePassword) return response({ forcePasswordChange: true, admin: { username: admin.username } });
  const since30d = new Date(Date.now() - 30 * 86400_000).toISOString();
  const [settings, seasons, applications, stories, episodes, cast, polls, messages, links, media, privacyRequests, audit, sponsors, placements, analytics, analyticsTotal, analytics30dTotal, pageViews30d, translations] = await Promise.all([
    supabase.from('site_settings').select('*').eq('id', true).single(),
    supabase.from('seasons').select('*').order('season_number'),
    supabase.from('applications').select('*').order('submitted_at', { ascending: false }).limit(250),
    supabase.from('stories').select('*').order('submitted_at', { ascending: false }).limit(250),
    supabase.from('episodes').select('*').order('season_number').order('episode_number'),
    supabase.from('cast_members').select('*').order('season_number').order('display_order'),
    supabase.from('polls').select('*').order('created_at', { ascending: false }),
    supabase.from('messages').select('*').order('created_at', { ascending: false }),
    supabase.from('site_links').select('*').order('display_order'),
    supabase.from('media_assets').select('*').order('created_at', { ascending: false }).limit(100),
    supabase.from('privacy_requests').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('audit_logs').select('action,entity_type,entity_id,details,created_at').order('created_at', { ascending: false }).limit(30),
    supabase.from('sponsors').select('*').order('updated_at', { ascending: false }).limit(250),
    supabase.from('sponsor_placements').select('*').order('updated_at', { ascending: false }).limit(250),
    supabase.from('analytics_events').select('id,event_type,path,referrer_host,entity_id,occurred_at').gte('occurred_at', since30d).order('occurred_at', { ascending: false }).limit(1000),
    supabase.from('analytics_events').select('id', { count: 'exact', head: true }),
    supabase.from('analytics_events').select('id', { count: 'exact', head: true }).gte('occurred_at', since30d),
    supabase.from('analytics_events').select('id', { count: 'exact', head: true }).eq('event_type', 'page_view').gte('occurred_at', since30d),
    supabase.from('content_translations').select('id,entity_type,entity_id,field_key,locale,translated_value,updated_at,updated_by').order('updated_at', { ascending: false }).limit(2000),
  ]);
  for (const result of [settings, seasons, applications, stories, episodes, cast, polls, messages, links, media, privacyRequests, audit, sponsors, placements, analytics, analyticsTotal, analytics30dTotal, pageViews30d, translations]) if (result.error) throw result.error;
  const pollIds = (polls.data || []).map((poll) => poll.id);
  let options: Record<string, unknown>[] = [];
  if (pollIds.length) {
    const optionResult = await supabase.from('poll_options').select('*').in('poll_id', pollIds).order('display_order');
    if (optionResult.error) throw optionResult.error;
    options = optionResult.data || [];
  }
  const analyticsByType: Record<string, number> = {};
  const analyticsByPath: Record<string, number> = {};
  for (const event of analytics.data || []) {
    analyticsByType[event.event_type] = (analyticsByType[event.event_type] || 0) + 1;
    analyticsByPath[event.path] = (analyticsByPath[event.path] || 0) + 1;
  }
  return response({
    settings: settings.data,
    seasons: seasons.data || [],
    applications: applications.data || [], stories: stories.data || [], episodes: episodes.data || [],
    cast: cast.data || [], polls: polls.data || [], pollOptions: options, messages: messages.data || [],
    links: links.data || [], media: media.data || [], privacyRequests: privacyRequests.data || [], audit: audit.data || [],
    sponsors: sponsors.data || [], sponsorPlacements: placements.data || [],
    translations: translations.data || [],
    analytics: { totalEvents: analyticsTotal.count || 0, last30Days: analytics30dTotal.count || 0, byType: analyticsByType, byPath: analyticsByPath, recent: analytics.data || [] },
    metrics: {
      applicationsPending: (applications.data || []).filter((x) => x.status === 'pending').length,
      storiesPending: (stories.data || []).filter((x) => x.status === 'pending').length,
      privacyRequestsPending: (privacyRequests.data || []).filter((x) => x.status === 'pending').length,
      episodesPublished: (episodes.data || []).filter((x) => x.status === 'published' || (x.status === 'scheduled' && x.publish_at && x.publish_at <= new Date().toISOString())).length,
      votesTotal: (await supabase.from('audience_votes').select('id', { count: 'exact', head: true })).count || 0,
      activeSponsors: (sponsors.data || []).filter((x) => x.status === 'active').length,
      sponsorPlacementsActive: (placements.data || []).filter((x) => x.active).length,
      pageViews30d: pageViews30d.count || 0,
    },
    admin: { username: admin.username },
  });
}

async function trackPublicEvent(request: Request, body: Record<string, unknown>) {
  const allowed = new Set(['page_view','episode_play','application_start','application_submit','story_submit','vote_submit','outbound_click','sponsor_click']);
  const eventType = clean(body.eventType, 40);
  if (!allowed.has(eventType)) return response({ error: 'نوع الحدث غير مدعوم.' }, 400);
  const visitorId = clean(body.visitorId, 100);
  if (visitorId.length < 16) return response({ error: 'جلسة التتبع غير صالحة.' }, 400);
  const rawPath = clean(body.path, 500);
  const path = (rawPath.startsWith('/') ? rawPath : '/').split(/[?#]/)[0].slice(0, 240) || '/';
  let referrerHost = '';
  try { referrerHost = new URL(clean(body.referrer, 1000)).hostname.slice(0, 120); } catch { referrerHost = ''; }
  const metadataInput = body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata) ? body.metadata as Record<string, unknown> : {};
  const metadata: Record<string, string> = {};
  for (const key of ['content_type','placement_key','source']) if (key in metadataInput) metadata[key] = clean(metadataInput[key], 80);
  const entityId = clean(body.entityId, 80);
  if (eventType === 'sponsor_click' && !UUID_RE.test(entityId)) return response({ error: 'معرّف موضع الراعي غير صالح.' }, 400);
  if (!(await enforcePublicRateLimit(request, 'analytics-event', 180, 60, visitorId))) return response({ error: 'تم تجاوز معدل إرسال الأحداث.' }, 429);
  const visitorHash = await requestFingerprint(request, 'analytics:' + visitorId);
  const { error } = await supabase.from('analytics_events').insert({ event_type: eventType, path, referrer_host: referrerHost, visitor_hash: visitorHash, entity_id: entityId, metadata });
  if (error) throw error;
  if (eventType === 'sponsor_click') {
    const placementUpdate = await supabase.rpc('record_sponsor_placement_event', { p_placement_id: entityId, p_event_type: 'sponsor_click' });
    if (placementUpdate.error) throw placementUpdate.error;
  }
  return response({ success: true });
}
function validHttpsUrl(value: unknown, allowEmpty = true): string | null {
  const url = clean(value, 1000);
  if (!url && allowEmpty) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch { return null; }
}

async function adminAction(request: Request, body: Record<string, unknown>, admin: { adminId: string; username: string; sessionId: string }) {
  const action = clean(body.action, 80);
  if (action === 'admin.dashboard') return await adminDashboard(admin);

  if (action === 'admin.saveTranslation') {
    const entityType = clean(body.entity_type, 40);
    const entityId = clean(body.entity_id, 80);
    const fieldKey = clean(body.field_key, 40);
    const locale = clean(body.locale, 2).toLowerCase();
    const allowedFields = TRANSLATABLE_FIELDS[entityType];
    if (!allowedFields || !allowedFields.includes(fieldKey) || !['ar','en'].includes(locale)) {
      return response({ error: 'نوع المحتوى أو الحقل أو اللغة غير صالح.' }, 400);
    }
    if (entityType === 'site_settings' ? entityId !== 'true' : !UUID_RE.test(entityId)) {
      return response({ error: 'معرّف المحتوى غير صالح.' }, 400);
    }

    const tableChecks: Record<string, (id: string) => Promise<boolean>> = {
      site_settings: async () => {
        const result = await supabase.from('site_settings').select('id').eq('id', true).maybeSingle();
        if (result.error) throw result.error;
        return Boolean(result.data);
      },
      season: async (id) => {
        const result = await supabase.from('seasons').select('id').eq('id', id).maybeSingle();
        if (result.error) throw result.error;
        return Boolean(result.data);
      },
      episode: async (id) => {
        const result = await supabase.from('episodes').select('id').eq('id', id).maybeSingle();
        if (result.error) throw result.error;
        return Boolean(result.data);
      },
      cast_member: async (id) => {
        const result = await supabase.from('cast_members').select('id').eq('id', id).maybeSingle();
        if (result.error) throw result.error;
        return Boolean(result.data);
      },
      poll: async (id) => {
        const result = await supabase.from('polls').select('id').eq('id', id).maybeSingle();
        if (result.error) throw result.error;
        return Boolean(result.data);
      },
      poll_option: async (id) => {
        const result = await supabase.from('poll_options').select('id').eq('id', id).maybeSingle();
        if (result.error) throw result.error;
        return Boolean(result.data);
      },
      message: async (id) => {
        const result = await supabase.from('messages').select('id').eq('id', id).maybeSingle();
        if (result.error) throw result.error;
        return Boolean(result.data);
      },
      site_link: async (id) => {
        const result = await supabase.from('site_links').select('id').eq('id', id).maybeSingle();
        if (result.error) throw result.error;
        return Boolean(result.data);
      },
      sponsor: async (id) => {
        const result = await supabase.from('sponsors').select('id').eq('id', id).maybeSingle();
        if (result.error) throw result.error;
        return Boolean(result.data);
      },
      sponsor_placement: async (id) => {
        const result = await supabase.from('sponsor_placements').select('id').eq('id', id).maybeSingle();
        if (result.error) throw result.error;
        return Boolean(result.data);
      },
    };
    const existsCheck = tableChecks[entityType];
    if (!existsCheck) return response({ error: 'نوع المحتوى غير مدعوم.' }, 400);
    if (!(await existsCheck(entityId))) return response({ error: 'عنصر المحتوى المطلوب غير موجود.' }, 404);

    const maxLength = fieldKey === 'about_text' ? 1200
      : ['description','summary','hero_description'].includes(fieldKey) ? 1400
      : fieldKey === 'bio' ? 900
      : fieldKey === 'body' ? 500
      : fieldKey === 'question' ? 220
      : 300;
    const translatedValue = clean(body.translated_value, maxLength);
    if (!translatedValue) {
      const { error } = await supabase.from('content_translations').delete()
        .eq('entity_type', entityType).eq('entity_id', entityId)
        .eq('field_key', fieldKey).eq('locale', locale);
      if (error) throw error;
    } else {
      const { error } = await supabase.from('content_translations').upsert({
        entity_type: entityType, entity_id: entityId, field_key: fieldKey, locale,
        translated_value: translatedValue, updated_by: admin.username, updated_at: new Date().toISOString(),
      }, { onConflict: 'entity_type,entity_id,field_key,locale' });
      if (error) throw error;
    }
    await logAudit(admin.adminId, admin.username, 'translation.saved', entityType, entityId, {
      field_key: fieldKey, locale, cleared: !translatedValue,
    });
    return response({ success: true, cleared: !translatedValue });
  }

  if (action === 'admin.logout') {
    const { error } = await supabase.from('admin_sessions').delete().eq('id', admin.sessionId);
    if (error) throw error;
    return response({ success: true });
  }

  if (action === 'admin.changePassword') {
    const current = String(body.currentPassword || '');
    const next = String(body.newPassword || '');
    if (next.length < 16 || next.length > 128) return response({ error: 'كلمة المرور الجديدة يجب أن تكون 16 حرفًا على الأقل.' }, 400);
    const { data: account, error } = await supabase.from('admin_accounts').select('id,password_salt,password_hash').eq('id', admin.adminId).single();
    if (error) throw error;
    if (next === current || !constantTimeEqual(await passwordHash(current, account.password_salt), account.password_hash)) return response({ error: 'كلمة المرور الحالية غير صحيحة أو الجديدة مطابقة للقديمة.' }, 401);
    const salt = crypto.getRandomValues(new Uint8Array(18));
    const saltBase64 = base64(salt);
    const newHash = await passwordHash(next, saltBase64);
    const { error: updateError } = await supabase.from('admin_accounts').update({ password_salt: saltBase64, password_hash: newHash, must_change_password: false, password_changed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', admin.adminId);
    if (updateError) throw updateError;
    await supabase.from('admin_sessions').delete().eq('admin_id', admin.adminId).neq('id', admin.sessionId);
    await logAudit(admin.adminId, admin.username, 'password.changed', 'admin', admin.adminId);
    return response({ success: true, message: 'تم تغيير كلمة المرور وإغلاق الجلسات الأخرى.' });
  }

  if (action === 'admin.saveSettings') {
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    const fields = ['hero_title','hero_subtitle','hero_description','about_text','host_name','host_role'];
    for (const field of fields) if (field in body) patch[field] = clean(body[field], field === 'about_text' ? 1200 : 300);
    for (const field of ['application_open','stories_open','voting_open','show_vote_results']) if (field in body) patch[field] = body[field] === true;
    const { error } = await supabase.from('site_settings').update(patch).eq('id', true);
    if (error) throw error;
    await logAudit(admin.adminId, admin.username, 'settings.updated', 'site_settings', 'true', { fields: Object.keys(patch) });
    return response({ success: true });
  }

  if (action === 'admin.saveSeason') {
    const seasonNumber = Number(body.season_number);
    const title = clean(body.title, 160);
    const description = clean(body.description, 1400);
    const status = ['draft','published','archived'].includes(String(body.status)) ? String(body.status) : 'draft';
    const premiereDate = body.premiere_date ? clean(body.premiere_date, 10) : null;
    if (!Number.isInteger(seasonNumber) || seasonNumber < 1 || seasonNumber > 100 || title.length < 2 || (premiereDate && !/^\d{4}-\d{2}-\d{2}$/.test(premiereDate))) return response({ error: 'راجع رقم الموسم والعنوان وتاريخ العرض.' }, 400);
    const record = { season_number: seasonNumber, title, description, status, premiere_date: premiereDate, updated_at: new Date().toISOString() };
    const result = UUID_RE.test(String(body.id || ''))
      ? await supabase.from('seasons').update(record).eq('id', body.id).select('id').single()
      : await supabase.from('seasons').insert(record).select('id').single();
    if (result.error) { if (result.error.code === '23505') return response({ error: 'رقم الموسم مستخدم بالفعل.' }, 409); throw result.error; }
    await logAudit(admin.adminId, admin.username, 'season.saved', 'season', result.data.id, { season_number: seasonNumber, status });
    return response({ success: true, id: result.data.id });
  }
  if (action === 'admin.saveEpisode') {
    const title = clean(body.title, 160);
    const summary = clean(body.summary, 1400);
    const seasonNumber = Number(body.season_number) || 1;
    const episodeNumber = Number(body.episode_number) || 1;
    const status = ['draft','published','scheduled','archived'].includes(String(body.status)) ? String(body.status) : 'draft';
    const videoUrl = validHttpsUrl(body.video_url, true);
    const seasonId = UUID_RE.test(String(body.season_id || '')) ? String(body.season_id) : null;
    let resolvedSeasonNumber = seasonNumber;
    if (seasonId) {
      const seasonResult = await supabase.from('seasons').select('season_number').eq('id', seasonId).maybeSingle();
      if (seasonResult.error) throw seasonResult.error;
      if (!seasonResult.data) return response({ error: 'الموسم المرتبط غير موجود.' }, 404);
      resolvedSeasonNumber = seasonResult.data.season_number;
    }
    const scheduledDate = body.publish_at ? new Date(String(body.publish_at)) : null;
    if (title.length < 3 || resolvedSeasonNumber < 1 || episodeNumber < 1 || (body.video_url && !videoUrl)) return response({ error: 'راجع عنوان الحلقة ورقم الموسم والحلقة ورابط الفيديو.' }, 400);
    if (status === 'published' && !videoUrl) return response({ error: 'لا يمكن نشر حلقة دون رابط فيديو HTTPS صالح.' }, 400);
    if (status === 'scheduled' && (!scheduledDate || !Number.isFinite(scheduledDate.getTime()) || scheduledDate.getTime() <= Date.now() || !videoUrl)) return response({ error: 'لجدولة الحلقة، أضف رابط فيديو صالحًا وموعد نشر مستقبليًا.' }, 400);
    const record = {
      season_id: seasonId, season_number: resolvedSeasonNumber, episode_number: episodeNumber, title, summary,
      video_url: videoUrl, thumbnail_path: clean(body.thumbnail_path, 500) || null,
      duration_seconds: body.duration_seconds ? Math.max(0, Number(body.duration_seconds) || 0) : null,
      status, publish_at: status === 'published' ? new Date().toISOString() : (status === 'scheduled' ? scheduledDate!.toISOString() : null),
      display_order: Number(body.display_order) || 0, updated_at: new Date().toISOString(),
    };
    let result;
    if (UUID_RE.test(String(body.id || ''))) result = await supabase.from('episodes').update(record).eq('id', body.id).select('id').single();
    else result = await supabase.from('episodes').insert(record).select('id').single();
    if (result.error) throw result.error;
    await logAudit(admin.adminId, admin.username, 'episode.saved', 'episode', result.data.id, { title, status });
    return response({ success: true, id: result.data.id });
  }

  if (action === 'admin.saveCast') {
    const fullName = clean(body.full_name, 100);
    const status = ['draft','published','archived'].includes(String(body.status)) ? String(body.status) : 'draft';
    if (fullName.length < 2) return response({ error: 'اكتب اسم المشارك.' }, 400);
    const record = { full_name: fullName, public_name: clean(body.public_name, 100) || fullName, role: clean(body.role, 80) || 'PARTICIPANT', bio: clean(body.bio, 900), image_path: clean(body.image_path, 500) || null, season_number: Number(body.season_number) || 1, status, display_order: Number(body.display_order) || 0, updated_at: new Date().toISOString() };
    const result = UUID_RE.test(String(body.id || ''))
      ? await supabase.from('cast_members').update(record).eq('id', body.id).select('id').single()
      : await supabase.from('cast_members').insert(record).select('id').single();
    if (result.error) throw result.error;
    await logAudit(admin.adminId, admin.username, 'cast.saved', 'cast_member', result.data.id, { full_name: fullName, status });
    return response({ success: true, id: result.data.id });
  }

  if (action === 'admin.reviewApplication') {
    const status = String(body.status || '');
    if (!['reviewing','shortlisted','accepted','rejected','withdrawn'].includes(status) || !UUID_RE.test(String(body.id || ''))) return response({ error: 'حالة المراجعة غير صالحة.' }, 400);
    const { error } = await supabase.from('applications').update({ status, admin_notes: clean(body.admin_notes, 2000), reviewed_at: new Date().toISOString(), reviewed_by: admin.username }).eq('id', body.id);
    if (error) throw error;
    await logAudit(admin.adminId, admin.username, 'application.reviewed', 'application', String(body.id), { status });
    return response({ success: true });
  }

  if (action === 'admin.reviewPrivacyRequest') {
    const status = String(body.status || '');
    if (!['reviewing','completed','rejected'].includes(status) || !UUID_RE.test(String(body.id || ''))) return response({ error: 'حالة طلب الخصوصية غير صالحة.' }, 400);
    const { error } = await supabase.from('privacy_requests').update({ status, admin_notes: clean(body.admin_notes, 1200), reviewed_at: new Date().toISOString(), reviewed_by: admin.username }).eq('id', body.id);
    if (error) throw error;
    await logAudit(admin.adminId, admin.username, 'privacy_request.reviewed', 'privacy_request', String(body.id), { status });
    return response({ success: true });
  }

  if (action === 'admin.reviewStory') {
    const status = String(body.status || '');
    if (!['approved','rejected','pending'].includes(status) || !UUID_RE.test(String(body.id || ''))) return response({ error: 'حالة القصة غير صالحة.' }, 400);
    const { error } = await supabase.from('stories').update({ status, moderation_note: clean(body.moderation_note, 1000), reviewed_at: new Date().toISOString(), reviewed_by: admin.username }).eq('id', body.id);
    if (error) throw error;
    await logAudit(admin.adminId, admin.username, 'story.moderated', 'story', String(body.id), { status });
    return response({ success: true });
  }

  if (action === 'admin.savePoll') {
    const question = clean(body.question, 220);
    const description = clean(body.description, 800);
    const status = ['draft','active','closed'].includes(String(body.status)) ? String(body.status) : 'draft';
    const options = Array.isArray(body.options) ? body.options.map((item) => {
      const option = item && typeof item === 'object' && !Array.isArray(item) ? item as Record<string, unknown> : {};
      return { label: clean(option.label, 100), description: clean(option.description, 300) };
    }) : [];
    if (question.length < 6 || options.length < 2 || options.length > 6 || options.some((option) => option.label.length < 2) || new Set(options.map((option) => option.label.toLocaleLowerCase())).size !== options.length) {
      return response({ error: 'اكتب سؤالًا واضحًا وخيارين إلى ستة اختيارات بأسماء مختلفة.' }, 400);
    }
    const existingPollId = UUID_RE.test(String(body.id || '')) ? String(body.id) : null;
    const parseSchedule = (value: unknown): string | null | false => {
      if (value === null || value === undefined || value === '') return null;
      const parsed = new Date(String(value));
      return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : false;
    };
    const startsAt = parseSchedule(body.starts_at);
    const endsAt = parseSchedule(body.ends_at);
    if (startsAt === false || endsAt === false) return response({ error: 'صيغة موعد التصويت غير صحيحة.' }, 400);
    if (startsAt && endsAt && startsAt >= endsAt) return response({ error: 'موعد نهاية التصويت يجب أن يكون بعد موعد بدايته.' }, 400);
    const { data: pollId, error: pollError } = await supabase.rpc('admin_save_poll_with_options', {
      p_poll_id: existingPollId,
      p_question: question,
      p_description: description,
      p_status: status,
      p_starts_at: startsAt,
      p_ends_at: endsAt,
      p_display_results: body.display_results === true,
      p_options: options,
    });
    if (pollError) {
      if (pollError.code === '23505') return response({ error: pollError.message }, 409);
      if (pollError.code === '22023') return response({ error: pollError.message }, 400);
      if (pollError.code === 'P0002') return response({ error: pollError.message }, 404);
      throw pollError;
    }
    await logAudit(admin.adminId, admin.username, 'poll.saved', 'poll', pollId, { status, optionCount: options.length });
    return response({ success: true, id: pollId });
  }
  if (action === 'admin.saveMessage') {
    const bodyText = clean(body.body, 500);
    if (bodyText.length < 3) return response({ error: 'اكتب نص الرسالة.' }, 400);
    const record = { title: clean(body.title, 100), body: bodyText, kind: ['announcement','notice','warning'].includes(String(body.kind)) ? String(body.kind) : 'announcement', active: body.active === true, starts_at: body.starts_at || null, ends_at: body.ends_at || null, updated_at: new Date().toISOString() };
    const result = UUID_RE.test(String(body.id || ''))
      ? await supabase.from('messages').update(record).eq('id', body.id).select('id').single()
      : await supabase.from('messages').insert(record).select('id').single();
    if (result.error) throw result.error;
    await logAudit(admin.adminId, admin.username, 'message.saved', 'message', result.data.id, { active: record.active });
    return response({ success: true, id: result.data.id });
  }

  if (action === 'admin.saveLink') {
    const label = clean(body.label, 80);
    const url = validHttpsUrl(body.url, false);
    if (label.length < 2 || !url) return response({ error: 'اكتب اسم الرابط ورابط HTTPS صحيحًا.' }, 400);
    const record = { label, url, platform: clean(body.platform, 50) || 'website', active: body.active !== false, display_order: Number(body.display_order) || 0 };
    const result = UUID_RE.test(String(body.id || ''))
      ? await supabase.from('site_links').update(record).eq('id', body.id).select('id').single()
      : await supabase.from('site_links').insert(record).select('id').single();
    if (result.error) throw result.error;
    await logAudit(admin.adminId, admin.username, 'link.saved', 'site_link', result.data.id);
    return response({ success: true, id: result.data.id });
  }

  if (action === 'admin.saveSponsor') {
    const name = clean(body.name, 120);
    const websiteUrl = validHttpsUrl(body.website_url, true);
    const status = ['prospect','negotiating','active','paused','completed','archived'].includes(String(body.status)) ? String(body.status) : 'prospect';
    const contractValue = body.contract_value === '' || body.contract_value == null ? null : Number(body.contract_value);
    if (name.length < 2 || (body.website_url && !websiteUrl) || (contractValue !== null && (!Number.isFinite(contractValue) || contractValue < 0))) return response({ error: 'راجع اسم الراعي والرابط وقيمة العقد.' }, 400);
    const record = { name, display_name: clean(body.display_name, 120), website_url: websiteUrl, logo_path: clean(body.logo_path, 500) || null, contact_name: clean(body.contact_name, 120), contact_email: clean(body.contact_email, 254).toLowerCase(), package_name: clean(body.package_name, 100), contract_value: contractValue, currency: ['EGP','USD','EUR'].includes(String(body.currency)) ? String(body.currency) : 'EGP', starts_at: body.starts_at || null, ends_at: body.ends_at || null, status, notes: clean(body.notes, 2000), updated_at: new Date().toISOString() };
    const result = UUID_RE.test(String(body.id || '')) ? await supabase.from('sponsors').update(record).eq('id', body.id).select('id').single() : await supabase.from('sponsors').insert(record).select('id').single();
    if (result.error) throw result.error;
    await logAudit(admin.adminId, admin.username, 'sponsor.saved', 'sponsor', result.data.id, { status });
    return response({ success: true, id: result.data.id });
  }

  if (action === 'admin.saveSponsorPlacement') {
    const sponsorId = String(body.sponsor_id || '');
    const placementKey = String(body.placement_key || '');
    const allowedPlacements = ['homepage_hero','homepage_feature','episode_before','episode_after','footer','social_campaign'];
    const title = clean(body.title, 160);
    const targetUrl = validHttpsUrl(body.target_url, true);
    if (!UUID_RE.test(sponsorId) || !allowedPlacements.includes(placementKey) || (body.target_url && !targetUrl)) return response({ error: 'بيانات ظهور الراعي غير صالحة.' }, 400);
    const sponsorCheck = await supabase.from('sponsors').select('id,status').eq('id', sponsorId).maybeSingle();
    if (sponsorCheck.error) throw sponsorCheck.error;
    if (!sponsorCheck.data) return response({ error: 'الراعي غير موجود.' }, 404);
    const record = { sponsor_id: sponsorId, placement_key: placementKey, title, description: clean(body.description, 500), target_url: targetUrl, active: body.active === true, starts_at: body.starts_at || null, ends_at: body.ends_at || null, display_order: Number(body.display_order) || 0, updated_at: new Date().toISOString() };
    const result = UUID_RE.test(String(body.id || '')) ? await supabase.from('sponsor_placements').update(record).eq('id', body.id).select('id').single() : await supabase.from('sponsor_placements').insert(record).select('id').single();
    if (result.error) throw result.error;
    await logAudit(admin.adminId, admin.username, 'sponsor_placement.saved', 'sponsor_placement', result.data.id, { placement_key: placementKey, active: record.active });
    return response({ success: true, id: result.data.id });
  }

  if (action === 'admin.mediaUploadUrl') {
    const mime = clean(body.mimeType, 80);
    const size = Number(body.size);
    if (!IMAGE_TYPES.has(mime) || !Number.isFinite(size) || size <= 0 || size > MAX_UPLOAD_BYTES) return response({ error: 'يسمح بصور JPG وPNG وWebP حتى 8 ميجابايت.' }, 400);
    const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/png' ? 'png' : 'webp';
    const path = `uploads/${crypto.randomUUID()}.${ext}`;
    const { data, error } = await supabase.storage.from('back-to-x-media').createSignedUploadUrl(path, { upsert: false });
    if (error) throw error;
    return response({ success: true, signedUrl: data.signedUrl, token: data.token, path, publicUrl: supabase.storage.from('back-to-x-media').getPublicUrl(path).data.publicUrl, mimeType: mime, size });
  }

  if (action === 'admin.registerMedia') {
    const path = clean(body.path, 500);
    const mime = clean(body.mimeType, 80);
    const size = Number(body.size);
    if (!path.startsWith('uploads/') || !IMAGE_TYPES.has(mime) || size <= 0 || size > MAX_UPLOAD_BYTES) return response({ error: 'بيانات الملف غير صالحة.' }, 400);
    const result = await supabase.from('media_assets').insert({ title: clean(body.title, 120), object_path: path, mime_type: mime, size_bytes: size, created_by: admin.username }).select('id').single();
    if (result.error) throw result.error;
    await logAudit(admin.adminId, admin.username, 'media.uploaded', 'media_asset', result.data.id, { path, size });
    return response({ success: true, id: result.data.id, publicUrl: supabase.storage.from('back-to-x-media').getPublicUrl(path).data.publicUrl });
  }

  if (action === 'admin.delete') {
    const tableMap: Record<string, string> = { season: 'seasons', episode: 'episodes', cast: 'cast_members', story: 'stories', message: 'messages', link: 'site_links', poll: 'polls', media: 'media_assets', sponsor: 'sponsors', placement: 'sponsor_placements' };
    const entity = clean(body.entity, 30);
    const id = String(body.id || '');
    const table = tableMap[entity];
    if (!table || !UUID_RE.test(id)) return response({ error: 'العنصر المطلوب غير صالح.' }, 400);
    if (entity === 'season') {
      const episodeCount = await supabase.from('episodes').select('id', { count: 'exact', head: true }).eq('season_id', id);
      if (episodeCount.error) throw episodeCount.error;
      if ((episodeCount.count || 0) > 0) return response({ error: 'لا يمكن حذف موسم مرتبط بحلقات. انقل الحلقات إلى موسم آخر أولًا.' }, 409);
    }
    let pollOptionIds: string[] = [];
    if (entity === 'poll') {
      const voteCount = await supabase.from('audience_votes').select('id', { count: 'exact', head: true }).eq('poll_id', id);
      if (voteCount.error) throw voteCount.error;
      if ((voteCount.count || 0) > 0) return response({ error: 'هذا التصويت يحتوي على أصوات محفوظة. أغلقه بدل حذفه حتى تظل النتائج والسجلات محفوظة.' }, 409);
      const options = await supabase.from('poll_options').select('id').eq('poll_id', id);
      if (options.error) throw options.error;
      pollOptionIds = (options.data || []).map((option) => String(option.id));
    }
    if (entity === 'media') {
      const { data: mediaRow, error: mediaError } = await supabase.from('media_assets').select('object_path').eq('id', id).maybeSingle();
      if (mediaError) throw mediaError;
      if (mediaRow?.object_path) await supabase.storage.from('back-to-x-media').remove([mediaRow.object_path]);
    }
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) throw error;

    const translationTypeByEntity: Record<string, string> = {
      season: 'season',
      episode: 'episode',
      cast: 'cast_member',
      message: 'message',
      link: 'site_link',
      poll: 'poll',
      sponsor: 'sponsor',
      placement: 'sponsor_placement',
    };
    const translationType = translationTypeByEntity[entity];
    if (translationType) {
      const { error: translationDeleteError } = await supabase.from('content_translations')
        .delete().eq('entity_type', translationType).eq('entity_id', id);
      if (translationDeleteError) throw translationDeleteError;
    }
    if (entity === 'poll' && pollOptionIds.length) {
      const { error: optionTranslationsError } = await supabase.from('content_translations')
        .delete().eq('entity_type', 'poll_option').in('entity_id', pollOptionIds);
      if (optionTranslationsError) throw optionTranslationsError;
    }
    await logAudit(admin.adminId, admin.username, `${entity}.deleted`, entity, id);
    return response({ success: true });
  }

  return response({ error: 'العملية غير معروفة.' }, 400);
}


function adminConsolePage() {
  const html = "<!doctype html>\n<html lang=\"ar\" dir=\"rtl\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex,nofollow\"><meta name=\"theme-color\" content=\"#f7f0ea\"><title>BACK TO X — الإدارة</title>\n<link href=\"https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,500;0,600;1,500&family=Tajawal:wght@400;500;600;700;800&display=swap\" rel=\"stylesheet\">\n<style>\n:root{--paper:#f7f0ea;--cream:#fffaf5;--wine:#55243b;--rose:#b77c88;--ink:#30242a;--muted:#7b6c72;--line:#e8d9d2;--red:#a33b4c;--green:#426c55}\n*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:Tajawal,Arial,sans-serif}.topline{height:5px;background:linear-gradient(90deg,#e4c2bc,var(--wine),#e8d5c8)}.shell{max-width:1480px;margin:auto;padding:22px 18px 48px}.brand{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;gap:12px}.brand h1{font:500 26px 'Playfair Display',serif;letter-spacing:2px;color:var(--wine);margin:0;direction:ltr}.brand small{display:block;color:var(--muted);font-size:12px;margin-top:4px}.pill{border:1px solid var(--line);border-radius:30px;padding:7px 12px;color:var(--muted);font-size:11px}.layout{display:grid;grid-template-columns:230px minmax(0,1fr);gap:16px;align-items:start}.side{background:#302229;color:#fff;border-radius:17px;padding:13px;position:sticky;top:12px;max-height:calc(100vh - 24px);overflow:auto}.side h3{font-size:11px;color:#d6b9c1;padding:10px 9px 4px;margin:0}.side button{display:block;width:100%;border:0;background:none;color:#f6e7e9;text-align:right;padding:9px 10px;border-radius:9px;font:600 13px Tajawal;cursor:pointer}.side button.active,.side button:hover{background:#ffffff1b}.main{min-width:0}.panel{background:var(--cream);border:1px solid var(--line);border-radius:16px;padding:18px;margin-bottom:13px;box-shadow:0 12px 34px #4325340b}.section{display:none}.section.active{display:block}.heading{margin-bottom:15px}.heading h2{margin:0 0 4px;font:500 24px 'Playfair Display',serif;color:var(--wine)}.heading p,.muted{margin:0;color:var(--muted);font-size:12px;line-height:1.7}.metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px}.metric{background:#fff;border:1px solid var(--line);border-radius:12px;padding:13px}.metric span{display:block;color:var(--muted);font-size:11px}.metric strong{display:block;color:var(--wine);font:600 24px 'Playfair Display';margin-top:5px}.grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.field{margin:9px 0}.field label{display:block;font-size:12px;font-weight:700;margin-bottom:5px}.field input,.field select,.field textarea{width:100%;min-width:0;border:1px solid var(--line);border-radius:9px;background:white;padding:10px;font:500 13px Tajawal;color:var(--ink)}.field textarea{min-height:76px;resize:vertical}.check{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--muted);margin:10px 0}.check input{accent-color:var(--wine)}.btn{background:var(--wine);border:1px solid var(--wine);color:#fff;border-radius:9px;padding:9px 14px;font:700 12px Tajawal;cursor:pointer}.btn.light{background:transparent;color:var(--wine)}.btn.danger{background:transparent;border-color:#e5c4ca;color:var(--red)}.btn.small{padding:5px 8px;font-size:11px}.row,.actions{display:flex;gap:7px;flex-wrap:wrap;align-items:center}.error{min-height:17px;color:var(--red);font-size:12px}.success{color:var(--green);font-size:12px}.tablewrap{overflow:auto;margin-top:12px;border:1px solid var(--line);border-radius:11px;background:white}table{width:100%;min-width:660px;border-collapse:collapse;font-size:12px}th,td{text-align:right;padding:10px;border-bottom:1px solid var(--line);vertical-align:top;line-height:1.7}th{background:#f8f0eb;color:var(--muted);white-space:nowrap}tr:last-child td{border:0}.status{display:inline-block;border-radius:18px;background:#efe4e7;color:var(--wine);padding:3px 8px;font-size:10px}.good{background:#e6f0e9;color:var(--green)}.bad{background:#f8e7e9;color:var(--red)}.empty{text-align:center;color:var(--muted);padding:16px}.note{background:#f8efeb;border:1px solid var(--line);border-radius:10px;padding:11px;font-size:12px;color:var(--muted);line-height:1.7;margin:10px 0}.bar{height:7px;border-radius:9px;background:#eadbd7;overflow:hidden;margin:5px 0 10px}.bar i{display:block;height:100%;background:var(--rose)}.hidden{display:none!important}.preview{width:48px;height:48px;object-fit:cover;border-radius:8px}.login{max-width:430px;margin:8vh auto}.toast{position:fixed;bottom:15px;left:15px;background:#302229;color:#fff;padding:11px 15px;border-radius:10px;font-size:12px}.foot{text-align:center;color:var(--muted);font-size:11px;margin-top:18px}\n@media(max-width:950px){.layout{grid-template-columns:1fr}.side{position:static;max-height:none;display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}.side h3{grid-column:1/-1}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}\n@media(max-width:600px){.shell{padding:14px 10px}.panel{padding:13px}.side{grid-template-columns:repeat(2,minmax(0,1fr));padding:9px}.side button{font-size:12px;padding:8px}.grid2{grid-template-columns:1fr}.heading h2{font-size:21px}.brand h1{font-size:22px}.pill{display:none}}\n</style></head><body><div class=\"topline\"></div><div class=\"shell\">\n<header class=\"brand\"><div><h1>BACK TO X</h1><small>مركز إدارة البرنامج والجمهور</small></div><div class=\"row\"><span class=\"pill\">PRIVATE OPERATIONS</span><button id=\"logout\" class=\"btn light small hidden\">تسجيل الخروج</button></div></header>\n<section id=\"login\" class=\"panel login\"><div class=\"heading\"><h2>Welcome back</h2><p>سجّل الدخول إلى مركز إدارة Back to X.</p></div><form id=\"loginForm\"><div class=\"field\"><label>اسم المستخدم</label><input name=\"username\" value=\"owner\" autocomplete=\"username\" required></div><div class=\"field\"><label>كلمة المرور</label><input name=\"password\" type=\"password\" autocomplete=\"current-password\" required></div><button class=\"btn\">دخول الإدارة</button><div id=\"loginError\" class=\"error\"></div></form></section>\n<section id=\"passwordPanel\" class=\"panel login hidden\"><div class=\"heading\"><h2>تأمين الحساب</h2><p>غيّر كلمة المرور المؤقتة قبل استخدام الإدارة. الحد الأدنى 16 حرفًا.</p></div><form id=\"passwordForm\"><div class=\"field\"><label>كلمة المرور الحالية</label><input name=\"currentPassword\" type=\"password\" required></div><div class=\"field\"><label>كلمة المرور الجديدة</label><input name=\"newPassword\" type=\"password\" minlength=\"16\" required></div><button class=\"btn\">حفظ كلمة المرور</button><div id=\"passwordError\" class=\"error\"></div></form></section>\n<section id=\"app\" class=\"layout hidden\"><aside class=\"side\">\n<h3>البرنامج والمحتوى</h3>\n<button class=\"active\" data-tab=\"overview\">نظرة عامة</button><button data-tab=\"settings\">الإعدادات والهوية</button><button data-tab=\"seasons\">المواسم</button><button data-tab=\"episodes\">الحلقات</button><button data-tab=\"cast\">المشاركون</button><button data-tab=\"applications\">طلبات المشاركة</button><button data-tab=\"stories\">X Wall والقصص</button><button data-tab=\"polls\">التصويت</button><button data-tab=\"messages\">الرسائل والإعلانات</button><button data-tab=\"links\">روابط التواصل</button>\n<h3>التشغيل والنمو</h3>\n<button data-tab=\"media\">مكتبة الوسائط</button><button data-tab=\"privacy\">الخصوصية</button><button data-tab=\"sponsors\">الرعاة</button><button data-tab=\"placements\">أماكن الظهور</button><button data-tab=\"analytics\">التحليلات</button><button data-tab=\"audit\">سجل الإدارة</button>\n</aside><main class=\"main\">\n<section id=\"overview\" class=\"section active\"><div class=\"panel\"><div class=\"heading\"><h2>مساء الحكايات</h2><p>مؤشرات التشغيل الفعلية؛ لا يتم عرض أرقام تجريبية.</p></div><div id=\"metrics\" class=\"metrics\"></div><div class=\"note\">بيانات الطلبات والقصص وبيانات الحسابات خاصة ولا تظهر للزوار.</div></div><div class=\"panel\"><div class=\"heading\"><h2>آخر نشاط إداري</h2><p>آخر التغييرات المسجلة.</p></div><div id=\"overviewAudit\"></div></div></section>\n\n<section id=\"settings\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>هوية الموقع والإعدادات</h2><p>إدارة نصوص البرنامج والتحكم في استقبال المشاركات والتصويت.</p></div><form id=\"settingsForm\"><div class=\"grid2\"><div class=\"field\"><label>العنوان الرئيسي</label><input name=\"hero_title\"></div><div class=\"field\"><label>العنوان التوضيحي</label><input name=\"hero_subtitle\"></div><div class=\"field\"><label>اسم المقدم</label><input name=\"host_name\"></div><div class=\"field\"><label>صفة المقدم</label><input name=\"host_role\"></div></div><div class=\"field\"><label>وصف الواجهة</label><textarea name=\"hero_description\"></textarea></div><div class=\"field\"><label>عن البرنامج</label><textarea name=\"about_text\"></textarea></div><div class=\"grid2\"><label class=\"check\"><input type=\"checkbox\" name=\"application_open\"> استقبال طلبات المشاركة مفتوح</label><label class=\"check\"><input type=\"checkbox\" name=\"stories_open\"> استقبال القصص مفتوح</label><label class=\"check\"><input type=\"checkbox\" name=\"voting_open\"> التصويت مفتوح</label><label class=\"check\"><input type=\"checkbox\" name=\"show_vote_results\"> إظهار النتائج للجمهور</label></div><button class=\"btn\">حفظ الإعدادات</button><div id=\"settingsError\" class=\"error\"></div></form></div></section>\n\n<section id=\"seasons\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>المواسم</h2><p>إنشاء المواسم وربط الحلقات بها.</p></div><form id=\"seasonForm\"><input type=\"hidden\" name=\"id\"><div class=\"grid2\"><div class=\"field\"><label>رقم الموسم</label><input name=\"season_number\" type=\"number\" min=\"1\" max=\"100\" required></div><div class=\"field\"><label>اسم الموسم</label><input name=\"title\" required></div><div class=\"field\"><label>الحالة</label><select name=\"status\"><option value=\"draft\">مسودة</option><option value=\"published\">منشور</option><option value=\"archived\">مؤرشف</option></select></div><div class=\"field\"><label>تاريخ العرض الأول</label><input name=\"premiere_date\" type=\"date\"></div></div><div class=\"field\"><label>وصف الموسم</label><textarea name=\"description\"></textarea></div><button class=\"btn\">حفظ الموسم</button> <button type=\"button\" id=\"resetSeason\" class=\"btn light\">موسم جديد</button><div id=\"seasonError\" class=\"error\"></div></form><div class=\"tablewrap\"><table><thead><tr><th>رقم الموسم</th><th>الاسم</th><th>الحالة</th><th>تاريخ العرض</th><th>الإجراءات</th></tr></thead><tbody id=\"seasonRows\"></tbody></table></div></div></section><section id=\"episodes\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>المواسم والحلقات</h2><p>لا تنشر حلقة إلا بعد إضافة رابط فيديو حقيقي.</p></div><form id=\"episodeForm\"><input type=\"hidden\" name=\"id\"><div class=\"grid2\"><div class=\"field\"><label>عنوان الحلقة</label><input name=\"title\" required></div><div class=\"field\"><label>الحالة</label><select name=\"status\"><option value=\"draft\">مسودة</option><option value=\"published\">منشورة</option><option value=\"scheduled\">مجدولة</option><option value=\"archived\">مؤرشفة</option></select></div><div class=\"field\"><label>رقم الموسم</label><input name=\"season_number\" type=\"number\" min=\"1\" value=\"1\"></div><div class=\"field\"><label>رقم الحلقة</label><input name=\"episode_number\" type=\"number\" min=\"1\" value=\"1\"></div><div class=\"field\"><label>الموسم المرتبط</label><select name=\"season_id\" id=\"episodeSeason\"><option value=\"\">غير مرتبط بموسم</option></select></div><div class=\"field\"><label>رابط الفيديو HTTPS</label><input name=\"video_url\" type=\"url\" placeholder=\"https://\"></div><div class=\"field\"><label>رابط الصورة المصغرة</label><input name=\"thumbnail_path\" type=\"url\" placeholder=\"https://\"></div><div class=\"field\"><label>المدة بالثواني</label><input name=\"duration_seconds\" type=\"number\" min=\"0\"></div><div class=\"field\"><label>موعد النشر للحلقة المجدولة</label><input name=\"publish_at\" type=\"datetime-local\"></div><div class=\"field\"><label>ترتيب العرض</label><input name=\"display_order\" type=\"number\" value=\"0\"></div></div><div class=\"field\"><label>ملخص الحلقة</label><textarea name=\"summary\"></textarea></div><div class=\"row\"><button class=\"btn\">حفظ الحلقة</button><button type=\"button\" id=\"resetEpisode\" class=\"btn light\">حلقة جديدة</button></div><div id=\"episodeError\" class=\"error\"></div></form><div class=\"tablewrap\"><table><thead><tr><th>الموسم</th><th>الحلقة</th><th>العنوان</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody id=\"episodeRows\"></tbody></table></div></div></section>\n\n<section id=\"cast\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>المشاركون</h2><p>إدارة ملفات المشاركين وحالة ظهورهم.</p></div><form id=\"castForm\"><input type=\"hidden\" name=\"id\"><div class=\"grid2\"><div class=\"field\"><label>الاسم الكامل</label><input name=\"full_name\" required></div><div class=\"field\"><label>الاسم الظاهر للجمهور</label><input name=\"public_name\"></div><div class=\"field\"><label>الدور</label><input name=\"role\" value=\"PARTICIPANT\"></div><div class=\"field\"><label>الموسم</label><input name=\"season_number\" type=\"number\" min=\"1\" value=\"1\"></div><div class=\"field\"><label>رابط الصورة</label><input name=\"image_path\" type=\"url\"></div><div class=\"field\"><label>ترتيب العرض</label><input name=\"display_order\" type=\"number\" value=\"0\"></div><div class=\"field\"><label>الحالة</label><select name=\"status\"><option value=\"draft\">مسودة</option><option value=\"published\">منشور</option><option value=\"archived\">مؤرشف</option></select></div></div><div class=\"field\"><label>نبذة</label><textarea name=\"bio\"></textarea></div><div class=\"row\"><button class=\"btn\">حفظ المشارك</button><button type=\"button\" id=\"resetCast\" class=\"btn light\">مشارك جديد</button></div><div id=\"castError\" class=\"error\"></div></form><div class=\"tablewrap\"><table><thead><tr><th>الاسم</th><th>الدور</th><th>الموسم</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody id=\"castRows\"></tbody></table></div></div></section>\n\n<section id=\"applications\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>طلبات المشاركة</h2><p>طلبات خاصة لا تظهر إلا للمسؤول. راجع الموافقات قبل الاتصال أو التصوير.</p></div><div class=\"tablewrap\"><table><thead><tr><th>المتقدم</th><th>التواصل</th><th>العمر / المدينة</th><th>القصة</th><th>الحالة</th><th>تحديث الحالة</th></tr></thead><tbody id=\"applicationRows\"></tbody></table></div></div></section>\n\n<section id=\"stories\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>X Wall — قصص الجمهور</h2><p>كل قصة تظل مخفية حتى يوافق عليها المسؤول.</p></div><div class=\"tablewrap\"><table><thead><tr><th>الاسم</th><th>القصة</th><th>التاريخ</th><th>الحالة</th><th>مراجعة</th></tr></thead><tbody id=\"storyRows\"></tbody></table></div></div></section>\n\n<section id=\"polls\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>التصويت</h2><p>خياران إلى ستة خيارات. التصويت الذي يحتوي أصواتًا لا يمكن تغيير خياراته.</p></div><form id=\"pollForm\"><input type=\"hidden\" name=\"id\"><div class=\"field\"><label>السؤال</label><input name=\"question\" required></div><div class=\"field\"><label>الوصف</label><textarea name=\"description\"></textarea></div><div class=\"field\"><label>كل اختيار في سطر مستقل</label><textarea name=\"optionsText\" required placeholder=\"GO BACK&#10;CHOOSE NEW&#10;CHOOSE YOURSELF\"></textarea></div><div class=\"grid2\"><div class=\"field\"><label>الحالة</label><select name=\"status\"><option value=\"draft\">مسودة</option><option value=\"active\">نشط</option><option value=\"closed\">مغلق</option></select></div><label class=\"check\"><input type=\"checkbox\" name=\"display_results\"> إظهار النتائج</label><div class=\"field\"><label>يبدأ</label><input name=\"starts_at\" type=\"datetime-local\"></div><div class=\"field\"><label>ينتهي</label><input name=\"ends_at\" type=\"datetime-local\"></div></div><div class=\"row\"><button class=\"btn\">حفظ التصويت</button><button type=\"button\" id=\"resetPoll\" class=\"btn light\">تصويت جديد</button></div><div id=\"pollError\" class=\"error\"></div></form><div class=\"tablewrap\"><table><thead><tr><th>السؤال</th><th>الخيارات</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody id=\"pollRows\"></tbody></table></div></div></section>\n\n<section id=\"messages\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>الإعلانات والرسائل</h2><p>رسائل وتنبيهات مؤقتة تظهر للجمهور خلال الفترة المحددة.</p></div><form id=\"messageForm\"><input type=\"hidden\" name=\"id\"><div class=\"grid2\"><div class=\"field\"><label>العنوان</label><input name=\"title\"></div><div class=\"field\"><label>النوع</label><select name=\"kind\"><option value=\"announcement\">إعلان</option><option value=\"notice\">تنبيه</option><option value=\"warning\">تحذير</option></select></div><div class=\"field\"><label>بداية العرض</label><input name=\"starts_at\" type=\"datetime-local\"></div><div class=\"field\"><label>نهاية العرض</label><input name=\"ends_at\" type=\"datetime-local\"></div></div><div class=\"field\"><label>النص</label><textarea name=\"body\" required></textarea></div><label class=\"check\"><input type=\"checkbox\" name=\"active\"> تفعيل الرسالة</label><div class=\"row\"><button class=\"btn\">حفظ الرسالة</button><button type=\"button\" id=\"resetMessage\" class=\"btn light\">رسالة جديدة</button></div><div id=\"messageError\" class=\"error\"></div></form><div class=\"tablewrap\"><table><thead><tr><th>العنوان</th><th>النص</th><th>النوع</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody id=\"messageRows\"></tbody></table></div></div></section>\n\n<section id=\"links\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>روابط التواصل</h2><p>روابط آمنة فقط — HTTPS.</p></div><form id=\"linkForm\"><input type=\"hidden\" name=\"id\"><div class=\"grid2\"><div class=\"field\"><label>اسم الرابط</label><input name=\"label\" required></div><div class=\"field\"><label>المنصة</label><input name=\"platform\" placeholder=\"instagram / tiktok / youtube\"></div><div class=\"field\"><label>الرابط</label><input name=\"url\" type=\"url\" required placeholder=\"https://\"></div><div class=\"field\"><label>الترتيب</label><input name=\"display_order\" type=\"number\" value=\"0\"></div></div><label class=\"check\"><input type=\"checkbox\" name=\"active\" checked> نشط</label><div class=\"row\"><button class=\"btn\">حفظ الرابط</button><button type=\"button\" id=\"resetLink\" class=\"btn light\">رابط جديد</button></div><div id=\"linkError\" class=\"error\"></div></form><div class=\"tablewrap\"><table><thead><tr><th>الاسم</th><th>الرابط</th><th>المنصة</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody id=\"linkRows\"></tbody></table></div></div></section>\n\n<section id=\"media\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>مكتبة الوسائط</h2><p>رفع صور JPG وPNG وWebP حتى 8 ميجابايت. لا يتم قبول الملفات التنفيذية أو الفيديوهات هنا.</p></div><form id=\"mediaForm\"><div class=\"grid2\"><div class=\"field\"><label>اسم الصورة</label><input name=\"title\"></div><div class=\"field\"><label>الصورة</label><input name=\"file\" type=\"file\" accept=\"image/jpeg,image/png,image/webp\" required></div></div><button class=\"btn\">رفع الصورة</button><div id=\"mediaError\" class=\"error\"></div><div id=\"mediaSuccess\" class=\"success\"></div></form><div id=\"mediaGrid\" class=\"grid2\"></div></div></section>\n\n<section id=\"privacy\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>طلبات الخصوصية</h2><p>تحقق من هوية مقدم الطلب قبل تنفيذ الوصول أو التصحيح أو الحذف أو سحب الموافقة.</p></div><div class=\"tablewrap\"><table><thead><tr><th>البريد</th><th>نوع الطلب</th><th>المرجع</th><th>التفاصيل</th><th>الحالة</th><th>الإجراء</th></tr></thead><tbody id=\"privacyRows\"></tbody></table></div></div></section>\n\n<section id=\"sponsors\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>الرعاة والشركاء</h2><p>إدارة الجهات الراعية والباقات وقيمة التعاقد وحالة التفاوض.</p></div><form id=\"sponsorForm\"><input type=\"hidden\" name=\"id\"><div class=\"grid2\"><div class=\"field\"><label>اسم الراعي</label><input name=\"name\" required></div><div class=\"field\"><label>الاسم المعروض</label><input name=\"display_name\"></div><div class=\"field\"><label>الموقع الإلكتروني</label><input name=\"website_url\" type=\"url\"></div><div class=\"field\"><label>رابط الشعار</label><input name=\"logo_path\"></div><div class=\"field\"><label>مسؤول التواصل</label><input name=\"contact_name\"></div><div class=\"field\"><label>البريد الإلكتروني</label><input name=\"contact_email\" type=\"email\"></div><div class=\"field\"><label>الباقة</label><input name=\"package_name\"></div><div class=\"field\"><label>قيمة العقد</label><input name=\"contract_value\" type=\"number\" min=\"0\" step=\"0.01\"></div><div class=\"field\"><label>العملة</label><select name=\"currency\"><option>EGP</option><option>USD</option><option>EUR</option></select></div><div class=\"field\"><label>الحالة</label><select name=\"status\"><option value=\"prospect\">محتمل</option><option value=\"negotiating\">تفاوض</option><option value=\"active\">نشط</option><option value=\"paused\">متوقف</option><option value=\"completed\">مكتمل</option><option value=\"archived\">مؤرشف</option></select></div><div class=\"field\"><label>بداية العقد</label><input name=\"starts_at\" type=\"date\"></div><div class=\"field\"><label>نهاية العقد</label><input name=\"ends_at\" type=\"date\"></div></div><div class=\"field\"><label>ملاحظات داخلية</label><textarea name=\"notes\"></textarea></div><div class=\"row\"><button class=\"btn\">حفظ الراعي</button><button type=\"button\" id=\"resetSponsor\" class=\"btn light\">راعٍ جديد</button></div><div id=\"sponsorError\" class=\"error\"></div></form><div class=\"tablewrap\"><table><thead><tr><th>الراعي</th><th>الباقة</th><th>القيمة</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody id=\"sponsorRows\"></tbody></table></div></div></section>\n\n<section id=\"placements\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>أماكن ظهور الرعاة</h2><p>تحديد الموضع وفترة الظهور للراعي.</p></div><form id=\"placementForm\"><input type=\"hidden\" name=\"id\"><div class=\"grid2\"><div class=\"field\"><label>الراعي</label><select name=\"sponsor_id\" id=\"placementSponsor\" required></select></div><div class=\"field\"><label>الموضع</label><select name=\"placement_key\"><option value=\"homepage_hero\">واجهة الرئيسية</option><option value=\"homepage_feature\">مساحة مميزة</option><option value=\"episode_before\">قبل الحلقة</option><option value=\"episode_after\">بعد الحلقة</option><option value=\"footer\">تذييل الموقع</option><option value=\"social_campaign\">حملة اجتماعية</option></select></div><div class=\"field\"><label>العنوان</label><input name=\"title\" required></div><div class=\"field\"><label>رابط الوجهة</label><input name=\"target_url\" type=\"url\"></div><div class=\"field\"><label>بداية الظهور</label><input name=\"starts_at\" type=\"datetime-local\"></div><div class=\"field\"><label>نهاية الظهور</label><input name=\"ends_at\" type=\"datetime-local\"></div></div><div class=\"field\"><label>الوصف</label><textarea name=\"description\"></textarea></div><label class=\"check\"><input type=\"checkbox\" name=\"active\"> تفعيل الظهور</label><div class=\"row\"><button class=\"btn\">حفظ الموضع</button><button type=\"button\" id=\"resetPlacement\" class=\"btn light\">موضع جديد</button></div><div id=\"placementError\" class=\"error\"></div></form><div class=\"tablewrap\"><table><thead><tr><th>الراعي</th><th>الموضع</th><th>العنوان</th><th>مرات الظهور</th><th>النقرات</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody id=\"placementRows\"></tbody></table></div></div></section>\n\n<section id=\"analytics\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>تحليلات الجمهور</h2><p>إحصائيات للأحداث المجهّلة الهوية المسجلة فعليًا.</p></div><div id=\"analyticsSummary\" class=\"metrics\"></div><div class=\"grid2\"><div><h3>الأحداث حسب النوع</h3><div id=\"eventTypes\"></div></div><div><h3>أكثر الصفحات نشاطًا</h3><div id=\"eventPaths\"></div></div></div><div class=\"tablewrap\"><table><thead><tr><th>الحدث</th><th>المسار</th><th>المصدر</th><th>الوقت</th></tr></thead><tbody id=\"eventRows\"></tbody></table></div></div></section>\n\n<section id=\"audit\" class=\"section\"><div class=\"panel\"><div class=\"heading\"><h2>سجل الإدارة</h2><p>العمليات الإدارية المسجلة واسم المسؤول.</p></div><div class=\"tablewrap\"><table><thead><tr><th>العملية</th><th>النوع</th><th>المعرّف</th><th>المسؤول</th><th>التوقيت</th></tr></thead><tbody id=\"auditRows\"></tbody></table></div></div></section>\n</main></section><div id=\"toast\" class=\"toast hidden\" role=\"status\" aria-live=\"polite\"></div><div class=\"foot\">BACK TO X · PRIVATE ADMINISTRATION</div></div>\n<script>\nconst endpoint=location.pathname;let token=sessionStorage.getItem('btx-admin-token')||'',data=null;\nconst $=id=>document.getElementById(id),esc=v=>String(v==null?'':v).replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));\nconst date=v=>v?new Date(v).toLocaleString('ar-EG'):'—',localDate=v=>v?new Date(v).toISOString().slice(0,16):'';\nfunction toast(t){const el=$('toast');el.textContent=t;el.classList.remove('hidden');setTimeout(()=>el.classList.add('hidden'),3500);}\nfunction err(id,t){$(id).textContent=t||'';}\nasync function api(action,payload={}){const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(Object.assign({action},payload))});const j=await r.json().catch(()=>({error:'تعذر قراءة استجابة الخادم.'}));if(!r.ok||j.error)throw new Error(j.error||'تعذر تنفيذ العملية.');return j;}\nfunction screen(id){['login','passwordPanel','app'].forEach(x=>$(x).classList.toggle('hidden',x!==id));$('logout').classList.toggle('hidden',id!=='app');}\nfunction openTab(name){document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));document.querySelectorAll('.section').forEach(s=>s.classList.toggle('active',s.id===name));window.scrollTo({top:0,behavior:'smooth'});}\nfunction obj(form){const o=Object.fromEntries(new FormData(form).entries());form.querySelectorAll('input[type=checkbox]').forEach(i=>o[i.name]=i.checked);return o;}\nfunction setForm(id,record){const f=$(id);f.reset();Object.keys(record||{}).forEach(k=>{const x=f.elements[k];if(!x)return;if(x.type==='checkbox')x.checked=!!record[k];else if(x.type==='datetime-local')x.value=localDate(record[k]);else x.value=record[k]==null?'':record[k];});}\nfunction reset(id,defaults={}){setForm(id,defaults);if($(id).elements.id)$(id).elements.id.value='';}\nfunction metric(label,v){return '<div class=\"metric\"><span>'+esc(label)+'</span><strong>'+esc(v)+'</strong></div>';}\nfunction empty(n,t){return '<tr><td class=\"empty\" colspan=\"'+n+'\">'+esc(t)+'</td></tr>';}\nfunction status(v){const m={draft:'مسودة',published:'منشور',scheduled:'مجدول',archived:'مؤرشف',pending:'قيد المراجعة',reviewing:'تحت المراجعة',shortlisted:'قائمة مختصرة',accepted:'مقبول',rejected:'مرفوض',withdrawn:'مسحوب',approved:'موافق عليه',active:'نشط',closed:'مغلق',paused:'متوقف',prospect:'محتمل',negotiating:'تفاوض',completed:'مكتمل'};return m[v]||v||'—';}\nfunction cls(v){return ['published','approved','accepted','active','completed'].includes(v)?'good':(['rejected','archived','closed','paused'].includes(v)?'bad':'');}\nfunction buttons(kind,id){return '<div class=\"actions\"><button class=\"btn light small\" data-edit=\"'+esc(kind)+'\" data-id=\"'+esc(id)+'\">تعديل</button><button class=\"btn danger small\" data-delete=\"'+esc(kind)+'\" data-id=\"'+esc(id)+'\">حذف</button></div>';}\nfunction assetUrl(path){return 'https://zdwawtqhmfbijgmacayq.supabase.co/storage/v1/object/public/back-to-x-media/'+String(path||'').split('/').map(encodeURIComponent).join('/');}\nfunction render(){\nif(!data)return;const m=data.metrics||{},a=data.analytics||{};\n$('metrics').innerHTML=[metric('مشاهدات الصفحات · 30 يومًا',m.pageViews30d||0),metric('طلبات مشاركة معلقة',m.applicationsPending||0),metric('قصص للمراجعة',m.storiesPending||0),metric('حلقات منشورة',m.episodesPublished||0),metric('أصوات',m.votesTotal||0),metric('رعاة نشطون',m.activeSponsors||0),metric('مواضع رعاية نشطة',m.sponsorPlacementsActive||0),metric('طلبات خصوصية معلقة',m.privacyRequestsPending||0)].join('');\nconst sf=$('settingsForm');['hero_title','hero_subtitle','hero_description','about_text','host_name','host_role'].forEach(k=>sf.elements[k].value=data.settings[k]||'');['application_open','stories_open','voting_open','show_vote_results'].forEach(k=>sf.elements[k].checked=!!data.settings[k]);\n$('episodeSeason').innerHTML='<option value=\\\"\\\">غير مرتبط بموسم</option>'+(data.seasons||[]).map(s=>'<option value=\\\"'+esc(s.id)+'\\\">'+esc(s.season_number)+' — '+esc(s.title)+'</option>').join('');\n$('seasonRows').innerHTML=(data.seasons||[]).map(s=>'<tr><td>'+esc(s.season_number)+'</td><td>'+esc(s.title)+'</td><td>'+esc(status(s.status))+'</td><td>'+esc(s.premiere_date||'—')+'</td><td>'+buttons('season',s.id)+'</td></tr>').join('')||empty(5,'لا توجد مواسم.');\n$('episodeRows').innerHTML=(data.episodes||[]).map(x=>'<tr><td>'+esc(x.season_number)+'</td><td>'+esc(x.episode_number)+'</td><td>'+esc(x.title)+'</td><td><span class=\"status '+cls(x.status)+'\">'+esc(status(x.status))+'</span></td><td>'+buttons('episode',x.id)+'</td></tr>').join('')||empty(5,'لا توجد حلقات مسجلة.');\n$('castRows').innerHTML=(data.cast||[]).map(x=>'<tr><td>'+esc(x.public_name||x.full_name)+'</td><td>'+esc(x.role)+'</td><td>'+esc(x.season_number)+'</td><td><span class=\"status '+cls(x.status)+'\">'+esc(status(x.status))+'</span></td><td>'+buttons('cast',x.id)+'</td></tr>').join('')||empty(5,'لا يوجد مشاركون مسجلون.');\n$('applicationRows').innerHTML=(data.applications||[]).map(x=>'<tr><td><b>'+esc(x.name)+'</b><div class=\"muted\">'+esc(x.id)+'</div></td><td>'+esc(x.email)+'<div>'+esc(x.phone)+'</div></td><td>'+esc(x.age)+' / '+esc(x.city)+'</td><td>'+esc(x.story)+'</td><td>'+esc(status(x.status))+'</td><td><select data-app-status=\"'+esc(x.id)+'\"><option value=\"pending\">انتظار</option><option value=\"reviewing\">مراجعة</option><option value=\"shortlisted\">قائمة مختصرة</option><option value=\"accepted\">قبول</option><option value=\"rejected\">رفض</option><option value=\"withdrawn\">سحب</option></select><button class=\"btn small\" data-review=\"application\" data-id=\"'+esc(x.id)+'\">حفظ</button></td></tr>').join('')||empty(6,'لا توجد طلبات.');\n(data.applications||[]).forEach(x=>{const s=document.querySelector('[data-app-status=\"'+x.id+'\"]');if(s)s.value=x.status;});\n$('storyRows').innerHTML=(data.stories||[]).map(x=>'<tr><td>'+esc(x.is_anonymous?'مجهول':x.display_name)+'</td><td>'+esc(x.story)+'</td><td>'+esc(date(x.submitted_at))+'</td><td>'+esc(status(x.status))+'</td><td><div class=\"actions\"><button class=\"btn small\" data-review=\"story\" data-id=\"'+esc(x.id)+'\" data-state=\"approved\">موافقة</button><button class=\"btn danger small\" data-review=\"story\" data-id=\"'+esc(x.id)+'\" data-state=\"rejected\">رفض</button><button class=\"btn light small\" data-review=\"story\" data-id=\"'+esc(x.id)+'\" data-state=\"pending\">انتظار</button></div></td></tr>').join('')||empty(5,'لا توجد قصص.');\n$('pollRows').innerHTML=(data.polls||[]).map(x=>{const opts=(data.pollOptions||[]).filter(o=>o.poll_id===x.id);return '<tr><td>'+esc(x.question)+'</td><td>'+esc(opts.map(o=>o.label).join(' · '))+'</td><td>'+esc(status(x.status))+'</td><td>'+buttons('poll',x.id)+'</td></tr>';}).join('')||empty(4,'لا توجد استطلاعات.');\n$('messageRows').innerHTML=(data.messages||[]).map(x=>'<tr><td>'+esc(x.title)+'</td><td>'+esc(x.body)+'</td><td>'+esc(x.kind)+'</td><td>'+esc(x.active?'نشط':'متوقف')+'</td><td>'+buttons('message',x.id)+'</td></tr>').join('')||empty(5,'لا توجد رسائل.');\n$('linkRows').innerHTML=(data.links||[]).map(x=>'<tr><td>'+esc(x.label)+'</td><td><a href=\"'+esc(x.url)+'\" target=\"_blank\" rel=\"noopener noreferrer\">فتح</a></td><td>'+esc(x.platform)+'</td><td>'+esc(x.active?'نشط':'متوقف')+'</td><td>'+buttons('link',x.id)+'</td></tr>').join('')||empty(5,'لا توجد روابط.');\n$('mediaGrid').innerHTML=(data.media||[]).map(x=>'<div class=\"panel\"><img class=\"preview\" src=\"'+assetUrl(x.object_path)+'\" alt=\"\"><b>'+esc(x.title||'صورة')+'</b><p class=\"muted\">'+esc(x.mime_type)+' · '+esc(Math.round((x.size_bytes||0)/1024))+' KB</p><button class=\"btn light small\" data-copy=\"'+esc(assetUrl(x.object_path))+'\">نسخ الرابط</button> <button class=\"btn danger small\" data-delete=\"media\" data-id=\"'+esc(x.id)+'\">حذف</button></div>').join('')||'<div class=\"empty\">المكتبة فارغة.</div>';\n$('privacyRows').innerHTML=(data.privacyRequests||[]).map(x=>'<tr><td>'+esc(x.email)+'</td><td>'+esc(x.request_type)+'</td><td>'+esc(x.submission_reference||'—')+'</td><td>'+esc(x.details||'—')+'</td><td>'+esc(status(x.status))+'</td><td><select data-privacy-status=\"'+esc(x.id)+'\"><option value=\"reviewing\">مراجعة</option><option value=\"completed\">مكتمل بعد التحقق</option><option value=\"rejected\">مرفوض</option></select><button class=\"btn small\" data-review=\"privacy\" data-id=\"'+esc(x.id)+'\">حفظ</button></td></tr>').join('')||empty(6,'لا توجد طلبات خصوصية.');\n(data.privacyRequests||[]).forEach(x=>{const s=document.querySelector('[data-privacy-status=\"'+x.id+'\"]');if(s)s.value=x.status;});\n$('sponsorRows').innerHTML=(data.sponsors||[]).map(x=>'<tr><td>'+esc(x.display_name||x.name)+'</td><td>'+esc(x.package_name)+'</td><td>'+esc(x.contract_value==null?'—':x.contract_value)+' '+esc(x.currency)+'</td><td>'+esc(status(x.status))+'</td><td>'+buttons('sponsor',x.id)+'</td></tr>').join('')||empty(5,'لا توجد رعايات.');\n$('placementSponsor').innerHTML=(data.sponsors||[]).map(x=>'<option value=\"'+esc(x.id)+'\">'+esc(x.display_name||x.name)+'</option>').join('');\n$('placementRows').innerHTML=(data.sponsorPlacements||[]).map(x=>{const s=(data.sponsors||[]).find(y=>y.id===x.sponsor_id)||{};return '<tr><td>'+esc(s.display_name||s.name||'—')+'</td><td>'+esc(x.placement_key)+'</td><td>'+esc(x.title)+'</td><td>'+esc(x.impressions||0)+'</td><td>'+esc(x.clicks||0)+'</td><td>'+esc(x.active?'نشط':'متوقف')+'</td><td>'+buttons('placement',x.id)+'</td></tr>';}).join('')||empty(5,'لا توجد مواضع ظهور.');\n$('analyticsSummary').innerHTML=[metric('إجمالي الأحداث',a.totalEvents||0),metric('آخر 30 يومًا',a.last30Days||0),metric('مشاهدات الصفحات',m.pageViews30d||0),metric('نقرات الرعاة',(a.byType||{}).sponsor_click||0)].join('');\nconst types=a.byType||{},max=Math.max(1,...Object.values(types));$('eventTypes').innerHTML=Object.entries(types).map(([k,v])=>'<p class=\"muted\">'+esc(k)+' · '+esc(v)+'</p><div class=\"bar\"><i style=\"width:'+Math.min(100,v/max*100)+'%\"></i></div>').join('')||'<p class=\"muted\">لا توجد أحداث.</p>';\nconst paths=a.byPath||{};$('eventPaths').innerHTML=Object.entries(paths).sort((x,y)=>y[1]-x[1]).slice(0,10).map(([k,v])=>'<p class=\"muted\">'+esc(k)+' · '+esc(v)+'</p>').join('')||'<p class=\"muted\">لا توجد صفحات مسجلة.</p>';\n$('eventRows').innerHTML=(a.recent||[]).map(x=>'<tr><td>'+esc(x.event_type)+'</td><td>'+esc(x.path)+'</td><td>'+esc(x.referrer_host||'مباشر')+'</td><td>'+esc(date(x.occurred_at))+'</td></tr>').join('')||empty(4,'لا توجد أحداث.');\n$('auditRows').innerHTML=(data.audit||[]).map(x=>'<tr><td>'+esc(x.action)+'</td><td>'+esc(x.entity_type)+'</td><td>'+esc(x.entity_id||'—')+'</td><td>'+esc((x.details||{}).actor||'—')+'</td><td>'+esc(date(x.created_at))+'</td></tr>').join('')||empty(5,'لا توجد عمليات مسجلة.');\n$('overviewAudit').innerHTML=(data.audit||[]).slice(0,7).map(x=>'<p class=\"muted\">'+esc(x.action)+' · '+esc((x.details||{}).actor||'—')+' · '+esc(date(x.created_at))+'</p>').join('')||'<p class=\"muted\">لا توجد عمليات بعد.</p>';\n}\nasync function load(){data=await api('admin.dashboard');if(data.forcePasswordChange){screen('passwordPanel');return;}screen('app');render();}\nfunction dt(v){return v?new Date(v).toISOString():null;}\nfunction save(formId,action,errorId,transform){$(formId).addEventListener('submit',async e=>{e.preventDefault();err(errorId,'');try{const p=obj(e.currentTarget);if(transform)transform(p);await api(action,p);await load();toast('تم حفظ التغييرات.');}catch(x){err(errorId,x.message);}});}\nsave('settingsForm','admin.saveSettings','settingsError',p=>['application_open','stories_open','voting_open','show_vote_results'].forEach(k=>p[k]=!!p[k]));\nsave('seasonForm','admin.saveSeason','seasonError',p=>p.season_number=Number(p.season_number));\nsave('episodeForm','admin.saveEpisode','episodeError',p=>{['season_number','episode_number','duration_seconds','display_order'].forEach(k=>p[k]=p[k]===''?null:Number(p[k]));p.publish_at=dt(p.publish_at);});\nsave('castForm','admin.saveCast','castError',p=>['season_number','display_order'].forEach(k=>p[k]=Number(p[k]||0)));\nsave('messageForm','admin.saveMessage','messageError',p=>{p.active=!!p.active;p.starts_at=dt(p.starts_at);p.ends_at=dt(p.ends_at);});\nsave('linkForm','admin.saveLink','linkError',p=>{p.active=!!p.active;p.display_order=Number(p.display_order||0);});\nsave('sponsorForm','admin.saveSponsor','sponsorError',p=>p.contract_value=p.contract_value===''?null:Number(p.contract_value));\nsave('placementForm','admin.saveSponsorPlacement','placementError',p=>{p.active=!!p.active;p.display_order=Number(p.display_order||0);p.starts_at=dt(p.starts_at);p.ends_at=dt(p.ends_at);});\n$('pollForm').addEventListener('submit',async e=>{e.preventDefault();err('pollError','');try{const p=obj(e.currentTarget);p.options=String(p.optionsText||'').split(/\\r?\\n/).map(v=>v.trim()).filter(Boolean).map(label=>({label}));delete p.optionsText;p.display_results=!!p.display_results;p.starts_at=dt(p.starts_at);p.ends_at=dt(p.ends_at);await api('admin.savePoll',p);reset('pollForm',{status:'draft'});await load();toast('تم حفظ التصويت.');}catch(x){err('pollError',x.message);}});\n$('mediaForm').addEventListener('submit',async e=>{e.preventDefault();err('mediaError','');err('mediaSuccess','');try{const f=e.currentTarget,file=f.elements.file.files[0];if(!file)throw Error('اختر صورة.');if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('يسمح بـ JPG وPNG وWebP فقط.');if(file.size<1||file.size>8*1024*1024)throw Error('حجم الصورة يجب ألا يتجاوز 8 ميجابايت.');const signed=await api('admin.mediaUploadUrl',{mimeType:file.type,size:file.size});const up=await fetch(signed.signedUrl,{method:'PUT',headers:{'Content-Type':file.type,'x-upsert':'false'},body:file});if(!up.ok)throw Error('تعذر رفع الصورة إلى التخزين.');await api('admin.registerMedia',{path:signed.path,mimeType:file.type,size:file.size,title:f.elements.title.value||file.name});f.reset();await load();err('mediaSuccess','تم رفع الصورة وحفظها.');toast('تم رفع الصورة.');}catch(x){err('mediaError',x.message);}});\n$('loginForm').addEventListener('submit',async e=>{e.preventDefault();err('loginError','');try{const x=await api('admin.login',obj(e.currentTarget));token=x.token;sessionStorage.setItem('btx-admin-token',token);if(x.forcePasswordChange)screen('passwordPanel');else await load();}catch(x){err('loginError',x.message);}});\n$('passwordForm').addEventListener('submit',async e=>{e.preventDefault();err('passwordError','');try{await api('admin.changePassword',obj(e.currentTarget));e.currentTarget.reset();await load();toast('تم تغيير كلمة المرور.');}catch(x){err('passwordError',x.message);}});\n$('logout').onclick=async()=>{try{await api('admin.logout');}catch{}token='';sessionStorage.removeItem('btx-admin-token');screen('login');};\ndocument.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>openTab(b.dataset.tab));\ndocument.addEventListener('click',async e=>{\nconst copy=e.target.closest('[data-copy]');if(copy){try{await navigator.clipboard.writeText(copy.dataset.copy);toast('تم نسخ رابط الصورة.');}catch{toast('تعذر النسخ.');}return;}\nconst edit=e.target.closest('[data-edit]');if(edit){const kind=edit.dataset.edit,id=edit.dataset.id,map={season:['seasons','seasonForm'],episode:['episodes','episodeForm'],cast:['cast','castForm'],poll:['polls','pollForm'],message:['messages','messageForm'],link:['links','linkForm'],sponsor:['sponsors','sponsorForm'],placement:['sponsorPlacements','placementForm']},m=map[kind];if(!m)return;const r=(data[m[0]]||[]).find(x=>x.id===id);if(!r)return;const v=Object.assign({},r);if(kind==='poll')v.optionsText=(data.pollOptions||[]).filter(x=>x.poll_id===id).map(x=>x.label).join('\\n');setForm(m[1],v);if(kind==='poll')openTab('polls');else if(kind==='season')openTab('seasons');else openTab(kind==='placement'?'placements':kind);return;}\nconst del=e.target.closest('[data-delete]');if(del){const k=del.dataset.delete,id=del.dataset.id;if(!confirm('تأكيد حذف هذا العنصر؟'))return;try{await api('admin.delete',{entity:k,id});await load();toast('تم الحذف.');}catch(x){toast(x.message);}return;}\nconst review=e.target.closest('[data-review]');if(review){const kind=review.dataset.review,id=review.dataset.id;try{if(kind==='story')await api('admin.reviewStory',{id,status:review.dataset.state,moderation_note:''});if(kind==='application'){const s=document.querySelector('[data-app-status=\"'+id+'\"]');await api('admin.reviewApplication',{id,status:s?s.value:'pending',admin_notes:''});}if(kind==='privacy'){const s=document.querySelector('[data-privacy-status=\"'+id+'\"]');await api('admin.reviewPrivacyRequest',{id,status:s?s.value:'reviewing',admin_notes:''});}await load();toast('تم تحديث الحالة.');}catch(x){toast(x.message);}}\n});\n$('resetSeason').onclick=()=>reset('seasonForm',{status:'draft'});\n$('resetEpisode').onclick=()=>reset('episodeForm',{season_number:1,episode_number:1,status:'draft',display_order:0});\n$('resetCast').onclick=()=>reset('castForm',{season_number:1,status:'draft',role:'PARTICIPANT',display_order:0});\n$('resetPoll').onclick=()=>reset('pollForm',{status:'draft'});\n$('resetMessage').onclick=()=>reset('messageForm',{kind:'announcement'});\n$('resetLink').onclick=()=>reset('linkForm',{platform:'website',active:true,display_order:0});\n$('resetSponsor').onclick=()=>reset('sponsorForm',{currency:'EGP',status:'prospect'});\n$('resetPlacement').onclick=()=>reset('placementForm',{placement_key:'homepage_feature'});\ndocument.getElementById('episodeSeason').addEventListener('change',function(){const season=(data.seasons||[]).find(x=>x.id===this.value);if(season)$('episodeForm').elements.season_number.value=season.season_number;});\nif(token)load().catch(()=>{token='';sessionStorage.removeItem('btx-admin-token');screen('login');});else screen('login');\n</script></body></html>";
  return new Response(html.replace('<span class="pill">PRIVATE OPERATIONS</span>', '<a class="pill" href="?action=translation-console" style="text-decoration:none">مركز الترجمة</a><span class="pill">PRIVATE OPERATIONS</span>'), { headers: { ...corsHeaders, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'unsafe-inline'; img-src 'self' https://zdwawtqhmfbijgmacayq.supabase.co data:; connect-src 'self' https://zdwawtqhmfbijgmacayq.supabase.co; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" } });
}

function adminTranslationPage() {
  const html = "<!doctype html>\n<html lang=\"ar\" dir=\"rtl\">\n<head>\n<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<meta name=\"robots\" content=\"noindex,nofollow\"><meta name=\"referrer\" content=\"no-referrer\">\n<meta name=\"theme-color\" content=\"#f7f0ea\"><title>BACK TO X — مركز الترجمة</title>\n<style>\n:root{--paper:#f7f0ea;--cream:#fffaf5;--wine:#55243b;--rose:#b77c88;--ink:#30242a;--muted:#7b6c72;--line:#e8d9d2;--red:#a33b4c;--green:#426c55}\n*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:Tajawal,Arial,sans-serif}.topline{height:5px;background:linear-gradient(90deg,#e4c2bc,var(--wine),#e8d5c8)}\n.shell{max-width:1120px;margin:auto;padding:22px 16px 48px}.brand{display:flex;justify-content:space-between;align-items:center;gap:14px;margin-bottom:18px}.brand h1{font:500 26px Georgia,serif;letter-spacing:2px;color:var(--wine);direction:ltr;margin:0}.brand small{display:block;color:var(--muted);font-size:12px;margin-top:5px}.panel{background:var(--cream);border:1px solid var(--line);border-radius:16px;padding:20px;margin-bottom:14px;box-shadow:0 12px 34px #4325340b}.login{max-width:460px;margin:9vh auto}.heading h2{font:500 24px Georgia,serif;color:var(--wine);margin:0 0 5px}.heading p,.muted{color:var(--muted);font-size:12px;line-height:1.7;margin:0}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.field{margin:11px 0}.field label{display:block;font-size:12px;font-weight:700;margin-bottom:5px}.field input,.field select,.field textarea{width:100%;min-width:0;border:1px solid var(--line);border-radius:9px;background:#fff;padding:11px;font:500 13px Tajawal;color:var(--ink)}.field textarea{min-height:145px;resize:vertical;line-height:1.8}.btn{background:var(--wine);border:1px solid var(--wine);color:#fff;border-radius:9px;padding:10px 15px;font:700 12px Tajawal;cursor:pointer}.btn.light{background:transparent;color:var(--wine)}.error{min-height:18px;color:var(--red);font-size:12px}.success{min-height:18px;color:var(--green);font-size:12px}.hidden{display:none!important}.row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.pill{border:1px solid var(--line);border-radius:30px;padding:7px 12px;color:var(--muted);font-size:11px;text-decoration:none}.toolbar{display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:12px}.tablewrap{overflow:auto;border:1px solid var(--line);border-radius:11px;background:white;margin-top:14px}table{width:100%;min-width:650px;border-collapse:collapse;font-size:12px}th,td{text-align:right;padding:10px;border-bottom:1px solid var(--line);vertical-align:top;line-height:1.7}th{background:#f8f0eb;color:var(--muted);white-space:nowrap}tr:last-child td{border:0}.empty{text-align:center;color:var(--muted);padding:18px}.note{background:#f8efeb;border:1px solid var(--line);border-radius:10px;padding:12px;color:var(--muted);font-size:12px;line-height:1.8;margin:12px 0}.foot{text-align:center;color:var(--muted);font-size:11px;margin-top:18px}\n@media(max-width:650px){.shell{padding:14px 10px}.panel{padding:14px}.grid{grid-template-columns:1fr}.brand h1{font-size:21px}.toolbar{align-items:flex-start;flex-direction:column}}\n</style>\n</head>\n<body><div class=\"topline\"></div><main class=\"shell\">\n<header class=\"brand\"><div><h1>BACK TO X</h1><small>مركز ترجمة محتوى البرنامج</small></div><div class=\"row\"><a class=\"pill\" href=\"?action=admin-console\">العودة إلى لوحة الإدارة</a><button id=\"logout\" class=\"btn light hidden\" type=\"button\">تسجيل الخروج</button></div></header>\n<section id=\"login\" class=\"panel login\">\n  <div class=\"heading\"><h2>تسجيل دخول الإدارة</h2><p>استخدم حساب الإدارة الحالي. لا يتم إنشاء حساب إداري جديد من هذه الصفحة.</p></div>\n  <form id=\"loginForm\">\n    <div class=\"field\"><label>اسم المستخدم</label><input name=\"username\" value=\"owner\" autocomplete=\"username\" required></div>\n    <div class=\"field\"><label>كلمة المرور</label><input name=\"password\" type=\"password\" autocomplete=\"current-password\" required></div>\n    <button class=\"btn\" type=\"submit\">دخول</button><div id=\"loginError\" class=\"error\"></div>\n  </form>\n</section>\n<section id=\"passwordPanel\" class=\"panel login hidden\">\n  <div class=\"heading\"><h2>تأمين الحساب</h2><p>يجب تغيير كلمة المرور المؤقتة قبل إدارة الترجمات.</p></div>\n  <form id=\"passwordForm\">\n    <div class=\"field\"><label>كلمة المرور الحالية</label><input name=\"currentPassword\" type=\"password\" required></div>\n    <div class=\"field\"><label>كلمة المرور الجديدة</label><input name=\"newPassword\" type=\"password\" minlength=\"16\" required></div>\n    <button class=\"btn\" type=\"submit\">حفظ كلمة المرور</button><div id=\"passwordError\" class=\"error\"></div>\n  </form>\n</section>\n<section id=\"app\" class=\"hidden\">\n  <div class=\"panel\">\n    <div class=\"toolbar\"><div class=\"heading\"><h2>إدارة الترجمة</h2><p>أضف النص العربي والإنجليزي يدويًا لكل عنصر منشور أو قيد الإعداد.</p></div><span id=\"translationCount\" class=\"pill\">—</span></div>\n    <div class=\"note\">النص الأصلي يبقى محفوظًا كما أدخله المشرف. الترجمة اختيارية؛ عند غيابها تعرض المنصة النص الأصلي. لا تتم ترجمة حكايات الجمهور أو طلبات المشاركة تلقائيًا.</div>\n    <form id=\"translationForm\">\n      <div class=\"grid\">\n        <div class=\"field\"><label for=\"entityType\">نوع المحتوى</label><select id=\"entityType\" name=\"entity_type\"></select></div>\n        <div class=\"field\"><label for=\"entityId\">عنصر المحتوى</label><select id=\"entityId\" name=\"entity_id\"></select></div>\n        <div class=\"field\"><label for=\"fieldKey\">الحقل</label><select id=\"fieldKey\" name=\"field_key\"></select></div>\n        <div class=\"field\"><label for=\"locale\">لغة الترجمة</label><select id=\"locale\" name=\"locale\"><option value=\"ar\">العربية</option><option value=\"en\">English</option></select></div>\n      </div>\n      <div class=\"field\"><label for=\"translatedValue\">النص المترجم</label><textarea id=\"translatedValue\" name=\"translated_value\" maxlength=\"10000\" placeholder=\"اكتب الترجمة المعتمدة هنا\"></textarea></div>\n      <div class=\"row\"><button class=\"btn\" type=\"submit\">حفظ الترجمة</button><button id=\"clearTranslation\" class=\"btn light\" type=\"button\">مسح ترجمة هذا الحقل</button></div>\n      <div id=\"translationStatus\" class=\"success\" aria-live=\"polite\"></div>\n    </form>\n  </div>\n  <div class=\"panel\">\n    <div class=\"heading\"><h2>الترجمات المحفوظة</h2><p>يمكن اختيار أي سطر من القائمة لإكمال تعديله في النموذج.</p></div>\n    <div class=\"tablewrap\"><table><thead><tr><th>نوع المحتوى</th><th>معرّف العنصر</th><th>الحقل</th><th>اللغة</th><th>النص</th></tr></thead><tbody id=\"translationRows\"></tbody></table></div>\n  </div>\n</section>\n<footer class=\"foot\">BACK TO X · CONTENT LOCALIZATION</footer>\n</main>\n<script>\nconst endpoint=location.pathname;\nlet token=sessionStorage.getItem('btx-admin-token')||'',data=null;\nconst $=id=>document.getElementById(id);\nconst esc=value=>String(value??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));\nconst typeLabels={site_settings:'إعدادات المنصة',season:'موسم',episode:'حلقة',cast_member:'مشارك',poll:'تصويت',poll_option:'اختيار تصويت',message:'رسالة',site_link:'رابط',sponsor:'راعٍ',sponsor_placement:'موضع رعاية'};\nconst fieldLabels={\n site_settings:{hero_title:'عنوان الواجهة',hero_subtitle:'العنوان الفرعي',hero_description:'وصف الواجهة',about_text:'نبذة البرنامج',host_name:'اسم المقدم',host_role:'صفة المقدم'},\n season:{title:'عنوان الموسم',description:'وصف الموسم'},\n episode:{title:'عنوان الحلقة',summary:'ملخص الحلقة'},\n cast_member:{public_name:'الاسم الظاهر',role:'الدور',bio:'نبذة المشارك'},\n poll:{question:'سؤال التصويت',description:'وصف التصويت'},\n poll_option:{label:'نص الاختيار',description:'وصف الاختيار'},\n message:{title:'عنوان الرسالة',body:'نص الرسالة'},\n site_link:{label:'اسم الرابط'},\n sponsor:{display_name:'اسم الراعي الظاهر'},\n sponsor_placement:{title:'عنوان موضع الرعاية',description:'وصف موضع الرعاية'}\n};\nfunction screen(id){['login','passwordPanel','app'].forEach(name=>$(name).classList.toggle('hidden',name!==id));$('logout').classList.toggle('hidden',id!=='app');}\nfunction status(message,isError=false){$('translationStatus').textContent=message||'';$('translationStatus').style.color=isError?'var(--red)':'var(--green)';}\nasync function api(action,payload={}){\n const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({action,...payload})});\n const result=await response.json().catch(()=>({error:'تعذر قراءة استجابة الخادم.'}));\n if(!response.ok||result.error)throw new Error(result.error||'تعذر تنفيذ العملية.');\n return result;\n}\nfunction recordsFor(type){\n if(type==='site_settings')return data&&data.settings?[{id:'true',label:'إعدادات المنصة'}]:[];\n const rows={\n  season:data?.seasons||[],episode:data?.episodes||[],cast_member:data?.cast||[],\n  poll:data?.polls||[],poll_option:data?.pollOptions||[],message:data?.messages||[],\n  site_link:data?.links||[],sponsor:data?.sponsors||[],sponsor_placement:data?.sponsorPlacements||[]\n }[type]||[];\n return rows.map(record=>{\n  let label=record.title||record.question||record.public_name||record.full_name||record.display_name||record.label||record.body||record.name||record.id;\n  if(type==='episode')label='م'+(record.season_number||1)+' · ح'+(record.episode_number||1)+' — '+(record.title||'');\n  if(type==='poll_option')label=(record.label||'')+' · '+String(record.id||'');\n  return {id:record.id,label:String(label||record.id)};\n });\n}\nfunction renderSelectors(){\n const type=$('entityType').value||'site_settings';\n const oldId=$('entityId').value,oldField=$('fieldKey').value;\n const records=recordsFor(type);\n $('entityId').innerHTML=records.map(record=>'<option value=\"'+esc(record.id)+'\">'+esc(record.label)+'</option>').join('');\n if(records.some(record=>String(record.id)===oldId))$('entityId').value=oldId;\n const fields=fieldLabels[type]||{};\n $('fieldKey').innerHTML=Object.entries(fields).map(([key,label])=>'<option value=\"'+esc(key)+'\">'+esc(label)+'</option>').join('');\n if(Object.prototype.hasOwnProperty.call(fields,oldField))$('fieldKey').value=oldField;\n $('entityId').disabled=records.length===0;\n $('fieldKey').disabled=Object.keys(fields).length===0;\n loadCurrentTranslation();\n}\nfunction loadCurrentTranslation(){\n if(!data)return;\n const type=$('entityType').value,id=$('entityId').value,field=$('fieldKey').value,locale=$('locale').value;\n const found=(data.translations||[]).find(row=>row.entity_type===type&&row.entity_id===id&&row.field_key===field&&row.locale===locale);\n $('translatedValue').value=found?.translated_value||'';\n}\nfunction renderRows(){\n const rows=data?.translations||[];\n $('translationCount').textContent=rows.length+' ترجمة';\n $('translationRows').innerHTML=rows.map(row=>'<tr data-select-translation=\"1\" data-type=\"'+esc(row.entity_type)+'\" data-id=\"'+esc(row.entity_id)+'\" data-field=\"'+esc(row.field_key)+'\" data-locale=\"'+esc(row.locale)+'\"><td>'+esc(typeLabels[row.entity_type]||row.entity_type)+'</td><td>'+esc(row.entity_id)+'</td><td>'+esc(fieldLabels[row.entity_type]?.[row.field_key]||row.field_key)+'</td><td>'+esc(row.locale==='ar'?'العربية':'English')+'</td><td>'+esc(row.translated_value)+'</td></tr>').join('')||'<tr><td colspan=\"5\" class=\"empty\">لا توجد ترجمات محفوظة حتى الآن.</td></tr>';\n}\nfunction render(){\n if(!data)return;\n $('entityType').innerHTML=Object.entries(typeLabels).map(([key,label])=>'<option value=\"'+key+'\">'+label+'</option>').join('');\n renderSelectors();renderRows();\n}\nasync function load(){\n const result=await api('admin.dashboard');\n if(result.forcePasswordChange){screen('passwordPanel');return;}\n data=result;screen('app');render();\n}\n$('loginForm').addEventListener('submit',async event=>{\n event.preventDefault();$('loginError').textContent='';\n try{const values=Object.fromEntries(new FormData(event.currentTarget).entries());const result=await api('admin.login',values);token=result.token;sessionStorage.setItem('btx-admin-token',token);await load();}\n catch(error){$('loginError').textContent=error.message;}\n});\n$('passwordForm').addEventListener('submit',async event=>{\n event.preventDefault();$('passwordError').textContent='';\n try{const values=Object.fromEntries(new FormData(event.currentTarget).entries());await api('admin.changePassword',values);event.currentTarget.reset();await load();}\n catch(error){$('passwordError').textContent=error.message;}\n});\n$('entityType').addEventListener('change',renderSelectors);\n['entityId','fieldKey','locale'].forEach(id=>$(id).addEventListener('change',loadCurrentTranslation));\n$('translationForm').addEventListener('submit',async event=>{\n event.preventDefault();status('');\n const selection={entity_type:$('entityType').value,entity_id:$('entityId').value,field_key:$('fieldKey').value,locale:$('locale').value};\n try{\n  await api('admin.saveTranslation',{...selection,translated_value:$('translatedValue').value});\n  await load();\n  $('entityType').value=selection.entity_type;renderSelectors();\n  $('entityId').value=selection.entity_id;$('fieldKey').value=selection.field_key;$('locale').value=selection.locale;\n  loadCurrentTranslation();status('تم حفظ الترجمة.');\n }catch(error){status(error.message,true);}\n});\n$('clearTranslation').addEventListener('click',()=>{$('translatedValue').value='';status('سيتم حذف الترجمة عند الضغط على حفظ.');});\n$('translationRows').addEventListener('click',event=>{\n const row=event.target.closest('[data-select-translation]');if(!row)return;\n $('entityType').value=row.dataset.type;renderSelectors();\n $('entityId').value=row.dataset.id;$('fieldKey').value=row.dataset.field;$('locale').value=row.dataset.locale;\n loadCurrentTranslation();window.scrollTo({top:0,behavior:'smooth'});\n});\n$('logout').addEventListener('click',async()=>{\n try{await api('admin.logout');}catch{}\n token='';sessionStorage.removeItem('btx-admin-token');screen('login');\n});\nif(token)load().catch(error=>{token='';sessionStorage.removeItem('btx-admin-token');screen('login');$('loginError').textContent=error.message;});else screen('login');\n</script>\n</body></html>";
  return new Response(html, { headers: { ...corsHeaders, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self' https://zdwawtqhmfbijgmacayq.supabase.co; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" } });
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return response({ error: 'Backend configuration is incomplete.' }, 500);
    const url = new URL(request.url);
    if (request.method === 'GET' && url.searchParams.get('action') === 'admin-console') return adminConsolePage();
    if (request.method === 'GET' && url.searchParams.get('action') === 'translation-console') return adminTranslationPage();
    if (request.method === 'GET' && (url.searchParams.get('action') || 'home') === 'home') return await publicHome(request);
    if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405);
    const contentLength = Number(request.headers.get('content-length') || 0);
    if (contentLength > 32_000) return response({ error: 'الطلب أكبر من الحجم المسموح.' }, 413);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return response({ error: 'بيانات الطلب غير صالحة.' }, 400);
    const action = clean(body.action, 80);

    if (action === 'admin.login') return await adminLogin(request, body);
    if (action === 'public.application') return await submitApplication(request, body);
    if (action === 'public.story') return await submitStory(request, body);
    if (action === 'public.privacyRequest') return await submitPrivacyRequest(request, body);
    if (action === 'public.vote') return await submitVote(request, body);
    if (action === 'public.trackEvent') return await trackPublicEvent(request, body);

    if (!action.startsWith('admin.')) return response({ error: 'العملية غير معروفة.' }, 400);
    const admin = await requireAdmin(request);
    if (!admin) return response({ error: 'انتهت جلسة الإدارة. سجّل الدخول مرة أخرى.' }, 401);
    if (admin.mustChangePassword && action !== 'admin.changePassword' && action !== 'admin.logout') {
      if (action === 'admin.dashboard') return await adminDashboard(admin);
      return response({ error: 'يجب تغيير كلمة المرور المؤقتة قبل استخدام لوحة الإدارة.' }, 403);
    }
    return await adminAction(request, body, admin);
  } catch (error) {
    console.error('Back to X API error:', error);
    return response({ error: 'حدث خطأ غير متوقع. حاول مرة أخرى.' }, 500);
  }
});
