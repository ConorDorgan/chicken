# Find the Chicken 🐔

A pub hunt web app. See [SPEC.md](SPEC.md) for the rules and design.

## One-time setup

### 1. Supabase
1. **Turn on anonymous sign-ins:** Authentication → Sign In / Providers → **Allow anonymous sign-ins** → Save.
   Every phone gets an invisible anonymous session; game codes and the admin password attach roles to it.
2. **Create the database:** open `supabase/schema.sql`, change `change-me-please` (last lines) to your admin password,
   then paste the whole file into **SQL Editor → Run**.
   ⚠️ Re-running it wipes all games and pubs. Only re-run it when an update asks you to.

### Updates to an existing database
If you set the database up before an update below, run its file once in **SQL Editor → Run**. These keep all your pubs and games.

| File | What it adds |
|---|---|
| `supabase/002_team_players.sql` | Team player names, and GPS recorded from the moment a team joins |
| `supabase/003_chicken_setup.sql` | The chicken setup link, and the chicken's username and password |
| `supabase/004_edit_players.sql` | The chicken can change any team's players during the game |
| `supabase/005_admin_monitor.sql` | Admin game monitor, and editing teams from Admin |
| `supabase/006_admin_username.sql` | Optional admin username (set it in Admin → Settings) |
| `supabase/007_admin_no_spoilers.sql` | The admin monitor never shows spoilers (no "Show everything") |

### 2. Vercel
Import the repo and set these environment variables (Settings → Environment Variables):

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key |

Framework preset: **Next.js** (auto-detected). Then redeploy.

## Running a game

### Option A: let the chicken set it up (recommended)
1. **Admin** (`/admin` → Games): tap **Invite the chicken** and send them the **setup link** (`/setup?code=HATCH-…`).
2. The chicken opens it and is walked through: picking the pubs, head start and minimum time in a wrong pub,
   how the zone shrinks (how often, how much, and when it stops), and the nearby / left-early alerts.
   Everything saves as they go. Last, they make a **username and password**. The setup link stops working after that.
3. At the end they get the **team link** to send to everyone (it's also on their lobby screen, and in Admin).
4. **On the day** the chicken goes to `/login` (or taps "I'm the chicken: log in" on the home page), logs in,
   picks a hiding pub and taps **Start**. Until then they can still change the pubs and rules from the lobby.
5. Forgotten password? The game's **chicken code** (EGG-…, under "Show codes" in Admin) still works on the home page.

### Option B: set it up yourself
1. **Admin** (`/admin`): add pubs, check settings, **Create game**. You get a team code and a chicken code.
2. Give the **chicken code** privately to the chicken; share the **team link** with everyone.
3. The chicken picks a pub and taps **Start**. Teams wait out the head start, then hunt.

### Keeping an eye on it
In **Admin → Games**, tap **Monitor & teams** on a game. You see every team, their players, pubs and pints, the zone and the clues,
and you can rename teams, change players, add or remove teams, or end the game. It never shows spoilers (the chicken's pub,
where teams are, who has found the chicken), so you can still play.

When the last team is confirmed, everyone lands on the recap page.

Tip: add the site to your home screen (Share → Add to Home Screen) for full-screen and notifications.

## Local development
```bash
cp .env.example .env.local   # fill in the two values
npm install
npm run dev
```
