/**
 * Content validation utilities for regulation text.
 *
 * The MOJ portal is a Nuxt SPA. When the scraper captures its loading state
 * instead of waiting for the client-side render to complete, the extracted
 * text is something like ". البوابة القانونية Loading..." — the portal shell,
 * not actual regulation content.
 *
 * These helpers detect such placeholder content so it can be rejected at
 * ingestion time and skipped when serving to users.
 */

/**
 * Strip zero-width and invisible Unicode characters that can slip into
 * Arabic text scraping and defeat simple pattern matches.
 */
function stripInvisibleChars(text: string): string {
  // Zero-width space, zero-width joiner, zero-width non-joiner,
  // LTR/RTL marks, soft-hyphen, BOM, word-joiner, and other
  // invisible formatting characters.
  return text.replace(/[\u200B-\u200F\u00AD\u2060\uFEFF\u061C\u2028\u2029]/g, "");
}

/**
 * Returns `true` when the text looks like a MOJ SPA loading placeholder,
 * WAF/CDN block page, or is otherwise too short/empty to be real content.
 */
export function isLoadingPlaceholder(text: string): boolean {
  const normalized = stripInvisibleChars(text)
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  if (!normalized) return true;

  // Strip known changesSummary prefixes that the monitor/sync prepends.
  // These are not real content and can mask the loading shell underneath.
  const withoutChangesSummary = normalized
    .replace(
      /^(detected (?:automatic )?source (?:content|metadata)(?:\s+(?:and\s+metadata|change))?\s*(?:update\s+)?(?:from moj listing sync|during synchronization)?\.?\s*)/i,
      ""
    )
    .replace(
      /^(initial (?:version )?(?:captured baseline from source|extracted from moj source)\.?\s*)/i,
      ""
    )
    .trim();

  // If stripping the prefix leaves nothing meaningful, it's invalid
  if (!withoutChangesSummary) return true;

  // Check both the original text and the stripped version
  const candidates = [normalized, withoutChangesSummary];

  for (const candidate of candidates) {
    // Exact loading-shell patterns (with optional leading dots/punctuation)
    if (/^[.\s]*البوابة القانونية\s*loading\.{0,3}\s*$/i.test(candidate))
      return true;
    if (/^[.\s]*loading\.{0,3}\s*$/i.test(candidate)) return true;
    // Just the portal name with no real content
    if (/^[.\s]*البوابة القانونية[.\s]*$/i.test(candidate)) return true;

    // Short text containing known SPA/portal markers
    const hasPortalMarkers =
      /البوابة القانونية|legal portal|loading|nuxt-loading|__nuxt__/i.test(
        candidate
      );
    if (hasPortalMarkers && candidate.length < 350) return true;
  }

  // WAF / access-denied patterns
  const blockedPatterns = [
    /request rejected/i,
    /requested url was rejected/i,
    /support id\s*:\s*\d{8,}/i,
    /please consult with your administrator/i,
    /\[go back\]/i,
    /access denied/i,
    /forbidden/i,
    /تم رفض الطلب/i,
    /تم حظر/i,
  ];
  if (blockedPatterns.some((p) => p.test(normalized))) return true;

  return false;
}
