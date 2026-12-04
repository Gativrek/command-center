# Roadmap

Each phase ends in something runnable. A phase is done when its checkboxes are ticked and the app builds with no new warnings.

## v1.0: "Plays my library"

### Phase 0: Scaffold
- [x] Android project: Kotlin, Compose, Material 3, Gradle version catalog
- [x] `minSdk 26`, `compileSdk`/`targetSdk` = latest stable
- [x] Package `io.github.gativrek.momenta`, app label "Momenta Excitantia et Aura"
- [x] Package structure per KICKOFF.md, `AppContainer` for manual DI
- [x] ktlint (or detekt) and a GitHub Actions workflow running `./gradlew lint test assembleDebug`
- [x] App icon placeholder, light/dark theme with dynamic color on Android 12+

### Phase 1: Library
- [x] Runtime permission flow (`READ_MEDIA_AUDIO` / `READ_EXTERNAL_STORAGE`) with a rationale screen and a denied state
- [x] `MediaStoreSource`: query `IS_MUSIC != 0` audio and map rows to a `Track` domain model
- [x] Folder path via `RELATIVE_PATH` (API 29+) and the `DATA` fallback (API 26–28)
- [x] `ContentObserver` to refresh the library when MediaStore changes
- [x] Album art loading via Coil (`loadThumbnail` on API 29+, album-art URI below)
- [x] Songs list screen (flat, sorted by title)

### Phase 2: Playback core
- [x] `PlaybackService : MediaSessionService` holding one ExoPlayer
- [x] Foreground service type `mediaPlayback` declared in the manifest
- [x] Audio attributes `USAGE_MEDIA` / `CONTENT_TYPE_MUSIC`, with `handleAudioFocus = true`
- [x] `setHandleAudioBecomingNoisy(true)`, wake mode `C.WAKE_MODE_LOCAL`
- [x] Media notification + lock-screen controls (Media3 default notification provider)
- [x] UI connects through `MediaController` (`SessionToken`)
- [x] Tap a song to play it, with the rest of the list as the queue
- [x] Mini-player bar + full Now Playing screen (art, title/artist, seek bar, play/pause/next/prev)
- [ ] Verify: success criteria 1–8 (emulator run passed 1 [90 s under forced Doze], 2, 6, 7 and 8; still needs a real device for all of 1–8, especially 3, 4, 5 and real Bluetooth)

### Phase 3: Browse
- [x] Albums grid → album detail (in track order, disc-aware)
- [x] Artists list → artist detail (albums + songs)
- [x] Folders tree → folder contents
- [x] "Play all" / "Shuffle all" on every collection

### Phase 4: Queue & playback modes
- [x] Shuffle toggle, repeat off/all/one (Media3 player modes)
- [x] Queue screen: reorder by drag, swipe to remove, tap to jump
- [x] "Play next" / "Add to queue" from any track
- [ ] Gapless playback verified (criterion 10) (ExoPlayer default, nothing added that could break it; needs a listen on a real device with a gapless album, none in the test set)
- [x] Sleep timer: presets plus custom, with an option to finish the current track (criterion 11; emulator: 1 min timer paused at the end of the track)
- [x] Persist queue, index, position, shuffle and repeat to DataStore; restore paused on launch (criterion 9; emulator: force-stop while playing, reopened paused on the same track, position and shuffled order)

### Phase 5: Playlists
- [x] Room schema: `Playlist`, `PlaylistEntry` (ordered), with track identity per KICKOFF.md
- [x] Create / rename / delete playlists
- [x] Add to playlist (from a track, album or the queue); reorder and remove entries
- [x] Re-match entries after a rescan; show unresolved entries as "missing" instead of dropping them (criterion 14; on the emulator: a moved file followed, a renamed file showed "Missing" and resolved again when restored)

### Phase 6: Polish
- [x] Search across songs, albums and artists
- [x] Empty states and error states (no music, permission revoked, file deleted mid-play)
- [x] Performance pass on a 5k-track library (criterion 12; emulator, release build: list on screen within ~1 s with 5,163 tracks. Confirm on the real device with the checklist)

### Phase 7: Customization
v1.0 is held for this phase: the app should be yours to shape before it's tagged.

- [x] **Tag editing, written into the files.** Title, artist, album and album artist, for one song ("Edit tags" in any song's menu) or a whole album at once (pencil on the album screen). Other apps and the PC see the change.
  - TagLib (`io.github.kyant0:taglib` 1.0.5; 1.0.6 needs compileSdk 37) writes MP3 (ID3), FLAC, M4A, OGG/Opus through content-URI file descriptors
  - Write access: `MediaStore.createWriteRequest` on API 30+ (one prompt per batch). **Deviation:** API 26–29 use `WRITE_EXTERNAL_STORAGE` (max SDK 29) + `requestLegacyExternalStorage` instead of a per-file `RecoverableSecurityException` on 29: one prompt instead of one per song. **API 26–29 untested** (only an API 37 emulator)
  - Write safely: backup + edited copy in noBackupFilesDir, verified with TagLib, then the original is overwritten and verified; a journal restores the backup after a crash mid-write (on next start). Rescan afterwards
  - TagLib always saves ID3v2.4, whose year frame (TDRC) Android's scanner ignores: files that were v2.3 are converted back to v2.3 in place (Id3v23), so the year survives
  - Library, playlists and the queue pick up the new tags; MediaStore ids are unchanged so playlists keep every entry; editing the playing song keeps it playing (emulator: song edit, album edit with one prompt for 3 files, edit while playing, year kept)
- [x] **Themes: a pattern plus your own colors.** Ten built-in themes drawn from the owner's music, ten vector patterns drawn in code, four editable colors with readable contrast guaranteed, pattern strength, aura glow, sharp or round corners; Appearance screen re-themes the app live. Design and reasoning in [design/THEMES.md](design/THEMES.md). Replaces Phase 0's wallpaper-based dynamic color (emulator: all presets, light theme status bar, color editor, theme kept after force-stop)
- [x] **Logo.** An M of two rising wings under a dawn halo, with a spark between the peaks (from END OF RAGNAROK, see design/THEMES.md); launcher icon plus a monochrome one for themed icons

### Phase 8: Moments → what no other player does
Most players treat a song as one block; the owner loves songs for *the part that hits*. Moments make that part a first-class thing, and the rest of the phase makes the app remember you. Order matters: the log comes first so history piles up while the rest is built.

- [x] **Listening log.** Every listen (song, start time, time actually playing, completed or skipped) in Room, keyed by a rescan-proof song row (same fingerprint rules as playlists) that Moments, notes and pinned themes hang off. ~60 bytes a listen, about 1 MB a year at 50 plays a day. Excluded from cloud backup, follows device transfer (emulator: migration 1→2 kept playlists, three listens recorded with correct lengths)
- [x] **Moments, first build.** Custom icons in design/icons (moment: a plain bolt; moment_gear: the bolt with a small gear cut into its bottom right; chill: a leaf)
  - ⚡ next to the title on Now Playing saves a Moment around the press (5 s before to 10 s after), then offers "Adjust" for a few seconds. Also a ⚡ in the media notification / lock screen / System UI controls (toast confirms)
  - Several Moments per song, each optionally named; marked under the seek bar in the theme's spark colour
  - Lightning-gear sheet: switch between the song's Moments, coarse range slider plus −1s/−.1/+.1/+1s/Now for exact start and end, play from the run-up, run-up 0–20 s (default 8), volume boost 0–30%, global boost switch, heard count, delete
  - Volume boost: LoudnessEnhancer on the player's audio session, ramped in/out over ~0.5 s, only inside the Moment
  - Chill mode (leaf on Now Playing): no boosts, no reactions; Moments' own settings untouched
  - Reaction during a Moment: cover rises into a heavenly light (white bloom + slow turning rays in the spark colour), title catches fire (scrolling flame gradient, glow, rising embers), the screen's aura brightens, and the theme's backdrop pattern (on every screen) lights up in the spark colour and breathes. Swells in over 0.7 s, settles over 1.4 s
  - Goosebumps counter: a Moment entered near its start and played past its end counts once (MomentTracker)
  - Jump to the Moment in every song menu (songs with a Moment): plays the song from its first Moment's run-up (replaces the queue; seeks if it's already playing)
  - DB v3 (moments table, auto-migration); Moments stored against the song row, so they follow files through rescans
  - Emulator: save from Now Playing and notification, reaction, lightning-gear edits saved, LoudnessEnhancer enabled only inside the Moment, off in Chill mode, heard count 1 after a full listen, Jump to the Moment
- [x] **Moments, second pass** (built, not yet tried on a device)
  - Your Moments screen (bolt in every tab's top bar): every Moment, newest first, tap to play from its run-up
  - Moments mode, "Play the reel": every song with a Moment, shuffled, each playing only its Moments with run-ups, fading out 3 s after each and fading the next in (MomentEngine, items flagged as reel items)
  - Seek back to the same spot twice in a listen and Now Playing offers "Make it a Moment" for that section (ReplayDetector, capped at 30 s, never where a Moment already is)
  - Jump to the Moment asks which one when a song has several
- [x] **Phone feedback, round 1** (built, not yet tried on the phone): song title is one line that scrolls when too long; Moment controls use the theme's accent (spark kept for the reaction effects only); Moment settings rebuilt as two pages (Timing: big Start/End, one row of fine steps for the selected end; Feel: name, run-up, boost, global switch), delete is an icon in the header; boost moved from LoudnessEnhancer (ignored on the phone) to MomentGainProcessor in ExoPlayer's audio sink with a soft limiter, max raised to +50% loudness (≈ +5.8 dB) after a phone test; confirmed working on the phone (gain applied on the real audio stream). Also: mini-player kept clear of the navigation bar on Search and Your Moments
- [x] **Library folders** (fixes WhatsApp audio in the library: Android marks it as music). The library goes by folder; messaging apps, recorders and system sounds start out off; the Folders tab lists every folder with a switch (phone: 185 → 163 songs, toggling works)
- [x] Now Playing fits short screens: the cover shrinks so a liner note or replay suggestion never pushes the bottom row off (phone)
- [x] App name on the launcher is now just "Momenta"; the full name shows on the first-run screen and at the bottom of Appearance (with the version)
- [x] **Startup intro** (seen on the phone). On a cold start the bars fade in and, once the library has loaded (2 s at most), the list rows fly up from below the screen into place, the top one first, stacking into the list; graphicsLayer only, touches work at once. Android 12+: the launch screen shows the logo on the window color; as it goes the app takes its icon bounds (setOnExitAnimationListener) and glides the logo in 0.8 s to the title bar, beside the tab name, shifting from the launcher colors to the theme. Not on rotation or coming back to the app
- [x] **The Now Playing cover follows the queue** (tried on the phone). Skips slide the old cover out left as the new one comes in from the right, going back slides the other way (a back within 2 s sets the direction; everything else, a song ending included, moves forward). Drag the cover: right to left skips, left to right goes back a song (always a song, never a restart); past 30% of the width or a flick commits, otherwise it springs back; it tilts a little as it moves and resists at either end of the queue
- [x] **Themes pinned to albums** (built, not yet tried on a device). Palette button on an album: a built-in theme, "my theme as it is now", or none. While a song from it is the current song the app wears that theme, easing over in 0.9 s, and goes back after. Albums keyed by title + folder (AlbumKey), so pins survive rescans. **Song themes** (built, not yet tried on a device): "Song theme" in every song menu pins a theme to one song (keyed by folder + file name), and it wins over its album's
- [x] **Liner notes** (built, not yet tried on a device). "Liner note" in every song menu; "Add a liner note" under an album's header. Now Playing shows the song's note (else the album's) in italics under the artist. DB v4 (liner_notes, auto-migration)
- [x] **Aura profile** (tried on the phone). Sparkle in the tab bar opens Your Aura: current era (the album with ≥10 min and ≥20% of the last 30 days, named without "OST"/"(Deluxe)"), listening time, time in hype (each Moment's length × times heard through), songs heard, Moments you keep hearing, most played, top artists (split on commas), eras by month (once there are two), on this day in earlier years. Folders left out of the library are left out here too. Share card: story-shaped, drawn in the current theme, recorded from the screen into a PNG in cache/shared and handed to the share sheet via FileProvider (no INTERNET)
- [x] **Sharper Aura card** (built, not yet tried on a device): the share picture is the card's draw calls replayed at 1080 px wide (1080×1800), not the preview's pixels
- [x] **Smart playlists** (phone). "Kept for you" at the top of Playlists: On repeat (2+ counted listens in 14 days), Most played, Recently added, Forgotten favourites (3+ listens, none in 60 days), Never played; a listen counts at 30 s or the end. Save as a normal playlist
- [x] **Sorting** (phone). Songs and each playlist: name, artist, album, date added, length, file size, time listened, times played, last played, Moments, Moments heard; ascending or descending; remembered per list (DataStore "sorting"). Playlists default to manual order; drag only in manual ascending
- [x] **Home-screen widget** (phone). RemoteViews, no Glance. Buttons are media-button intents to the service (start it in the foreground from a closed app); the bolt goes through a receiver to the running service. Note: right after a force-stop the first tap does nothing (Android cancels the PendingIntents until the widget refreshes)
- [x] **Moment clips** (phone, tall clip). A video from the photo picker (persistable grant), silent and looping during the Moment. In the cover (default; the cover takes the clip's shape) or behind the app. DB v5 clip_uri, v6 clip_behind. 16:9 in the cover not yet seen on the phone
- [x] **Sharper covers** (phone). Above 384 px the embedded picture is read via MediaMetadataRetriever; MediaStore thumbnails are capped near 512×384. The test files' art is 1280×720, so square covers top out at 720 px
- Dropped for now: **Lyrics** (embedded tags and `.lrc` files). Too much work for a library with no lyrics in it yet

### Phase 9: Release → v1.0
- [x] Run the full manual checklist in KICKOFF.md on a real device (Galaxy A54, 2026-11-19: 8, 9, 12, 13 and both new features run over USB; the rest run by the owner)
- [x] Signed release APK attached to a GitHub Release, `v1.0.0` tag (new keystore momenta-release-v1.jks, cert SHA-256 e0daa244…98ad2c)

## Post-v1 (unordered, pick by mood)

- **M3U import/export:** playlists portable to other players and a PC
- **Android Auto:** `MediaLibraryService` browse tree; Media3 makes this mostly additive
- **Equalizer / bass boost:** system `Equalizer` effect on the audio session
- **ReplayGain / volume normalization**
- **Crossfade**
- **Theming from album art** (palette-based Now Playing)
- **Store distribution** (F-Droid fits the no-network ethos better than Play)
