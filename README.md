# Mixmatch

Find tracks that actually mix together.

Give it a song. Mixmatch reads that song's tempo and musical key straight from
the audio, finds other tracks in the same lane at a compatible tempo, and
suggests which settings to pick in Spotify's **Edit transition** panel —
Volume, EQ, Filter and Effects — with the reasoning behind each suggestion.

Works for any genre. Nothing is hardcoded: tempo, key and genre all come from
whatever track you start with.

No API keys required.

## Requirements

- Node.js 20+
- `ffmpeg` on your PATH — used to decode audio for key detection

```bash
brew install ffmpeg
```

## Getting it running

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000.

## Using it

1. Search for the track you're mixing **out of**.
2. Pick it. Mixmatch analyses its preview and detects the BPM and Camelot key.
3. Browse the ranked matches — each is scored on tempo and key compatibility.
4. Open any match to see its transition recipe and why it works.

Two optional controls:

- **Tempo window** — how far from your BPM to search. Past ±6% the pitch shift
  starts to colour vocals.
- **Deep scan** — Deezer has no tempo for about half its catalogue, so those
  tracks are invisible by default. This analyses their audio to recover them.
  Noticeably more results, noticeably slower.

If the detected key ever looks wrong, type the Camelot code Spotify displays
into the seed key field to override it.

## Where the data comes from

Spotify deprecated its `/audio-features` endpoint for new apps in November 2024,
so none of this comes from Spotify.

- **Deezer** — search, artwork, previews, popularity, tempo, and the
  related-artist graph used for genre matching. Keyless.
- **Local analysis** — musical key, and tempo where Deezer has none. Runs
  ffmpeg + [essentia.js](https://mtg.github.io/essentia.js/) over the 30-second
  preview. Cached in `.cache/analysis.json`.

## Licence

The code in this repo is under the [MIT licence](LICENSE).

It depends on essentia.js, which is AGPLv3. Fine for local use; if you deploy
the app publicly, that licence requires you to offer the source of the whole
app, including your own changes.
