# Phone notifications (Web Push) — design (short)

Approved by the admin on 2 Dec 2026, including merging into main once all checks pass.

**Intent.** The three in-site notifications should also reach the student's phone, even when the browser
is closed: a new lecture in my courses, a deadline within 24 hours, and a reply to my post. Students on
weak connections rarely open the site to look at the bell, so the reminder has to come to them.

**Approaches.**
1. **Web Push to the installed site (chosen).** The browser's own push service (FCM for Chrome, Apple for
   Safari) delivers encrypted messages. It needs no app, no paid service and no store account.
2. A native Android app with Firebase. Rejected for now: every screen would be built twice. It can come
   later as a thin wrapper (TWA) around this same site.
3. Email or SMS. Out of scope: costs, and students already live in their phones' notifications.

**Design.**
- **Turning it on.** Settings gets a "Phone notifications" card with a button: "Turn on on this device"
  or "Turn off". The browser requires a tap before asking permission. Each device is set up on its own.
  - Home shows a one-time invitation card until the student turns it on or dismisses it.
  - On an iPhone that has not installed the site, the card explains how to add it to the home screen.
  - When permission was refused, the card explains how to allow it again.
- **Storage.**
  - A `PushSubscription` table: endpoint (unique), its keys, the user, the device's user agent and
    timestamps.
  - The site's push keys (VAPID) are generated on first use and kept in a small `AppSetting` table, so
    database backups keep them.
  - The VAPID subject is `APP_URL` when it is https, else a neutral `mailto:` address. No personal email
    goes to push services.
- **Sending.** Every notification row created by `createOnce` is sent at once, in the user's language,
  to that user's devices.
  - Payload: `{ title: "Study Hub", body, url, tag }`. The URL opens the lecture, the discussion or
    Assignments.
  - A device that answers 404 or 410 (unsubscribed or uninstalled) is deleted. Other errors are logged
    and never break the action that created the notification.
- **Deadlines without visits.** The hourly housekeeping also runs `ensureDeadlineNotifications` for every
  active user. A reminder then arrives within about an hour of the 24-hour mark, even for students who
  never open the site.
- **Service worker.** It gets only `push` (show the notification) and `notificationclick` (focus or open
  the URL). There is still **no fetch handler**, so position saving stays safe.
- **Dependency.** `web-push` (MIT), the standard implementation of Web Push encryption and VAPID.

**Also fixed in this round.** The offline feature created an empty cache whenever a lecture page opened,
which breaks phase 4's "nothing is cached on the device". Reading now only *checks* for the saved-files
cache; only saving creates it.

**Non-goals.** Choosing kinds per user, quiet hours, a native or wrapped app, and email.

**Checks.**
- Unit:
  - subscribe, unsubscribe and replace for the same endpoint;
  - only the owner's devices get a message;
  - 410 removes a device;
  - the payload carries the user's language and the right URL;
  - the hourly sweep creates deadline notifications for users who never visited;
  - VAPID keys are generated once.
- Browser: the settings card subscribes in Chromium, and the subscription is saved.
- Real delivery to a phone is checked by the admin after deployment.
- Suites: `npm test`, `tsc`, `eslint`, build, then `phase1`, `phase2`, `phase4`, `course-files` and `offline`
  on fresh databases.
