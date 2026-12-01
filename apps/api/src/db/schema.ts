import { sql } from 'drizzle-orm'
import {
  boolean,
  date,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

const id = () =>
  uuid('id').primaryKey().default(sql`gen_random_uuid()`)
const createdAt = () =>
  timestamp('created_at', { withTimezone: true }).notNull().defaultNow()

// ---------- USERS ----------
/**
 * Nalozi — sopstveni auth (bez Supabase-a). Email je uvek lowercase.
 * Lozinka: argon2id hash preko `Bun.password`.
 */
export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    emailUnique: uniqueIndex('users_email_unique').on(t.email),
  }),
)

/** Jednokratni tokeni za reset lozinke. Čuva se samo SHA-256 hash tokena. */
export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: createdAt(),
})

export const profiles = pgTable('profiles', {
  id: uuid('id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  fullName: text('full_name'),
  avatarUrl: text('avatar_url'),
  role: text('role').notNull().default('student'),
  nativeLanguage: text('native_language'),
  targetLevel: text('target_level'),
  goal: text('goal'),
  timezone: text('timezone'),
  createdAt: createdAt(),
})

// ---------- SUBSCRIPTIONS ----------
export const plans = pgTable('plans', {
  id: id(),
  name: text('name').notNull(),
  priceCents: integer('price_cents').notNull(),
  currency: text('currency').notNull().default('EUR'),
  interval: text('interval').notNull().default('month'),
  features: jsonb('features'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
})

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id').notNull().references(() => plans.id),
    status: text('status').notNull(),
    currentPeriodStart: timestamp('current_period_start', { withTimezone: true }).notNull(),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }).notNull(),
    trialEnd: timestamp('trial_end', { withTimezone: true }),
    canceledAt: timestamp('canceled_at', { withTimezone: true }),
    provider: text('provider'),
    providerSubscriptionId: text('provider_subscription_id'),
    createdAt: createdAt(),
  },
  (t) => ({
    userStatusIdx: uniqueIndex('subscriptions_user_status_idx').on(t.userId, t.status),
  }),
)

export const payments = pgTable('payments', {
  id: id(),
  subscriptionId: uuid('subscription_id').notNull().references(() => subscriptions.id),
  userId: uuid('user_id').notNull().references(() => profiles.id),
  amountCents: integer('amount_cents').notNull(),
  currency: text('currency').notNull(),
  status: text('status').notNull(),
  providerPaymentId: text('provider_payment_id'),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  createdAt: createdAt(),
})

// ---------- COURSES ----------
export const courses = pgTable('courses', {
  id: id(),
  title: text('title').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description'),
  level: text('level'),
  language: text('language'),
  thumbnailUrl: text('thumbnail_url'),
  status: text('status').notNull().default('draft'),
  position: integer('position').notNull().default(0),
  createdAt: createdAt(),
})

export const modules = pgTable('modules', {
  id: id(),
  courseId: uuid('course_id').notNull().references(() => courses.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  position: integer('position').notNull().default(0),
  createdAt: createdAt(),
})

export const lessons = pgTable('lessons', {
  id: id(),
  moduleId: uuid('module_id').notNull().references(() => modules.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  type: text('type').notNull(),
  position: integer('position').notNull().default(0),
  status: text('status').notNull().default('draft'),
  content: jsonb('content'),
  videoId: text('video_id'),
  videoReady: boolean('video_ready').notNull().default(false),
  durationSeconds: integer('duration_seconds'),
  /**
   * Redosled blokova sadržaja unutar lekcije.
   * Niz tipova: ['video', 'text', 'exercises', 'audio'] u željenom redosledu.
   * Ako je null/empty, koristi se default redosled (video → text → exercises).
   */
  contentOrder: jsonb('content_order').$type<Array<'video' | 'text' | 'exercises' | 'audio'>>(),
  /** Audio URL za lesson-level audio blok (dijalog, slušanje). Bunny Storage CDN. */
  audioUrl: text('audio_url'),
  /** Naziv audio bloka koji student vidi (npr. "Dijalog u kafiću"). Opciono. */
  audioTitle: text('audio_title'),
  /** Transkript videa (Whisper) — čist tekst, koristi se za AI tutor kontekst. */
  transcript: text('transcript'),
  createdAt: createdAt(),
})

export const lessonProgress = pgTable(
  'lesson_progress',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
    lessonId: uuid('lesson_id').notNull().references(() => lessons.id, { onDelete: 'cascade' }),
    completed: boolean('completed').notNull().default(false),
    progressSeconds: integer('progress_seconds').notNull().default(0),
    lastViewedAt: timestamp('last_viewed_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => ({
    userLessonUnique: uniqueIndex('lesson_progress_user_lesson_unique').on(t.userId, t.lessonId),
  }),
)

// ---------- EXERCISES ----------
export const exercises = pgTable('exercises', {
  id: id(),
  lessonId: uuid('lesson_id').references(() => lessons.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  type: text('type').notNull(),
  payload: jsonb('payload').notNull(),
  position: integer('position').notNull().default(0),
  status: text('status').notNull().default('draft'),
  /** Audio URL koji se pušta iznad pitanja ("Slušaj pa odgovori" vežbe). Bunny Storage CDN. */
  audioUrl: text('audio_url'),
  /** Naziv audia uz vežbu koji student vidi (npr. "Slušaj dijalog"). Opciono. */
  audioTitle: text('audio_title'),
  createdAt: createdAt(),
})

export const exerciseAttempts = pgTable('exercise_attempts', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  exerciseId: uuid('exercise_id').notNull().references(() => exercises.id, { onDelete: 'cascade' }),
  answers: jsonb('answers').notNull(),
  score: numeric('score'),
  isCorrect: boolean('is_correct'),
  attemptNumber: integer('attempt_number').notNull().default(1),
  createdAt: createdAt(),
})

// ---------- CONVERSATIONS ----------
export const teachers = pgTable('teachers', {
  id: id(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  bio: text('bio'),
  languages: text('languages').array(),
  isActive: boolean('is_active').notNull().default(true),
  googleRefreshToken: text('google_refresh_token'),
  /** Radno vreme po danu u nedelji (0=Ned..6=Sub) → lista opsega { start, end } "HH:MM". */
  availabilityRules: jsonb('availability_rules').$type<Record<string, Array<{ start: string; end: string }>>>(),
  /** Trajanje časa u minutima (default 45). */
  slotMinutes: integer('slot_minutes').notNull().default(45),
  createdAt: createdAt(),
})

export const availabilitySlots = pgTable('availability_slots', {
  id: id(),
  teacherId: uuid('teacher_id').notNull().references(() => teachers.id, { onDelete: 'cascade' }),
  startAt: timestamp('start_at', { withTimezone: true }).notNull(),
  endAt: timestamp('end_at', { withTimezone: true }).notNull(),
  status: text('status').notNull().default('open'),
  createdAt: createdAt(),
})

export const bookings = pgTable('bookings', {
  id: id(),
  slotId: uuid('slot_id').notNull().references(() => availabilitySlots.id),
  studentId: uuid('student_id').notNull().references(() => profiles.id),
  teacherId: uuid('teacher_id').notNull().references(() => teachers.id),
  status: text('status').notNull().default('confirmed'),
  googleEventId: text('google_event_id'),
  /** Zoom join URL (upisan i u kalendar event). */
  meetLink: text('meet_link'),
  /** Zoom meeting id — za otkazivanje/brisanje sastanka. */
  zoomMeetingId: text('zoom_meeting_id'),
  canceledAt: timestamp('canceled_at', { withTimezone: true }),
  createdAt: createdAt(),
})

// ---------- SOCIAL ----------
export const comments = pgTable('comments', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  lessonId: uuid('lesson_id').references(() => lessons.id, { onDelete: 'cascade' }),
  courseId: uuid('course_id').references(() => courses.id, { onDelete: 'cascade' }),
  parentId: uuid('parent_id'),
  body: text('body').notNull(),
  status: text('status').notNull().default('visible'),
  createdAt: createdAt(),
})

export const ratings = pgTable(
  'ratings',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id').notNull().references(() => courses.id, { onDelete: 'cascade' }),
    rating: integer('rating').notNull(),
    reviewText: text('review_text'),
    status: text('status').notNull().default('visible'),
    createdAt: createdAt(),
  },
  (t) => ({
    userCourseUnique: uniqueIndex('ratings_user_course_unique').on(t.userId, t.courseId),
  }),
)

export const moderationFlags = pgTable('moderation_flags', {
  id: id(),
  targetType: text('target_type').notNull(),
  targetId: uuid('target_id').notNull(),
  reporterId: uuid('reporter_id').notNull().references(() => profiles.id),
  reason: text('reason'),
  status: text('status').notNull().default('open'),
  createdAt: createdAt(),
})

// ---------- AI ----------
export const aiConversations = pgTable('ai_conversations', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  lessonId: uuid('lesson_id').references(() => lessons.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
})

// ---------- ACTIVE SESSIONS (anti password-sharing) ----------
// Prati aktivne Supabase sesije po korisniku. Limit uređaja (MAX_ACTIVE_SESSIONS):
// nova sesija preko limita → najstarija se `revoked=true` → izbačena na sledećem zahtevu.
export const userSessions = pgTable(
  'user_sessions',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
    /** `sid` claim iz našeg JWT-a — nov po svakom loginu. */
    sessionId: text('session_id').notNull(),
    /** Kratak opis uređaja (user-agent sažetak) za prikaz. */
    deviceInfo: text('device_info'),
    revoked: boolean('revoked').notNull().default(false),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => ({
    sessionUnique: uniqueIndex('user_sessions_session_id_unique').on(t.sessionId),
  }),
)

export const aiMessages = pgTable('ai_messages', {
  id: id(),
  conversationId: uuid('conversation_id').notNull().references(() => aiConversations.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  content: text('content').notNull(),
  tokensIn: integer('tokens_in').notNull().default(0),
  tokensOut: integer('tokens_out').notNull().default(0),
  createdAt: createdAt(),
})

// ---------- STUDENT NOTES & BOOKMARKS ----------
export const lessonNotes = pgTable(
  'lesson_notes',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
    lessonId: uuid('lesson_id').notNull().references(() => lessons.id, { onDelete: 'cascade' }),
    body: text('body').notNull().default(''),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => ({
    userLessonUnique: uniqueIndex('lesson_notes_user_lesson_unique').on(t.userId, t.lessonId),
  }),
)

export const vocabularyBookmarks = pgTable('vocabulary_bookmarks', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  lessonId: uuid('lesson_id').references(() => lessons.id, { onDelete: 'set null' }),
  word: text('word').notNull(),
  translation: text('translation'),
  note: text('note'),
  createdAt: createdAt(),
})

export const aiUsage = pgTable(
  'ai_usage',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
    period: date('period').notNull(),
    messageCount: integer('message_count').notNull().default(0),
    tokensUsed: integer('tokens_used').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => ({
    userPeriodUnique: uniqueIndex('ai_usage_user_period_unique').on(t.userId, t.period),
  }),
)
