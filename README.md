# Khronos frontend

The web app of **Khronos**, for small venues such as bars and restaurants. The owner plans the staff's shifts and events, sees the hours actually worked and what they cost, closes the till each day and keeps the stock. The staff see their week, clock in and out from their phone and check their hours.

It is a React app that talks to the [Khronos API](../khronos-demo). It is in Spanish by default, with English as an option, works on phones, tablets and computers, and can be installed like a native app.

**Live:** https://khronos-demo-front.dmorgal31.workers.dev

## Screenshots

Sample data: a made-up restaurant, Casa Lucía, and its staff.

**Owner, on a computer**

| | |
|---|---|
| ![Summary: sales, expenses, staff cost and margin for the week, with what needs doing](docs/screenshots/owner-summary.png) | ![Schedule: today's board by zone, with the shifts, an event pin and who is clocked in](docs/screenshots/owner-schedule.png) |
| **Summary**: sales, expenses, staff cost and margin | **Schedule**: the day's shifts by zone, and who is in now |
| ![Events: upcoming events by day, with who is on each](docs/screenshots/owner-events.png) | ![Hours: planned against worked hours, punctuality and cost per person](docs/screenshots/owner-hours.png) |
| **Events**: upcoming and past, and who is on each | **Hours**: planned against worked, punctuality and cost |
| ![Cash: the day's cash closing and the closings of the period](docs/screenshots/owner-cash.png) | ![Inventory: stock value, low stock and each product with its quick actions](docs/screenshots/owner-inventory.png) |
| **Cash**: the day's closing | **Inventory**: stock, what is low, quick stock moves |

**Worker, on a phone**

<p>
  <img src="docs/screenshots/worker-schedule.png" alt="My schedule: clocked in since 18:05, the current shift with its notes and tonight's event" width="260">
  <img src="docs/screenshots/worker-hours.png" alt="My hours: the week's planned and worked hours, today first" width="260">
  <img src="docs/screenshots/worker-notifications.png" alt="Notifications: a new shift and event, a global event and a changed shift with its notes" width="260">
</p>

## What you can do

**Owner**
- **Schedule**: plan shifts by zone, copy last week, create events and put people on them.
- **Hours**: planned against worked hours, lateness, missed shifts and staff cost per person, with CSV exports.
- **Team**: add people (with their login), hourly rates, and each person's time entries, which can be added, corrected or voided with a reason.
- **Summary, cash and expenses** (Khronos Plus): the daily cash closing, expenses, and sales against costs and margin, compared with the period before.
- **Inventory** (Khronos Ultra): products, suppliers, stock in and out, physical counts and orders to suppliers.

**Worker**
- Clock in and out with one tap.
- See their upcoming shifts and events, and their hours.
- Get notifications when their schedule changes, in the app and as push notifications.

**Platform admin**
- Create owners with their plan and their venues.

What an owner sees depends on their plan: **Khronos**, **Khronos Plus** or **Khronos Ultra**.

## Tech stack

| | |
|---|---|
| UI | React 19, TypeScript 7, plain CSS with light and dark themes |
| Build | Vite 8 |
| Routing and data | React Router 7, TanStack Query 5 |
| Icons | lucide-react |
| Installable app | vite-plugin-pwa: service worker, install icons, push notifications |
| Languages | Spanish and English, with its own small i18n (`src/lib/i18n`) |
| Tests | Vitest, Testing Library, jsdom |
| Hosting | Cloudflare Workers (static assets) |
| CI | GitHub Actions: lint, typecheck, tests and build on every push |

## Running locally

You need Node 22 and the [API](../khronos-demo) running on `http://localhost:8080`.

```bash
npm install
npm run dev
```

Open http://localhost:5173 and sign in with an API user. In development every `/api` call goes to the local API through Vite's proxy.

| Script | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm test` | Tests |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Production build |
| `npm run deploy` | Build and deploy to Cloudflare |

## Deploying

Work goes into `dev-2.0`, is merged into `main`, and only `main` is deployed, by hand:

```bash
git checkout main && git pull origin main && git status --short   # nothing listed
npm run typecheck && npm run deploy
```

The production API's address is in `.env.production`, which every production build reads.

## More detail

[docs/REFERENCE.md](docs/REFERENCE.md) has everything else: each screen in detail, how the app follows the API's rules, phones and installing, notifications, sign-in, the code structure and the API endpoints it uses.
