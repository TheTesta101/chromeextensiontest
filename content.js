/**
 * YouTube Transcript Cleaner
 *
 * Shows a floating button while YouTube's transcript panel is open. Clicking it
 * extracts the visible transcript, strips timestamps, joins the broken per-segment
 * lines into readable sentence-based paragraphs, and copies the result to the
 * clipboard.
 */

(function () {
  "use strict";

  const BTN_ID = "ytcc-copy-btn";
  const DEFAULT_LABEL = "📋 Copy transcript";

  // ---- DOM selectors (best-effort against current YouTube markup) -----------

  const PANEL_SELECTORS = [
    'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-searchable-transcript"]',
    "ytd-transcript-segment-list-renderer",
    "ytd-transcript-renderer",
  ];

  const SEGMENT_SELECTORS = [
    "ytd-transcript-segment-renderer .segment-text",
    "ytd-transcript-segment-renderer yt-formatted-string.segment-text",
    ".ytd-transcript-segment-renderer .segment-text",
  ];

  // ---- Panel detection ------------------------------------------------------

  function isElementVisible(el) {
    if (!el) return false;
    // Engagement panels toggle a `visibility` attribute and hidden attribute.
    const visAttr = el.getAttribute && el.getAttribute("visibility");
    if (visAttr && visAttr.includes("HIDDEN")) return false;
    if (el.hasAttribute && el.hasAttribute("hidden")) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getVisiblePanel() {
    for (const sel of PANEL_SELECTORS) {
      const el = document.querySelector(sel);
      if (el && isElementVisible(el)) return el;
    }
    return null;
  }

  // ---- Extraction -----------------------------------------------------------

  // Strip a leading timestamp like "1:23", "12:34", or "1:02:03" from a line.
  const LEADING_TIMESTAMP = /^\s*\d{1,2}:\d{2}(?::\d{2})?\s*/;

  function getSegmentTexts() {
    let nodes = [];
    for (const sel of SEGMENT_SELECTORS) {
      nodes = Array.from(document.querySelectorAll(sel));
      if (nodes.length) break;
    }
    return nodes
      .map((n) => (n.textContent || "").replace(LEADING_TIMESTAMP, "").trim())
      .filter((t) => t.length > 0);
  }

  // ---- Cleaning -------------------------------------------------------------

  /**
   * Join broken transcript lines into continuous text, then group into
   * sentence-based paragraphs.
   */
  function cleanTranscript(lines, sentencesPerParagraph = 4) {
    // Join all segments and normalize whitespace into one continuous string.
    const joined = lines.join(" ").replace(/\s+/g, " ").trim();
    if (!joined) return "";

    // Split into sentences at . ! ? (optionally followed by closing quotes/brackets)
    // when the punctuation is followed by whitespace + a likely sentence start.
    const sentences = joined
      .replace(/([.!?]+["'”’)\]]?)\s+(?=[A-Z0-9"'“‘(\[])/g, "$1\n")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    // Group sentences into paragraphs separated by blank lines.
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
      // Fallback for contexts where the async clipboard API is blocked.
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
    const lines = getSegmentTexts();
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
    const panelOpen = !!getVisiblePanel();
    button.classList.toggle("ytcc-hidden", !panelOpen);
  }

  // ---- Observe the SPA for panel open/close ---------------------------------

  let debounceTimer = null;
  function scheduleUpdate() {
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      updateButtonVisibility();
    }, 250);
  }

  const observer = new MutationObserver(scheduleUpdate);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["visibility", "hidden"],
  });

  // Initial check (in case the panel is already open on load).
  updateButtonVisibility();
})();
