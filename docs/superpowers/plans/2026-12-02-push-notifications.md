# Phone Notifications (Web Push) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Send every in-site notification to the owner's phones with Web Push, run a deadline sweep every hour, and fix the empty cache the offline feature creates.

**Architecture:**
- A service (`src/lib/services/push.ts`) keeps the subscriptions and the VAPID keys, and sends with `web-push`.
- `createOnce` in `notifications.ts` hands each new row to it.
- Housekeeping runs the deadline check for all active users every hour.
- The service worker gains `push` and `notificationclick` handlers only.
- A client card in Settings and on Home subscribes and unsubscribes.

**Tech Stack:** Next.js, Prisma 7 + SQLite, `web-push`, next-intl, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-02-push-notifications-design.md`

## Global Constraints

- `public/sw.js` never gets a `fetch` listener.
- No personal email in the VAPID subject: use `APP_URL` if it starts with `https:`, else `mailto:push@study-hub.invalid`.
- A push failure never throws into the caller that created the notification.
- Status 404 or 410 from a push service deletes that subscription.
- Texts in `ar.json` and `en.json`; logical CSS classes.

## Review Focus

1. A user with two devices gets the message on both; a device that is gone (410) is removed while the other still receives it. (Task 2 test.)
2. A deadline for a student who never opens the site gets a notification from the hourly sweep, but not a second one an hour later. (Task 3 test.)
3. The same browser subscribing again (same endpoint, maybe another account) replaces the row and does not duplicate it. (Task 2 test.)
4. A lecture or assignment hidden after its notification was made: the push already sent cannot be recalled, and opening its link shows the page's normal "not found". (Accepted; the reviewer checks the link targets.)
5. Push is unsupported, or permission was refused: the card explains and never throws. (Task 4 e2e covers the refused case.)

---

### Task 1: Reading saved files must not create the cache

**Files:**
- Modify: `src/lib/offline/store.ts` (`openSaved`), `src/components/offline/SaveOffline.tsx` (create only when saving)
- Test: `tests/offline-store.test.ts`

**Interfaces:** `openSaved(opts?: { create?: boolean }): Promise<CacheLike | null>`. Without `create` it returns null when `caches.has(CACHE_NAME)` is false. `useSavedUrl`, `DownloadsList` and the initial check in `SaveOffline` call it without `create`; `SaveOffline.start` calls it with `{ create: true }`.

- [ ] **Step 0:** Run `phase4.mjs` on a fresh database → expect FAIL at "nothing is cached on the device" (proves the regression).
- [ ] **Step 1:** Failing unit test `openSaved only creates the cache when saving`. Use a fake global `caches` with `has` and `open` that records the names opened: `openSaved()` → null and nothing opened; `openSaved({ create: true })` → a cache, opened once.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Unit tests pass. Rerun `phase4.mjs` → passes. Run `offline.mjs` → passes.
- [ ] **Step 5:** Commit `Offline saving: reading no longer creates an empty cache`.

### Task 2: Subscriptions, keys and sending

**Files:**
- Modify: `prisma/schema.prisma` (+ migration `push`), `src/lib/services/notifications.ts` (`createOnce` calls `pushNotifications(rows)`), `package.json` (`web-push`, `@types/web-push`)
- Create: `src/lib/services/push.ts`
- Test: `tests/push.test.ts` (with `vi.mock("web-push")` capturing `sendNotification` and `generateVAPIDKeys`)

**Interfaces (produces):**
- Prisma models:
  - `PushSubscription { id cuid, userId → User (cascade), endpoint String @unique, p256dh String, auth String, userAgent String?, createdAt, lastSentAt DateTime? }`
  - `AppSetting { key String @id, value String }`
- `vapidPublicKey(): Promise<string>`: generates and stores `vapid` keys once.
- `savePushSubscription(user: Actor, input: { endpoint: string; keys: { p256dh: string; auth: string } }, userAgent?: string | null): Promise<void>`: an upsert on the endpoint that moves it to this user. The endpoint must be `https:`; zod-validated.
- `removePushSubscription(user: Actor, endpoint: string): Promise<void>`: only the user's own.
- `hasPushSubscription(user: Actor, endpoint: string): Promise<boolean>`
- `pushPayload(row: { kind; lectureId?; postId?; assignmentId?; userId; key }): Promise<{ title: string; body: string; url: string; tag: string } | null>`. Texts come from `notifications.newLecture | reply | deadline` in the user's locale (`createTranslator` with the JSON messages). URLs:
  - NEW_LECTURE → `/lectures/<id>`
  - REPLY → `/lectures/<lectureId>#discussion`
  - DEADLINE → `/assignments`
  The tag is the notification key.
- `pushNotifications(rows): Promise<void>`: sends to all the users' subscriptions with `TTL: 86400`, deletes on 404/410, swallows other errors, and never throws.

- [ ] **Step 1: Failing tests** in `tests/push.test.ts`:
  - `VAPID keys are generated once and kept`
  - `subscribing twice with the same endpoint keeps one row; another account takes it over`
  - `an endpoint that is not https is refused`
  - `removing only touches my own subscription`
  - `a new lecture is pushed to every device of each follower, in their language, with the lecture URL`
  - `a reply is pushed to the post's author with the discussion URL`
  - `a 410 removes that device; the other device still receives it`
  - `a push service error does not break creating the notification`
- [ ] **Step 2:** Run → FAIL. **Step 3:** Install `web-push` and add the migration, then implement. **Step 4:** Pass; `npm test`, `tsc`, `eslint` clean.
- [ ] **Step 5:** Commit `Phone notifications: subscriptions, keys and sending`.

### Task 3: Hourly deadline sweep

**Files:**
- Modify: `src/lib/housekeeping.ts` (calls `sweepDeadlines(now)`), `src/lib/services/notifications.ts` (`export async function sweepDeadlines(now = new Date()): Promise<number>`, which runs `ensureDeadlineNotifications` for every active user and returns the count created)
- Test: `tests/push.test.ts`

- [ ] **Step 1:** Failing test `the hourly sweep reminds students who never open the site, once`:
  - published assignment due in 5 h, student with a device → one DEADLINE row and one push;
  - running the sweep again → no new row and no new push;
  - a student who ticked the assignment done → nothing.
- [ ] **Step 2:** FAIL. **Step 3:** Implement and call it from `housekeeping`. **Step 4:** Pass, full suite green. **Step 5:** Commit `Phone notifications: hourly deadline sweep`.

### Task 4: Service worker, settings card and Home invitation

**Files:**
- Modify: `public/sw.js` (`push`, `notificationclick`), `src/app/(app)/settings/page.tsx`, `src/app/(app)/page.tsx` (Home), `src/lib/actions/` (new `push.ts`: `subscribePush(json)`, `unsubscribePush(endpoint)`, `pushState(endpoint)`), i18n files
- Create: `src/components/PushCard.tsx` (`<PushCard publicKey={string} variant="settings" | "home" />`)
- Test: `tests/e2e/push.mjs`

**Interfaces:**
- `PushCard` states:
  - unsupported (no `PushManager`): hidden on Home, with a short note in Settings;
  - `ios-install` (iPhone not in standalone mode): explains "Share → Add to Home Screen";
  - `denied`: explains how to allow it in browser settings;
  - `off`: button `push.enable`;
  - `on`: `push.enabled` plus button `push.disable`.
- On Home it shows only while `off`, and not after dismissal (`localStorage` key `sh-push-invite-dismissed`).
- i18n `push.*`: `title` ("Phone notifications"), `hint`, `enable` ("Turn on on this device"), `enabled`, `disable`, `denied`, `iosInstall`, `unsupported`, `invite`, `dismiss`, plus the three bodies reusing `notifications.*`.
- `sw.js`:
  - `push`: parse JSON, then `showNotification(title, { body, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", tag, data: { url } })`;
  - `notificationclick`: close, then focus a client on that URL or `clients.openWindow(url)`;
  - no `fetch` listener.

- [ ] **Step 1: Failing e2e** `tests/e2e/push.mjs`. The real push service is unreachable in headless Chromium, so an init script stubs `PushManager.prototype.subscribe` and `getSubscription` with a fake https endpoint and keys. Steps:
  - with permission granted, the student sees the Home invitation, enables it in Settings, and the card shows `enabled` after a reload (state read from the server);
  - Disable → `off`;
  - in a context with permission denied, the card shows `denied`;
  - `sw.js` source has no `"fetch"` listener.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** e2e passes; `npm test`, `tsc`, `eslint` clean. **Step 5:** Commit `Phone notifications: service worker, Settings card and Home invitation`.

### Task 5: Verify, ship

- [ ] `npm test`, `tsc`, `eslint`, `next build`.
- [ ] On a fresh database each: `phase1`, `phase2`, `phase4`, `course-files`, `offline`, `push`.
- [ ] Add the README test row and a PROGRESS line, self-review, merge to `main`, push. Confirm it is live with the chunk check, then ask the admin to try it on a phone.
