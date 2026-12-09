# Steam + Discord Bot


# TODO

## Phase 1: Linking & Basic Profile
- [x] Create database tables
  - `users` (discord_id, steam_id, steam_name, total_hours, last_updated)
  - `user_games` (discord_id, app_id, name, playtime_minutes)
  - `guilds` (guild_id + server settings)
- [x] `/steam link`
  - Accepts SteamID, vanity, or profile URL
  - Resolves vanity URLs
  - Stores Discord ↔ Steam mapping + games
- [x] `/steam unlink`
- [x] `/steam refresh` (with cooldown, adds/removes games)
- [x] Privacy tip about hiding games on Steam

## Phase 2: Server Leaderboards & Rank
- [x] `/rank me` (personal rank)
- [x] `/rank leaderboard` (paginated, top 50, your rank, #1 avatar)
- [x] Member cache with rate-limit protection
- [x] Mentions don’t ping

## Phase 3: Per-Game Features
- [x] Game lookup (name or app ID, fuzzy match)
- [x] `/rank game <game>` (your rank in a specific game)
- [x] `/rank leaderboard <game>` (per-game server leaderboard)
- [x] Handle 0 hours / never played (already excluded)

## Phase 4: Global Features
- [ ] Global leaderboard
- [ ] Global rank
- [ ] Visibility rules (public vs opt-in)

## Phase 5: Social & Profile
- [ ] `/steam compare @user`
- [ ] Better `/steam profile` embed (top games, avatar, etc.)

## Phase 6: Server Settings & Safety
- [ ] Per-server settings system
- [ ] Channel toggle (restrict commands to certain channels)
- [ ] Customizable per-server game blacklist
- [ ] Unlink confirmation button

## Nice-to-Haves
- [x] Pagination
- [x] Clean embeds
- [ ] Hours gained / most improved
- [ ] Recent activity
- [ ] Admin force-refresh