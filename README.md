# Dincharya (दिनचर्या)

A daily planner for shift workers. Set your shifts and it plans the rest of your day around them: meditation, meals, study, journal, reading, and keeping in touch with people.

Live app: https://manishkat.github.io/dincharya/

## Features

- **Day dial:** a 24-hour ring that shows sleep, your shift, travel and every routine. It rebuilds itself when a shift changes.
- **Shift-aware scheduler:** handles early, day, late and night shifts. After a night shift it moves your sleep and day to fit. It also keeps food light between midnight and 6 am (an optional setting).
- **Fully customisable routines:** you set each routine's name, icon, colour, length and time of day (after waking, before work, after work, morning, afternoon, evening or before bed). You can also set its priority and days, and split long sessions into parts.
- **Meditation:** guided breathing (box, 4-7-8 and even breathing) with an animated breath orb, a bell, and a 66-day habit journey.
- **Study:** focus timer with breaks, plus time tracked per subject.
- **Meals:** meal times worked out from your shift, a weekly menu and a water tracker.
- **Journal:** mood, three good things and a daily prompt. It saves as you type.
- **Reading and people:** book progress, plus reminders for who to contact and when.
- **Progress:** completion chart, meditation minutes, and streaks where missing one day doesn't break them.

## Login and security

- You sign in with a username and password. No email is needed.
- Passwords are hashed with PBKDF2-SHA256 (210,000 iterations, random salt) through the Web Crypto API. The plain password is never stored.
- After 5 wrong passwords, sign-in locks for a short time that grows with each further wrong try.
- Optional face or fingerprint unlock uses WebAuthn with your device's own authenticator (Face ID, Touch ID, Windows Hello or Android biometrics). The app checks the signed response against the stored public key on the device. Your face or fingerprint never leaves the device.
- The app locks itself after a period of inactivity, which you can set.
- All data stays in this browser's local storage. There is no server. To move to another device, use **You → Account → Download backup**.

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
