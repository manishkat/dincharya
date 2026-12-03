# Dincharya (दिनचर्या)

A daily planner for shift workers. Set your shifts and it plans the rest of your day around them: meditation, meals, study, journal, reading, and keeping in touch with people.

Live app: https://manishkat.github.io/dincharya/

## Features

- **Day dial:** a 24-hour ring that shows sleep, your shift, travel and every routine. It rebuilds itself when a shift changes.
- **Multiple jobs:** add each job (for example Coles, Woolworths or Kraft) with its own colour and shift types. You can work more than one shift in a day, and travel between jobs is planned in.
- **Edit plan from the home page:** move any block with the clock dial, make it longer or shorter, skip it, or add a one-off task just for that day.
- **Ticking clock dial:** every time is picked on a clock face that clicks (and vibrates on phones) as you turn it.
- **Reminders:** a sound (bell, chime or ticking clock), a banner and a notification when a block starts while the app is open. Add your next 7 days to your phone's calendar so the alerts still ring when the app is closed.
- **Shift-aware scheduler:** handles early, day, late and night shifts. After a night shift it moves your sleep and day to fit. It also keeps food light between midnight and 6 am (an optional setting).
- **Fully customisable routines:** you set each routine's name, icon, colour, length and time of day (after waking, before work, after work, morning, afternoon, evening or before bed). You can also set its priority and days, and split long sessions into parts.
- **Meditation:** six breathing patterns with an animated breath orb, six guided sessions that can be read aloud (before a shift, letting work go, body scan, kindness, sleep), an optional interval bell, and a 66-day habit journey.
- **Background sounds:** rain, ocean, wind, campfire, an Om drone and soft noise, made live in the browser, for meditation and study.
- **Gym:** pick a ready plan (body-part split, strength and conditioning, push/pull/legs or full body) or build your own week. Log weight and reps for each set, see last time's numbers and your best, and a rest timer starts after every set.
- **Study:** focus timer with breaks, plus time tracked per subject.
- **Meals:** meal times worked out from your shift, a weekly menu and a water tracker. Log what you ate straight from the Today screen.
- **Journal:** mood, three good things and a daily prompt. It saves as you type.
- **Reading:** book progress, logged straight from the Today screen.
- **People:** one-tap call, text or WhatsApp, reminders for who to contact and when, and birthdays with an alert on the day (also added to your phone calendar).
- **Progress:** completion chart, meditation minutes, and streaks where missing one day doesn't break them.

## Login and security

- You sign in with a username and password. No email is needed. "Keep me signed in" remembers you on this device for 30 days, and can ask for your face or fingerprint each time you open the app.
- Passwords are hashed with PBKDF2-SHA256 (210,000 iterations, random salt) through the Web Crypto API. The plain password is never stored.
- After 5 wrong passwords, sign-in locks for a short time that grows with each further wrong try.
- Optional face or fingerprint unlock uses WebAuthn with your device's own authenticator (Face ID, Touch ID, Windows Hello or Android biometrics). The app checks the signed response against the stored public key on the device. Your face or fingerprint never leaves the device.
- The app locks itself after a period of inactivity, which you can set.
- All data stays in this browser's local storage. There is no server. To move to another device, use **You → Account → Download backup**. Then choose **Restore a profile from a backup file** on the other device's sign-in screen. The backup includes your login (your password stays hashed).
- On iPhone, Safari and the home-screen app keep separate storage. Create your profile inside the installed app, or restore a backup there.

## Install on your phone

Open the live link, then:
- **iPhone (Safari):** Share → Add to Home Screen.
- **Android (Chrome):** menu → Install app.

It works offline after the first visit.

## Files

- `index.html`: layout and styles
- `app.js`: login, scheduler and all screens
- `sw.js`: offline cache
- `manifest.webmanifest`, `icon.svg`: lets you install it as an app
