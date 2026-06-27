/**
 * YouTube Transcript Cleaner
 *
 * Shows a floating button while a transcript panel is open on a YouTube video
 * page. Clicking it extracts the visible transcript, strips timestamps, joins
 * the broken per-line fragments into readable sentence-based paragraphs, and
 * copies the result to the clipboard.
 *
 * Extraction is intentionally class-name independent: YouTube (and some
 * extensions) render the transcript with varying markup, so instead of relying
 * on specific element names we locate the on-screen timestamp "chips"
 * (e.g. "0:11", "1:02:03") outside the video player, group them into the
 * densest cluster (= the transcript list), and read each line's text.
 */

(function () {
  "use strict";

  const BTN_ID = "ytcc-copy-btn";
  const DEFAULT_LABEL = "📋 Copy transcript";

  // Matches a standalone timestamp chip like "0:11", "12:34", or "1:02:03".
  const TIMESTAMP_ONLY = /^\s*\d{1,2}:\d{2}(?::\d{2})?\s*$/;
  // Strips a leading timestamp from a line of text.
  const LEADING_TIMESTAMP = /^\s*\d{1,2}:\d{2}(?::\d{2})?\s*/;

  // ---- Transcript detection / extraction ------------------------------------

  // Collect the timestamp "chips" that belong to a transcript (not the video
  // player scrubber, tooltips, or chapter markers).
  function getTimestampChips() {
    const chips = [];
    const all = document.querySelectorAll("div, span, yt-formatted-string, a, p");
    for (const el of all) {
      if (el.children.length !== 0) continue; // leaf nodes only
      if (!TIMESTAMP_ONLY.test(el.textContent || "")) continue;
      if (el.closest(".html5-video-player")) continue; // player scrubber/time
      if (el.closest(".ytp-tooltip")) continue; // hover tooltip
      if (
        el.closest(
          "#chapters, ytd-macro-markers-list-renderer, ytd-chapter-renderer, ytd-macro-markers-list-item-renderer"
        )
      ) {
        continue; // chapter list
      }
      chips.push(el);
    }
    return chips;
  }

  // For a timestamp chip, find the segment "row": the largest ancestor that
  // still contains exactly this one timestamp chip. That row holds the chip
  // plus its line of text.
  function rowForChip(chip, allChips) {
    let row = chip;
    while (row.parentElement && row.parentElement !== document.body) {
      const parent = row.parentElement;
      let count = 0;
      for (const c of allChips) {
        if (parent.contains(c)) {
          count++;
          if (count > 1) break;
        }
      }
      if (count > 1) break; // going higher would merge multiple segments
      row = parent;
    }
    return row;
  }

  // Returns an array of cleaned transcript line strings (timestamps removed),
  // or [] if no transcript is found.
  function getTranscriptLines() {
    // Fast path: classic YouTube transcript segments, if present.
    const native = document.querySelectorAll("ytd-transcript-segment-renderer");
    if (native.length) {
      return [...native]
        .map((s) =>
          (s.textContent || "")
            .replace(/\s+/g, " ")
            .replace(LEADING_TIMESTAMP, "")
            .trim()
        )
        .filter(Boolean);
    }

    // Generic path: locate timestamp chips and read their rows.
    const chips = getTimestampChips();
    if (chips.length < 3) return [];

    // Group rows by their parent (the list container) and keep the largest
    // group — that is the transcript, as opposed to any other timestamped UI.
    const groups = new Map();
    for (const chip of chips) {
      const row = rowForChip(chip, chips);
      const key = row.parentElement || row;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    let bestRows = [];
    for (const rows of groups.values()) {
      if (rows.length > bestRows.length) bestRows = rows;
    }
    if (bestRows.length < 3) return [];

    // De-duplicate rows (a chip can resolve to the same row) while preserving
    // DOM order.
    const seen = new Set();
    const lines = [];
    for (const row of bestRows) {
      if (seen.has(row)) continue;
      seen.add(row);
      const text = (row.textContent || "")
        .replace(/\s+/g, " ")
        .replace(LEADING_TIMESTAMP, "")
        .trim();
      if (text) lines.push(text);
    }
    return lines;
  }

  // Cheap check used for showing/hiding the button (no full DOM scan).
  function transcriptPanelOpen() {
    const panel = document.querySelector(
      'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-searchable-transcript"]'
    );
    if (panel) {
      const vis = (panel.getAttribute("visibility") || "").toUpperCase();
      // Present and not explicitly hidden => treat as open.
      return !vis.includes("HIDDEN") && !panel.hasAttribute("hidden");
    }
    // Fallback signals.
    if (document.querySelector("ytd-transcript-segment-renderer")) return true;
    return false;
  }

  // ---- Cleaning -------------------------------------------------------------

  // Join broken transcript lines into continuous text, then group into
  // sentence-based paragraphs.
  function cleanTranscript(lines, sentencesPerParagraph = 4) {
    const joined = lines.join(" ").replace(/\s+/g, " ").trim();
    if (!joined) return "";

    // Split into sentences at . ! ? (optionally followed by a closing
    // quote/bracket) when followed by whitespace + a likely sentence start.
    const sentences = joined
      .replace(/([.!?]+["'”’)\]]?)\s+(?=[A-Z0-9"'“‘(\[])/g, "$1\n")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    const paragraphs = [];
    for (let i = 0; i < sentences.length; i += sentencesPerParagraph) {
      paragraphs.push(sentences.slice(i, i + sentencesPerParagraph).join(" "));
    }
    return paragraphs.join("\n\n");
  }

  // ---- Clipboard ------------------------------------------------------------

  async function copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.top = "-9999px";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        return ok;
      } catch (e) {
        return false;
      }
    }
  }

  // ---- Button ---------------------------------------------------------------

  let flashTimer = null;

  function flash(button, message, isError) {
    button.textContent = message;
    button.classList.toggle("ytcc-error", !!isError);
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      button.textContent = DEFAULT_LABEL;
      button.classList.remove("ytcc-error");
    }, 2000);
  }

  async function onClick(button) {
    const lines = getTranscriptLines();
    if (!lines.length) {
      flash(button, "No transcript found", true);
      return;
    }
    const cleaned = cleanTranscript(lines);
    const ok = await copyToClipboard(cleaned);
    flash(button, ok ? "✓ Copied!" : "Copy failed", !ok);
  }

  function ensureButton() {
    let button = document.getElementById(BTN_ID);
    if (button) return button;
    button = document.createElement("button");
    button.id = BTN_ID;
    button.type = "button";
    button.textContent = DEFAULT_LABEL;
    button.className = "ytcc-copy-btn ytcc-hidden";
    button.addEventListener("click", () => onClick(button));
    document.body.appendChild(button);
    return button;
  }

  function updateButtonVisibility() {
    const button = ensureButton();
    button.classList.toggle("ytcc-hidden", !transcriptPanelOpen());
  }

  // ---- Keep the button in sync with the SPA ---------------------------------

  let debounceTimer = null;
  function scheduleUpdate() {
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      updateButtonVisibility();
    }, 250);
  }

  const observer = new MutationObserver(scheduleUpdate);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["visibility", "hidden"],
  });

  // Lightweight safety-net poll, in case a mutation is missed (SPA nav, etc.).
  setInterval(updateButtonVisibility, 1500);

  updateButtonVisibility();
})();
