/**
 * YouTube Transcript Cleaner
 *
 * Shows a floating button on YouTube video (/watch) pages. Clicking it extracts
 * the open transcript, strips timestamps, joins the broken per-line fragments
 * into readable sentence-based paragraphs, and copies the result to the
 * clipboard.
 *
 * Robustness notes:
 * - The button is always shown on /watch pages, so it never depends on
 *   correctly detecting the transcript panel's markup.
 * - Extraction tries several strategies (native segments, parsing the
 *   transcript panel's text, and a generic timestamp-cluster scan) and pierces
 *   shadow DOM, because the transcript can be rendered with varying markup.
 * - If nothing is found, the button reports what it saw so the problem can be
 *   diagnosed without using the dev console.
 */

(function () {
  "use strict";

  const BTN_ID = "ytcc-copy-btn";
  const DEFAULT_LABEL = "📋 Copy transcript";

  const TIMESTAMP_ONLY = /^\s*\d{1,2}:\d{2}(?::\d{2})?\s*$/;
  const LEADING_TIMESTAMP = /^\s*\d{1,2}:\d{2}(?::\d{2})?\s*/;

  const TRANSCRIPT_PANEL_SEL =
    'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-searchable-transcript"]';

  // Containers whose timestamps are NOT transcript lines.
  const EXCLUDE_SEL = [
    ".html5-video-player",
    ".ytp-tooltip",
    "#chapters",
    "ytd-macro-markers-list-renderer",
    "ytd-chapter-renderer",
    "ytd-thumbnail",
    "ytd-thumbnail-overlay-time-status-renderer",
    "ytd-compact-video-renderer",
    "ytd-rich-item-renderer",
    "ytd-video-renderer",
    "ytd-reel-item-renderer",
    "ytd-playlist-panel-video-renderer",
  ].join(", ");

  // ---- DOM helpers (shadow-DOM aware) ---------------------------------------

  // Query all elements matching `selector`, descending through shadow roots.
  function deepQueryAll(selector) {
    const results = [];
    const roots = [document];
    const seenRoots = new Set();
    while (roots.length) {
      const root = roots.shift();
      if (seenRoots.has(root)) continue;
      seenRoots.add(root);
      let all;
      try {
        all = root.querySelectorAll("*");
      } catch (e) {
        continue;
      }
      for (const el of all) {
        if (el.shadowRoot) roots.push(el.shadowRoot);
      }
      let matches;
      try {
        matches = root.querySelectorAll(selector);
      } catch (e) {
        matches = [];
      }
      for (const el of matches) results.push(el);
    }
    return results;
  }

  function cleanLine(text) {
    return (text || "")
      .replace(/\s+/g, " ")
      .replace(LEADING_TIMESTAMP, "")
      .trim();
  }

  // ---- Extraction strategies ------------------------------------------------

  // Strategy A: classic YouTube transcript segments.
  function fromNativeSegments() {
    const segs = deepQueryAll("ytd-transcript-segment-renderer");
    return segs.map((s) => cleanLine(s.textContent)).filter(Boolean);
  }

  // Parse "TS text TS text ..." blobs into the text pieces between timestamps.
  function parseTimestampedText(raw) {
    const t = (raw || "").replace(/\s+/g, " ").trim();
    const re = /(\d{1,2}:\d{2}(?::\d{2})?)\s+(.*?)(?=\s\d{1,2}:\d{2}(?::\d{2})?\s|$)/g;
    const out = [];
    let m;
    while ((m = re.exec(t)) !== null) {
      const piece = (m[2] || "").trim();
      if (piece) out.push(piece);
    }
    return out;
  }

  // Strategy B: read the transcript panel's text directly (markup-agnostic).
  function fromPanelText() {
    const panels = deepQueryAll(TRANSCRIPT_PANEL_SEL);
    let best = [];
    for (const p of panels) {
      const lines = parseTimestampedText(p.textContent);
      if (lines.length > best.length) best = lines;
    }
    return best;
  }

  // Strategy C: find timestamp "chips" anywhere (minus player/chapters/
  // thumbnails), group them into the densest cluster, and read each row.
  function timestampChips() {
    return deepQueryAll("div, span, yt-formatted-string, a, p").filter(
      (el) =>
        el.children.length === 0 &&
        TIMESTAMP_ONLY.test(el.textContent || "") &&
        !el.closest(EXCLUDE_SEL)
    );
  }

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
      if (count > 1) break;
      row = parent;
    }
    return row;
  }

  function fromTimestampClusters() {
    const chips = timestampChips();
    if (chips.length < 3) return [];
    const groups = new Map();
    for (const chip of chips) {
      const row = rowForChip(chip, chips);
      const key = row.parentElement || row;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    let best = [];
    for (const rows of groups.values()) {
      if (rows.length > best.length) best = rows;
    }
    if (best.length < 3) return [];
    const seen = new Set();
    const lines = [];
    for (const row of best) {
      if (seen.has(row)) continue;
      seen.add(row);
      const text = cleanLine(row.textContent);
      if (text) lines.push(text);
    }
    return lines;
  }

  function getTranscriptLines() {
    let lines = fromNativeSegments();
    if (lines.length >= 3) return lines;
    lines = fromPanelText();
    if (lines.length >= 3) return lines;
    return fromTimestampClusters();
  }

  // Counts used to explain a failure to the user (no console needed).
  function diagnostics() {
    return {
      panels: deepQueryAll(TRANSCRIPT_PANEL_SEL).length,
      native: deepQueryAll("ytd-transcript-segment-renderer").length,
      chips: timestampChips().length,
    };
  }

  // ---- Cleaning -------------------------------------------------------------

  function cleanTranscript(lines, sentencesPerParagraph = 4) {
    const joined = lines.join(" ").replace(/\s+/g, " ").trim();
    if (!joined) return "";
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

  // ---- Button + toast -------------------------------------------------------

  let flashTimer = null;

  function flash(button, message, isError, ms = 2500) {
    button.textContent = message;
    button.classList.toggle("ytcc-error", !!isError);
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      button.textContent = DEFAULT_LABEL;
      button.classList.remove("ytcc-error");
    }, ms);
  }

  async function onClick(button) {
    const lines = getTranscriptLines();
    if (!lines.length) {
      const d = diagnostics();
      // Surface what we saw so the issue is diagnosable without the console.
      flash(
        button,
        `No transcript (panels:${d.panels} native:${d.native} chips:${d.chips})`,
        true,
        6000
      );
      return;
    }
    const cleaned = cleanTranscript(lines);
    const ok = await copyToClipboard(cleaned);
    flash(button, ok ? `✓ Copied ${lines.length} lines` : "Copy failed", !ok);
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

  // Always show on watch pages; never gate on transcript-panel detection.
  function updateButtonVisibility() {
    const button = ensureButton();
    const onWatch = location.pathname === "/watch";
    button.classList.toggle("ytcc-hidden", !onWatch);
  }

  // ---- Keep in sync with the SPA --------------------------------------------

  let debounceTimer = null;
  function scheduleUpdate() {
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      updateButtonVisibility();
    }, 250);
  }

  new MutationObserver(scheduleUpdate).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  window.addEventListener("yt-navigate-finish", updateButtonVisibility);
  setInterval(updateButtonVisibility, 1500);
  updateButtonVisibility();
})();
