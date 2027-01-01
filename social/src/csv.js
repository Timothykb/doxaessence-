// Reads spreadsheet exports, including Meta Business Suite > Insights > Content > Export.
export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const head = text.slice(0, text.indexOf('\n') + 1 || undefined), sep = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter(r => r.some(x => x.trim()));
}
const HEADERS = {
  published_at: ['publish time', 'published', 'date', 'datum', 'publicatietijd', 'publicatietijdstip', 'tijdstip van publicatie', 'published_at'],
  caption: ['description', 'caption', 'beschrijving', 'bijschrift'], format: ['post type', 'type', 'format', 'berichttype', 'type bericht'],
  permalink: ['permalink', 'link', 'url', 'permanente link'], duration_sec: ['duration (sec)', 'duration', 'duur (sec.)', 'duur (sec)', 'duur', 'seconds'],
  views: ['views', 'weergaven'], reach: ['reach', 'bereik'], likes: ['likes', 'vind-ik-leuks', 'likes and reactions'], comments: ['comments', 'opmerkingen', 'reacties'],
  shares: ['shares', 'deelacties', 'keren gedeeld'], saves: ['saves', 'saved', 'opgeslagen', 'keren opgeslagen'], follows: ['follows', 'volgers', 'follows gained'], hook: ['hook'], topic: ['topic', 'onderwerp'], category: ['category', 'categorie'],
};
const FORMAT = [[/reel/i, 'REEL'], [/carousel|carrousel/i, 'CAROUSEL'], [/story|verhaal/i, 'STORY'], [/video/i, 'VIDEO'], [/image|photo|foto|afbeelding/i, 'IMAGE']];
function toDate(v) {
  const m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?/);
  if (!m) return v;
  let [, a, b, y, h = '12', min = '00'] = m;
  // Meta writes month first with slashes; day first is used when the first number cannot be a month, or with - and .
  const dayFirst = Number(a) > 12 || !v.includes('/'); if (dayFirst) [a, b] = [b, a];
  const d = new Date(Number(y), Number(a) - 1, Number(b), Number(h), Number(min));
  return Number.isNaN(+d) ? v : d.toISOString();
}
export function rowsFromCsv(text) {
  const [head = [], ...body] = parseCsv(text), map = {};
  head.forEach((h, i) => { const k = h.trim().toLowerCase(); for (const [f, names] of Object.entries(HEADERS)) if (names.includes(k) && !(f in map)) map[f] = i; });
  if (!('published_at' in map)) throw new Error('No column with the publishing date was found. Name it “Publish time” or “Date”.');
  const number = v => v.replace(/[\s%]/g, '').replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.');
  return { columns: Object.keys(map), rows: body.map(r => {
    const o = Object.fromEntries(Object.entries(map).map(([k, i]) => [k, (r[i] ?? '').trim()]));
    o.published_at = toDate(o.published_at); o.format = FORMAT.find(([re]) => re.test(o.format || ''))?.[1] || (Number(o.duration_sec) > 0 ? 'REEL' : 'IMAGE');
    for (const k of ['views', 'reach', 'likes', 'comments', 'shares', 'saves', 'follows', 'duration_sec']) if (k in o) o[k] = o[k] === '--' ? '' : number(o[k]);
    if (o.duration_sec === '0') o.duration_sec = '';
    return o;
  }) };
}
