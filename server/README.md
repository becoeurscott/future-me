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
| People | Find someone by first name. Their streak, schedule and next message, subscription and payments, usage, and where they stopped in setup. Tabs show their setup answers, daily feedback, messages and what the AI writer is given about them. Give a streak restore or delete the account. |
| Where people stop | How many people get from a new account to a subscription, and which setup screen loses the most. |
| Messages | How messages were made and how they landed: heard, rated, which approach works, how often the built-in scripts stepped in. |
| Revenue | Money in and refunds as RevenueCat reports them, by day, product and person. Who pays now and what ends soon. |
| Usage | Who opens the app and listens, and what that takes: AI writer tokens and characters spoken, overall and for the people who use the most. |
| Voices | Which of the ten voices people pick, voice copies and saved audio. |
| Setup questions | What the app asks and how many people answer each question. |
| AI writer | The rules the writer and its check follow, what each kind of day tells it, and the lessons from reels. |
| App lock | Pause the app for everyone, or ask builds older than a number to update. |
| System | Which keys are set, the switches, what is stored. |

The lists and totals show numbers and first names. What a person wrote and heard is sent by one route only, `/admin/api/people/:id/private`, and each use is written to the server log. Keep private words out of every other route in `src/admin.ts`.

Three things on the dashboard fill in only from this version on:

- **Revenue and paid status** come from RevenueCat's webhook. App builds with the RevenueCat SDK report each purchase under the person's account ID; see "Purchases and RevenueCat" below for the three settings that finish the connection.
- **Setup screens, app build and last opened** come from app builds that include the reporting (`POST /setup/progress` and the `X-App-Build` header).
- **Tokens and characters** are counted as messages are written and spoken. Nothing is counted for earlier days.

The app lock is obeyed only by builds that ask `GET /app/status`. A build that gets no answer opens as usual.

The page is three files in `admin/` (no build step), served by `src/admin.ts`. When you deploy, ship the `admin/` folder next to `dist/`. It loads its font from Google Fonts. Signing in sets a cookie that lasts 12 hours; eight wrong passwords from one address mean a ten-minute wait. `SESSION_SECRET` signs that cookie too, so set it in production.

`npm run admin:demo` opens the dashboard on `http://localhost:8788/admin` with made-up people, kept in memory, to look around without touching real data.

## Purchases and RevenueCat

The app buys and restores through StoreKit, and decides on the phone who has access. The RevenueCat SDK only watches: it records each purchase under the person's account ID (the same ID as on this server) and RevenueCat then calls `POST /webhooks/subscription`. That is how the dashboard knows who pays, what it cost and what was refunded.

RevenueCat project "Morrow me": one App Store app (`com.ebenezer.futureme`), the yearly, monthly and weekly products, the `premium` entitlement, a `default` offering, and a webhook to this server. Three settings are not in this repository and have to be made by hand:

1. **In RevenueCat, the app's In-App Purchase Key** (from App Store Connect, Users and Access, Integrations, In-App Purchase). Without it RevenueCat cannot check purchases with Apple and records none.
2. **In RevenueCat, the webhook's Authorization header**: a long random value.
3. **On this server, `REVENUECAT_WEBHOOK_SECRET`**: the same value. Until both are set the webhook is refused.

The app's key is in `Config/Release.xcconfig` (`REVENUECAT_API_KEY`, a public key). Test builds leave it empty, so purchases made with Xcode's stand-in store are never sent. Payments made in Apple's sandbox, such as TestFlight, are kept apart and left out of the revenue totals.

The webhook answers a test event without keeping it, accepts events that name no person, applies each event once, and ignores one that is older than what is already stored.

### What each plan includes

Every message costs an AI call and a voice call, and the yearly and monthly plans bring in far less per month than the weekly one. So the plans differ (`src/plans.ts`; `Plan` in the app's `Models.swift` shows the same numbers):

| Plan | Messages a day | "I'm struggling" extras a day |
| --- | --- | --- |
| Weekly | up to 3 | 2 |
| Monthly | 1 | none |
| Yearly | 1 | none |

The server holds an active yearly or monthly plan to this whatever the person picked, and keeps what they picked in case they change plan. It knows the plan only from RevenueCat's webhook, so the three settings above have to be in place. The app also sets the choice to one a day when it sees a yearly or monthly plan.

## Endpoints

All but the health, questions, sign-in, webhook and waiting-list routes need `Authorization: Bearer <session token>`.

| Method and path | What it does |
|---|---|
| `GET /health` | Is the server up; are the writer and voice configured. |
| `GET /onboarding` | The setup questions and goals, from `src/onboarding.json`. Change that file to add, reorder or remove questions. |
| `POST /auth/apple` | Checks a Sign in with Apple token and returns a session. An optional `authorizationCode` lets the server cancel Apple access later. |
| `POST /auth/dev` | Test sign-in. Only when `DEV_LOGIN=1`, never in production. |
| `POST /webhooks/subscription` | RevenueCat: subscription changes, bought streak restores, and the price of each payment or refund. |
| `GET /app/status` | Whether this build may run: the app is paused, or the build (sent as `X-App-Build`) is too old. Set on the admin dashboard. |
| `POST /waitlist` | The website's waiting list (`src/waitlist.ts`): `{ "email": … }` from a page on morrowme.space. Keeps the address and the time, once. Five tries an hour for one visitor. The dashboard's Waitlist screen lists the addresses, removes one and downloads them all; the server sends no email. |
| `POST /setup/progress` | Which setup screens have been opened, never the answers. Shows where people stop. |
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
| `GET /messages/today` | Today's messages that have arrived, written if needed, plus the next time and the deadline. At most as many a day as the plan includes. |
| `POST /messages/on-demand` | An "I'm struggling" message. Two a day. 403 `not_in_plan` on the yearly and monthly plans. With `REQUIRE_SUBSCRIPTION=1`, 402 without an active subscription. |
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
3. **Add how great speeches do it.** `src/lessons.ts` picks lessons for this kind of day (first day, ordinary day, missed day, streak, rest day, hard moment) and this person's part of life, leaving out ones used lately. A hard moment only ever gets the gentle ones.
4. **Plan and write.** Claude decides what today calls for, picks an approach, finds the first line and the one line to carry, then writes. It is shown how the last four messages began and ended, so it does not sound the same.
5. **Check.** A second Claude call looks for invented facts, shame, promises and broken wishes. A message that fails is written again, up to twice, and checked each time. If none passes in time, a built-in script is used.

The check runs on a small model (`CHECK_MODEL`, Claude Haiku 5.5), which costs a fraction of the writer's. It is taught what a good message is: it reads the writer's own rules, what to report and what to leave alone, and eight worked examples in `src/examples.ts`, four good messages and four that must be stopped. If the small model gives no answer, the writer's model checks instead.

To change what counts as good, change the examples, then run `npm run check:eval`. It sends fifteen made-up messages (not the ones in the examples) through the real check and says how many good ones it let through and how many bad ones it stopped. It needs `ANTHROPIC_API_KEY` in `.env` and costs about a cent.

All steps together get 80 seconds. The approach and lesson are kept with the message, so the next one can learn from it.

## Learning from speeches and reels

`src/lessons.json` starts with lessons from studying well-known speeches: how each one is built, in our own words, with no names and none of the speakers' wording. Every reel you add becomes one more:

1. Save reels in `reels/inbox/`. Next to `morning.mp4`, a `morning.txt` can hold likes, the caption and comments pasted from Instagram (the format is at the top of `reels/transcribe.mjs`).
2. `node reels/transcribe.mjs` writes down what is said, on this computer.
3. In `server/`: `npm run ideas -- ../reels/transcripts.json` turns each reel and its comments into one lesson in our own words, in `src/lessons.json`. Needs a Claude key.
4. Commit `lessons.json` and deploy.

The creators' words, the comments and all names stay on this computer. Instagram's API gives comment text only for reels on an account you own or collaborate on; for other creators it gives counts, so their comments are pasted by hand.

## Not built yet

- Push notifications: tokens are stored, nothing is sent.
- Scheduled jobs: messages are written when the app asks for them, not ahead of time.
- Rate limiting, beyond the two-a-day limit on extra messages.
