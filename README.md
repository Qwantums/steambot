# Steam + Discord Bot

## Phase 1: Linking & Basic Profile
- [ ] Create database tables
  - `users` (discord_id, steam_id, total_hours, last_updated)
  - `user_games` (discord_id, app_id, name, playtime_minutes, etc.)
  - `guilds` (guild_id + server settings)
  - `guild_members` (optional, for per-server opt-in tracking)
- [ ] `/steam link` command
  - Accepts SteamID or profile URL
  - Resolves vanity URLs
  - Stores Discord ↔ Steam mapping globally
- [ ] `/steam profile` command
  - Shows a user’s total hours from cache

## Phase 2: Per-Server Total Time Leaderboard
- [ ] Steam refresh function
  - Calls GetOwnedGames
  - Updates `users.total_hours`
  - Upserts games into `user_games`
  - Handles private profiles gracefully
- [ ] Rate-limited background updater (or on-demand with cooldown)
- [ ] `/steam leaderboard` (server-scoped)
  - Looks up users in the current guild
  - Sorts by total hours
  - Shows top 10 (or paginated)
- [ ] Linking works across servers (global user data)

## Phase 3: Per-Server Per-Game Leaderboard
- [ ] Game lookup system (by name or app ID)
  - Hardcode popular games / small cache / fuzzy match
- [ ] `/steam leaderboard <game>`
  - Filters `user_games` by app_id
  - Scopes to current server
  - Shows top players + hours in that game
- [ ] Handle users with 0 hours / never played
- [ ] Indexes on `user_games(app_id, playtime_minutes)`

## Phase 4: Global Features
- [ ] Global leaderboard command (or `/steam leaderboard total global` flag)
- [ ] Decide visibility rules (public vs opt-in)
- [ ] Optional tracking of shared servers
- [ ] Refresh system scales (staggered updates + rate limiting)
- [ ] Error handling and logging for API failures / private profiles

## Phase 5: Premium Features
- [ ] Define what “premium” means (server-wide or per-user)
- [ ] Possible features:
  - More frequent refreshes
  - Longer leaderboard pages
  - Custom game tracking / alerts
  - Auto-posting stats channels
  - Historical tracking (hours gained over time)
  - Priority updates
- [ ] Premium check (role, subscription, or database flag)
- [ ] Gate premium commands/features

## Nice-to-Haves
- [ ] Privacy message for private profiles
- [ ] Cooldown on manual refreshes
- [ ] Pagination on leaderboards
- [ ] Clean embed formatting
- [ ] 