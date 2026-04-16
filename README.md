# YouTube Dictation MVP

A minimal project that turns a YouTube URL into sentence-by-sentence dictation practice.

## Features

- Paste YouTube URL
- Fetch English transcript (if available)
- Auto segment transcript into sentence chunks
- Play sentence range in embedded YouTube player
- Input your dictation and get instant accuracy score

## Run

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## API

- `POST /api/transcript`
- Body: `{ "url": "https://www.youtube.com/watch?v=..." }`

Returns segmented subtitle items with start/end time.

## Notes

- This MVP depends on publicly available YouTube transcripts.
- For videos without subtitles, add ASR fallback (e.g. Whisper) in async jobs.

## Use with Clash Verve (macOS)

If browser can access YouTube but `POST /api/transcript` still fails, your Node process is not using proxy.

Start dev server with proxy:

```bash
YOUTUBE_PROXY_URL=http://127.0.0.1:7890 npm run dev
```

If your Clash proxy is SOCKS5:

```bash
YOUTUBE_PROXY_URL=socks5://127.0.0.1:7890 npm run dev
```

You can also persist it in shell config (`~/.zshrc`):

```bash
export YOUTUBE_PROXY_URL=http://127.0.0.1:7890
```

This repo includes `.env.local` with:

```bash
YOUTUBE_PROXY_URL=http://127.0.0.1:7897
```

So you can run `npm run dev` directly unless your Clash port changes.
