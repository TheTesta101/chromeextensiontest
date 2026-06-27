# YouTube Transcript Cleaner

A tiny, personal-use Chrome extension (Manifest V3) for YouTube video pages.
When you open a video's transcript panel, a floating **📋 Copy transcript**
button appears in the bottom-right corner. Click it and the extension:

- extracts the visible transcript text,
- removes timestamps,
- joins YouTube's broken per-segment lines into normal sentences,
- groups the sentences into readable paragraphs, and
- copies the cleaned text to your clipboard.

## Install (load unpacked)

1. Open `chrome://extensions` in Chrome.
2. Toggle **Developer mode** on (top-right).
3. Click **Load unpacked** and select this folder.
4. The extension is now active on `https://www.youtube.com`.

## Usage

1. Open any YouTube video that has a transcript.
2. Open the transcript: click the **…more** under the video → **Show transcript**
   (or the transcript button in the description).
3. The floating **📋 Copy transcript** button appears while the panel is open.
4. Click it — the button shows **✓ Copied!** and the cleaned transcript is on
   your clipboard, ready to paste.

If no transcript is detected, the button briefly shows **No transcript found**.

## Notes

- No build step and no dependencies — plain JS/CSS.
- The transcript DOM selectors target YouTube's current markup with fallbacks.
  If YouTube changes its layout and extraction stops working, the selectors in
  `content.js` (`PANEL_SELECTORS` and `SEGMENT_SELECTORS`) are the place to update.
- Paragraph length defaults to ~4 sentences; change `sentencesPerParagraph` in
  `content.js` to taste.
