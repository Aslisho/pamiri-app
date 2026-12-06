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

## Backups (Fly.io, SQLite)

There are two separate copies of the live database:

1. **Fly volume snapshots.** Fly.io snapshots the `deve_data` volume every day. `snapshot_retention` in `fly.toml` sets how many days they are kept for new volumes; for the existing volume run `fly volumes update <volume id> --snapshot-retention 30` once.
2. **Daily file in Telegram.** With `BACKUP_TO_TELEGRAM=1` (set in `fly.toml`) and the Telegram alert secrets, the app sends a compressed copy of the database (`deve-backup-….db.gz`) to the owner's Telegram chat once a day. If it fails, an alert says so, and it tries again 6 hours later. The file contains users' emails (and password hashes): keep that chat private.

A moderator can also download a fresh copy at any time while signed in: `https://pamiri-app.fly.dev/api/admin/backup`.

### Restoring from a backup file

1. Unzip it: `gunzip deve-backup-….db.gz` (gives a `.db` file).
2. Upload it to the server in place of `/data/deve.db` with `fly ssh sftp shell -a pamiri-app` (`put deve-backup-….db /data/restore.db`), then on the machine (`fly ssh console -a pamiri-app`): `mv /data/restore.db /data/deve.db && rm -f /data/deve.db-wal /data/deve.db-shm`, and restart with `fly machine restart -a pamiri-app`.

Try a restore on Pamiri test first.

### Restoring from a Fly snapshot

`fly volumes list -a pamiri-app`, then `fly volumes snapshots list <volume id>`, then create a new volume from a snapshot: `fly volumes create deve_data --snapshot-id <snapshot id> -a pamiri-app -r fra`, and point the machine at it.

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
