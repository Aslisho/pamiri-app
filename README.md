# Pamiri App

A community-driven language learning platform for the Pamiri language, with word contributions, quizzes, XP/streaks, and a leaderboard.

## Browser version

`docs/index.html` is a standalone version that runs on GitHub Pages with no server: the 223 seed words, search across Shugni, English, Russian and Tajik, a word of the day, and quizzes with XP, levels and a daily streak saved in the browser. Interface in Tajik, Russian and English.

To publish it: **Settings → Pages → Deploy from a branch → `main` / `/docs`**.

## Tech Stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS
- **Backend:** Express 5, TypeScript, Drizzle ORM
- **Database:** PostgreSQL (production) or SQLite (local/fallback)
- **Auth:** Session-based with bcryptjs

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```

2. Copy the example env file and fill in values:
   ```bash
   cp .env.example .env
   ```
   For local dev, you can leave `DATABASE_URL` empty — it will use SQLite automatically.

3. Start the dev server:
   ```bash
   npm run dev
   ```

The app runs on `http://localhost:5000`.

## Building for Production

```bash
npm run build
```

Output goes to `/dist`. Start the production server with:

```bash
npm start
```

## Database Setup

On first deploy (or after schema changes), run:

```bash
npm run db:push
```

This applies the Drizzle schema to your database.

## Deploying to Fly.io (live app)

Every push to `main` that passes CI is deployed by the **Deploy** workflow
(`.github/workflows/deploy.yml`), which then checks the live site.

One-time setup:

1. On your computer: `fly tokens create deploy -a pamiri-app` and copy the token.
2. GitHub → **Settings → Secrets and variables → Actions → New repository secret**:
   name `FLY_API_TOKEN`, value the token.

To deploy by hand: Actions tab → **Deploy** → Run workflow, or `fly deploy` locally.
If a deploy is missing, the Deploy run fails with a clear message and GitHub emails you.

## Deploying to Render

1. Create a **PostgreSQL** database on Render and copy its **Internal Database URL**.
2. Create a **Web Service** pointing to this repo.
3. Set the following environment variables in the Render dashboard:

   | Key | Value |
   |-----|-------|
   | `NODE_ENV` | `production` |
   | `SESSION_SECRET` | a long random string (32+ chars) |
   | `DATABASE_URL` | your Render PostgreSQL internal URL |

4. **Build command:** `npm run build`
5. **Start command:** `node dist/index.cjs`
6. After the first deploy, open the Render shell and run `npm run db:push` once.

## Environment Variables

See `.env.example` for all available variables and their descriptions.
