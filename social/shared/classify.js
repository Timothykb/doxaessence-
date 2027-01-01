// Rule-based labels. They are a first guess: AI labels replace them, and a manual label always wins.
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function guessCategory(text, categories) {
  const t = (text || '').toLowerCase();
  let best = null, bestScore = 0;
  for (const c of categories) {
    if (c.archived) continue;
    let score = 0;
    for (const k of (c.keywords || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)) {
      if (new RegExp(`(^|[^\\p{L}])${escape(k)}(?=$|[^\\p{L}])`, 'u').test(t)) score += k.includes(' ') ? 2 : 1;
    }
    if (score > bestScore) { best = c; bestScore = score; }
  }
  return best?.id ?? null;
}

/** First sentence or line of the caption. Instagram does not expose the spoken or on-screen hook. */
export function firstLine(caption) {
  const line = (caption || '').split('\n').map(s => s.trim()).find(s => s && !/^[#@.\-–—\s]+/.test(s)) || '';
  const sentence = line.match(/^.{12,}?[.!?…](?=\s|$)/u)?.[0] || line;
  return sentence.length > 140 ? `${sentence.slice(0, 137).trimEnd()}…` : sentence;
}

export const HOOK_TYPES = ['Question', 'Number or list', 'How-to', 'Personal story', 'Direct address', 'Contrast or opinion', 'Statement', 'No text hook'];
export function guessHookType(hook) {
  const h = (hook || '').toLowerCase().trim();
  if (!h) return 'No text hook';
  if (/\?/.test(h)) return 'Question';
  if (/^(how to|how i|hoe )/.test(h)) return 'How-to';
  if (/^\d+\b|\b\d+ (things|ways|tips|lessons|reasons|dingen|manieren|lessen|redenen|stappen)\b/.test(h)) return 'Number or list';
  if (/\b(unpopular|stop met|stop |nobody|niemand|actually|eigenlijk|niet|don't|never|nooit)\b/.test(h)) return 'Contrast or opinion';
  if (/^(ik|i|i'm|my|mijn|toen|when i|we|wij)\b/.test(h)) return 'Personal story';
  if (/\b(you|your|je|jij|jouw|jullie)\b/.test(h)) return 'Direct address';
  return 'Statement';
}
