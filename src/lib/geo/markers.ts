/**
 * Workplace markers in location strings (client-safe, no datasets): detects and
 * strips "Remote", "Hybrid", "On-site", "Anywhere/Worldwide", "Multiple locations",
 * office/HQ noise and time-zone fragments so the remainder is a place name.
 *   "Remote - US" → { rest: "US", remote }      "Anywhere in Europe" → { rest: "Europe", worldwide }
 *   "Hybrid - New York, NY" → { rest: "New York, NY", hybrid }   "Remote (US time zones)" → { rest: "", remote }
 * OWNER: geo agent (L1a).
 */

/* ------------------------------------------------------------------ */

const HYBRID_RE = /\bhybrid\b(?:[- ](?:remote|work(?:ing)?|model|role|position|setup))?/gi;
const REMOTE_RE =
  /\b(?:(?:fully|100\s?%|full[- ]?time|permanently|partially|partly)\s+)?(?:remote(?:ly)?|work(?:ing)?\s+from\s+(?:home|anywhere)|wfh|wfa|home[- ]?based|home[- ]?office|homeoffice|tele-?commut\w*|tele-?work\w*|virtual|distributed)\b(?:[- ](?:first|friendly|ok|eligible|possible|available|option|work))?/gi;
const WORLDWIDE_RE = /\b(?:worldwide|world[- ]wide|anywhere(?:\s+in\s+the\s+world)?|global(?:ly)?|everywhere|location[- ]independent|planet\s+earth)\b/gi;
const ONSITE_RE = /\b(?:on[- ]?site|in[- ]office|in[- ]person|office[- ]based)\b(?:[- ]only)?/gi;
const UNKNOWN_RE =
  /\b(?:multiple|various|several|many|numerous|different|all|other)\s+(?:locations?|cities|offices|sites|countries|places|regions|states)\b|\b(?:see|refer\s+to)\s+(?:the\s+)?(?:job\s+)?(?:description|posting)\b|\b(?:tbd|tba|n\/a|unspecified|to\s+be\s+(?:determined|confirmed)|flexible(?:\s+location)?|nationwide|countrywide|any\s+location|locations?)\b/gi;
const NOISE_RE = /\b(?:head\s*quarters|hq|head\s+office|main\s+office|offices?|campus)\b/gi;
const TIMEZONE_RE =
  /\b(?:time\s*zones?|timezones?|tz|utc|gmt|cet|cest|eet|eest|wet|est|edt|cst|cdt|mst|mdt|pst|pdt|ist|aest|aedt|hours?\s+overlap)\b|[+±]\s*\/?-?\s*\d/i;
const LEAD_FILLER_RE = /^(?:[\s\-–—:,;/|.+&]+|(?:in|within|from|across|throughout|inside|for|at)\s+)/i;
const TRAIL_FILLER_RE =
  /(?:[\s\-–—:,;/|+&]+|[\s\-]+(?:only|based|preferred|required|residents?|candidates?|applicants?|eligible|ok|okay|allowed)\.?)$/i;

export interface Markers {
  rest: string;
  remote: boolean;
  hybrid: boolean;
  onsite: boolean;
  worldwide: boolean;
}

const WORLDWIDE_TEST_RE = /\b(?:worldwide|world[- ]wide|anywhere|global(?:ly)?|everywhere|location[- ]independent|planet\s+earth|wfa)\b/i;

/**
 * Cheap pre-check: does the string contain anything any of the patterns above could touch?
 * Plain place strings ("Berlin, Germany") skip the dozen replace passes.
 */
const ANY_MARKER_RE =
  /remote|hybrid|site|office|person|home|wfh|wfa|tele|virtual|distribut|world|anywhere|global|everywhere|independent|planet|multiple|various|several|many|numerous|different|\ball\b|other|\bsee\b|refer|tbd|tba|n\/a|unspecified|determined|confirmed|flexible|nationwide|countrywide|location|quarter|\bhq\b|campus|zone|\btz\b|utc|gmt|\b[a-z]{1,2}st\b|\b[cew]e?e?t\b|\b[a-z]?[cemp]dt\b|overlap|[+±]|only|based|preferred|required|resident|candidate|applicant|eligible|\bok\b|okay|allowed|[()[\]{}]|^\s*(?:in|within|from|across|throughout|inside|for|at)\s|^[\s\-–—:,;/|.+&]|[\s\-–—:,;/|+&]$/i;

/** Strip remote/hybrid/on-site/"anywhere"/noise words, report which were present. */
export function extractMarkers(segment: string): Markers {
  if (!ANY_MARKER_RE.test(segment)) {
    return { rest: segment.replace(/\s+/g, ' ').trim(), remote: false, hybrid: false, onsite: false, worldwide: false };
  }
  let remote = false;
  let hybrid = false;
  let onsite = false;
  // Tested on the original text: "work from anywhere" is both a remote and a worldwide marker.
  let worldwide = WORLDWIDE_TEST_RE.test(segment);
  let s = ` ${segment} `;
  s = s.replace(HYBRID_RE, () => ((hybrid = true), ' '));
  s = s.replace(REMOTE_RE, () => ((remote = true), ' '));
  s = s.replace(WORLDWIDE_RE, () => ((worldwide = true), ' '));
  s = s.replace(ONSITE_RE, () => ((onsite = true), ' '));
  s = s.replace(UNKNOWN_RE, ' ').replace(NOISE_RE, ' ');
  // Drop time-zone fragments ("US time zones", "(EST)", "CET +/- 2h") — they are not places.
  s = s
    .split(/([(),;[\]])/)
    .map((piece) => (TIMEZONE_RE.test(piece) ? ' ' : piece))
    .join('');
  s = s.replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 6; i++) {
    const next = s.replace(LEAD_FILLER_RE, '').replace(TRAIL_FILLER_RE, '').trim();
    if (next === s) break;
    s = next;
  }
  // Unbalanced leftovers such as "(EMEA" or "UK)".
  s = s.replace(/^[([{]\s*([^()]*)$/, '$1').replace(/^([^()]*?)\s*[)\]}]$/, '$1').trim();
  if (/^[([{]\s*(.*?)\s*[)\]}]$/.test(s)) s = s.slice(1, -1).trim();
  return { rest: s, remote, hybrid, onsite, worldwide };
}

