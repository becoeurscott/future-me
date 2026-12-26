# Future You server

The one server the app talks to. It holds the keys for Claude (message writing) and ElevenLabs (voice), so they never ship inside the app.

## Run it on your own computer

```bash
cd server
npm install
cp .env.example .env    # then fill in what you have
npm run dev
```

It listens on `http://localhost:8787`. With no `DATABASE_URL` it keeps its data in `.data.nosync/`, so nothing else needs installing. Every key is optional:

| Without | What happens |
|---|---|
| `ANTHROPIC_API_KEY` | Messages come from a small built-in set of scripts. |
| `ELEVENLABS_API_KEY` | No audio, voice list or voice copy. Messages can be read but not played. |
| `REVENUECAT_WEBHOOK_SECRET` | The subscription webhook answers 503. |

`npm test` runs the tests with no keys and an in-memory database. `npm run typecheck` checks the types.

The project folder is on an iCloud-synced Desktop, so the libraries live in `node_modules.nosync` (iCloud skips `.nosync` folders) with `node_modules` as a link to it. If `npm install` ever recreates a real `node_modules` folder and things become very slow, move it back: `mv node_modules node_modules.nosync && ln -s node_modules.nosync node_modules`.

## In production

Set `NODE_ENV=production`, `SESSION_SECRET` (required), `DATABASE_URL` (Postgres) and the keys. Build with `npm run build`, start with `npm start`. `DEV_LOGIN` is ignored in production.

## Admin dashboard

Set `ADMIN_PASSWORD` (12 characters or more) and open `/admin` on the server, for example `http://localhost:8787/admin`. Without the password there is no dashboard: `/admin` answers 404.

| Screen | What it is for |
|---|---|
| Overview | People, subscribers, how many messages are heard, new accounts, each of the last seven days. |
| People | Find someone by first name. See their streak, setup and subscription. Give a streak restore or delete the account. |
| Messages | How messages were made and how they landed: heard, rated, which approach works, how often the built-in scripts stepped in. |
| Subscriptions | Who pays, what ends soon, updates received from RevenueCat, streak restores. |
| Voices | Which of the ten voices people pick, voice copies and saved audio. |
| Setup questions | What the app asks and how many people answer each question. |
| System | Which keys are set, the switches, what is stored. |

It shows numbers and settings, and first names so a person can be found. It never shows what people wrote or what their messages say: no message text, daily answers, setup answers or voice transcripts. Keep it that way when adding to `src/admin.ts`.

The page is three files in `admin/` (no build step), served by `src/admin.ts`. When you deploy, ship the `admin/` folder next to `dist/`. It loads its font from Google Fonts. Signing in sets a cookie that lasts 12 hours; eight wrong passwords from one address mean a ten-minute wait. `SESSION_SECRET` signs that cookie too, so set it in production.

`npm run admin:demo` opens the dashboard on `http://localhost:8788/admin` with made-up people, kept in memory, to look around without touching real data.

## Endpoints

All but the health, questions, sign-in and webhook routes need `Authorization: Bearer <session token>`.

| Method and path | What it does |
|---|---|
| `GET /health` | Is the server up; are the writer and voice configured. |
| `GET /onboarding` | The setup questions and goals, from `src/onboarding.json`. Change that file to add, reorder or remove questions. |
| `POST /auth/apple` | Checks a Sign in with Apple token and returns a session. An optional `authorizationCode` lets the server cancel Apple access later. |
| `POST /auth/dev` | Test sign-in. Only when `DEV_LOGIN=1`, never in production. |
| `POST /webhooks/subscription` | RevenueCat: subscription changes and bought streak restores. |
| `GET /profile`, `PUT /profile` | The profile: name, goal, reasons, setup answers, schedule, time zone, who speaks, voice. |
| `POST /onboarding/follow-up` | Up to two questions back about something the user wrote. Empty without a Claude key. Six a day. |
| `POST /notes` | An answer to "How are you really doing?". Rewrites today's message if it hasn't been heard, once a day. |
| `GET /notes`, `PUT /notes/:id`, `DELETE /notes/:id` | What is remembered: past answers, what was said in the recording, and what their days have shown. |
| `DELETE /noticed` | Starts over with what their days have shown. History stays. |
| `POST /messages/today/again` | After choosing who speaks: today's waiting message is taken back and written again. |
| `DELETE /voice/transcript` | Forgets what was said in the recording. Keeps the voice. |
| `POST /voice/consent` | Records consent to copy the user's voice. Adults only. |
| `POST /voice/samples` | The live recording (raw audio body). Written down if a voice key is set. |
| `POST /voice/clone` | Makes the voice copy, then deletes the recording. |
| `DELETE /voice` | Deletes the voice copy, the transcript and all saved audio. |
| `GET /voices` | The ready-made voices to pick from. |
| `GET /voices/:id/sample` | A hello line spoken in that voice, as the chosen person. |
| `POST /messages/first` | The day-one message. Safe to ask for again during setup. |
| `GET /messages/today` | Today's messages that have arrived, written if needed, plus the next time and the deadline. |
| `POST /messages/on-demand` | An "I'm struggling" message. Two a day. |
| `GET /messages` | History. |
| `POST /messages/:id/heard` | Marks it heard. Counts for the streak only on the message's own day. |
| `POST /messages/:id/favourite` | Adds or removes a favourite. |
| `POST /messages/:id/feedback` | Helpful, not for me, too harsh or too general. Shapes the next ones. |
| `POST /recap/audio` | The weekly recap as speech, written by the server from the week's numbers. |
| `GET /messages/:id/audio` | The message as speech (MP3), made once and kept. 404 when no voice is set. |
| `POST /checkins` | Today's check-in: did they do it (`trained`), feeling, obstacle. |
| `GET /progress` | Streak, what a missed day cost, restore status, days done, this week. |
| `POST /streak/restore` | Restores a broken streak. First one free, later ones use a bought credit. |
| `POST /devices` | Saves a push token. |
| `DELETE /account` | Deletes the voice copy and everything stored for the user, and cancels the app's Sign in with Apple access. |

## How a message is made

Before every message (`createMessage` in `src/app.ts`, `writeMessage` in `src/writer.ts`):

1. **Read the person.** Their setup answers, who speaks, recent notes, check-ins and feedback.
2. **Learn from their days.** `src/behaviour.ts` counts what the whole journey shows (days kept, comebacks, usual obstacle, hard weekdays, moods, which kinds of message helped) and turns it into how to speak now. Nothing is stored; the person can read it and have it forgotten.
3. **Add what people love.** `src/lessons.ts` picks the reel lessons about this person's part of life, best loved first, leaving out ones used lately.
4. **Plan and write.** Claude decides what today calls for, picks an approach, then writes.
5. **Check.** A second Claude call looks for invented facts, pressure, promises and broken wishes. A message that fails is written once more and checked again. If that fails too, a built-in script is used.

All steps together get 80 seconds. The approach and lesson are kept with the message, so the next one can learn from it.

## Learning from reels

1. Save reels in `reels/inbox/`. Next to `morning.mp4`, a `morning.txt` can hold likes, the caption and comments pasted from Instagram (the format is at the top of `reels/transcribe.mjs`).
2. `node reels/transcribe.mjs` writes down what is said, on this computer.
3. In `server/`: `npm run ideas -- ../reels/transcripts.json` turns each reel and its comments into one lesson in our own words, in `src/lessons.json`. Needs a Claude key.
4. Commit `lessons.json` and deploy.

The creators' words, the comments and all names stay on this computer. Instagram's API gives comment text only for reels on an account you own or collaborate on; for other creators it gives counts, so their comments are pasted by hand.

## Not built yet

- Push notifications: tokens are stored, nothing is sent.
- Scheduled jobs: messages are written when the app asks for them, not ahead of time.
- Rate limiting, beyond the two-a-day limit on extra messages.
- Analytics.
