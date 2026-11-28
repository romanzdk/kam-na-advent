import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
let helpers = {};
try { helpers = await import('../site/helpers.js'); } catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; }
const event = (id, date, startTime = null, extra = {}) => ({ id, title: id, date, startTime, town: 'Beroun', category: 'strom', status: 'confirmed', ...extra });
test('event permalinks preserve literal IDs and only share the current origin and base path', () => {
  assert.equal(typeof helpers.eventPermalink, 'function');
  for (const path of ['/', '/kam-na-advent/', '/kam-na-advent/index.html']) {
    assert.equal(helpers.eventPermalink('e-Ab_19-0', `https://example.cz${path}?query=secret&lat=49.123#other`), `https://example.cz${path}#akce=e-Ab_19-0`);
  }
  for (const id of ['', 'e-evil<script>', ' e-123', 'e-123 ', 'e-a/b', 'e-%61', null]) assert.equal(helpers.eventPermalink(id, 'https://example.cz/'), null);
  assert.equal(helpers.eventPermalink('e-test', 'javascript:alert(1)'), null);
});
test('event fragments accept exact IDs without decoding, normalizing or interpreting extra parameters', () => {
  assert.equal(typeof helpers.eventIdFromHash, 'function');
  assert.equal(helpers.eventIdFromHash('#akce=e-Ab_19-0'), 'e-Ab_19-0');
  for (const hash of ['', '#results', '#akce=', '#akce=%65-test', '#akce=e-test&lat=49', '#akce=e-test?query=x', '#akce=e-test%0A', '#akce=<img src=x>', '#akce=e-test/../../', '#akce=e-test#x', '#akce=e-test\n']) assert.equal(helpers.eventIdFromHash(hash), null, hash);
});
test('crow-flies distance validates coordinates and nearby filtering is inclusive without reordering', () => {
  assert.equal(typeof helpers.distanceKm, 'function');
  const zero = { lat: 0, lon: 0 }, east = { lat: 0, lon: 1 };
  assert(Math.abs(helpers.distanceKm(zero, east) - 111.1950802335329) < 0.000001);
  assert.equal(helpers.distanceKm(zero, zero), 0);
  for (const invalid of [null, {}, { lat: null, lon: 0 }, { lat: NaN, lon: 0 }, { lat: 91, lon: 0 }, { lat: 0, lon: 181 }]) assert.equal(helpers.distanceKm(zero, invalid), Infinity);
  const events = [{ id: 'east', location: east }, { id: 'zero', location: zero }, { id: 'unmapped' }, { id: 'invalid', location: { lat: null, lon: 0 } }];
  assert.deepEqual(helpers.nearbyEvents(events, zero, helpers.distanceKm(zero, east)).map(e => e.id), ['east', 'zero']);
  assert.deepEqual(helpers.nearbyEvents(events, zero, 25).map(e => e.id), ['zero']);
  assert.deepEqual(helpers.nearbyEvents(events, null, 50), []);
  assert.deepEqual(helpers.nearbyEvents(events, zero, -1), []);
  assert.equal(events.length, 4);
});
test('season date highlights recognize weekends and Christmas Eve without timezone shifts', () => {
  assert.deepEqual(helpers.dayHighlight('2026-11-27'), {weekend:false, holiday:null});
  assert.deepEqual(helpers.dayHighlight('2026-11-28'), {weekend:true, holiday:null});
  assert.deepEqual(helpers.dayHighlight('2026-11-29'), {weekend:true, holiday:null});
  assert.deepEqual(helpers.dayHighlight('2026-12-24'), {weekend:false, holiday:'Štědrý den'});
  assert.deepEqual(helpers.dayHighlight('2026-11-31'), {weekend:false, holiday:null});
});

test('map categories have distinct colors and shared mixed places stay neutral', () => {
  assert.equal(typeof helpers.markerCategory, 'function');
  assert.equal(helpers.markerCategory([{ category:'strom' }, { category:'strom' }]), 'strom');
  assert.equal(helpers.markerCategory([{ category:'strom' }, { category:'trhy' }]), 'mixed');
  assert.equal(helpers.markerCategory([{ category:'__proto__' }]), 'mixed');
  assert.equal(helpers.markerCategory([]), 'mixed');
  assert.equal(new Set(Object.values(helpers.MAP_COLORS)).size, 7);
  for (const color of Object.values(helpers.MAP_COLORS)) assert.match(color, /^#[0-9a-f]{6}$/i);
});


test('social metadata describes the current project with a full-size local PNG preview', async () => {
  const html = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
  const metadata = new Map([...html.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => {
    const attributes = Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map(([, key, value]) => [key, value]));
    return [attributes.property || attributes.name, attributes.content];
  }));
  for (const [key, value] of Object.entries({
    'og:title': 'Kam na advent — adventní akce v Česku 2026',
    'og:site_name': 'Kam na advent',
    'og:locale': 'cs_CZ',
    'og:type': 'website',
    'og:image': 'https://kamnaadvent.cz/social-preview.png',
    'twitter:image': 'https://kamnaadvent.cz/social-preview.png',
    'og:image:width': '1280',
    'og:image:height': '640',
    'twitter:card': 'summary_large_image'
  })) assert.equal(metadata.get(key), value, key);
  const png = await readFile(new URL('../site/social-preview.png', import.meta.url));
  assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  assert.equal(png.readUInt32BE(16), 1280);
  assert.equal(png.readUInt32BE(20), 640);
});

test('default season list is chronological, including dates before today and unknown times last', () => {
  assert.equal(typeof helpers.filterEvents, 'function');
  const events = [event('later', '2026-12-20'), event('unknown', '2026-11-20'), event('early', '2026-11-20', '16:00')];
  assert.deepEqual(helpers.filterEvents(events, {}, new Date('2026-12-01T10:00:00Z')).map(e => e.id), ['early', 'unknown', 'later']);
  assert.equal(events[0].id, 'later');
});
test('combined filters use accent-insensitive search and overlap multiday events', () => {
  const events = [event('Vánoční dílna', '2026-11-27', '15:00', { category: 'tvoreni', endDate: '2026-11-30' }), event('other', '2026-11-28')];
  assert.deepEqual(helpers.filterEvents(events, { query: 'vanocni', town: 'Beroun', category: 'tvoreni', period: 'weekend' }, new Date('2026-11-25T12:00:00Z')).map(e => e.id), ['Vánoční dílna']);
  assert.equal(helpers.filterEvents(events, { town: 'Říčany' }).length, 0);
  assert.equal(helpers.filterEvents(events, { category: 'betlem' }).length, 0);
  assert.equal(helpers.filterEvents(events, { query: 'nonsense' }).length, 0);
  assert.deepEqual(helpers.filterEvents([event('Výšlap', '2026-11-28', null, { notes: ['Start u Tyršova stadionu'] })], { query: 'tyrsova' }).map(e => e.id), ['Výšlap']);
});
test('town text matches accent-insensitive partial names only and composes with other filters', () => {
  const events = [event('match', '2026-11-28', null, {town:'Říčany',region:'A'}), event('wrong-region', '2026-11-28', null, {town:'Říčany',region:'B'}), event('name-only', '2026-11-28', null, {title:'Říčany',region:'A'})];
  assert.deepEqual(helpers.filterEvents(events, {town:'  ICAN ',region:'A',category:'strom',period:'custom',dateFrom:'2026-11-28',dateTo:'2026-11-28'}).map(e => e.id), ['match']);
  assert.equal(helpers.filterEvents(events, {town:'nic'}).length, 0);
  assert.equal(helpers.filterEvents(events, {town:'   '}).length, 3);
});

test('custom dates include both endpoints and overlapping multiday events without mutating input', () => {
  const events = [event('before', '2026-11-27'), event('first', '2026-11-28'), event('last', '2026-11-30'), event('after', '2026-12-01'), event('overlap', '2026-11-25', null, { endDate: '2026-11-28' })];
  assert.deepEqual(helpers.filterEvents(events, { period: 'custom', dateFrom: '2026-11-28', dateTo: '2026-11-30' }).map(e => e.id), ['overlap', 'first', 'last']);
  assert.equal(events[0].id, 'before');
});

test('custom bounds reject impossible, reversed and out-of-season dates instead of showing an unfiltered list', () => {
  for (const [dateFrom, dateTo] of [['2026-12-10', '2026-12-01'], ['2026-11-31', '2026-12-01'], ['2026-11-01', '2026-12-01'], ['2026-12-01', '2026-12-25'], ['2026-99-01', '2026-12-24'], ['not-a-date', '2026-12-24']]) {
    assert.throws(() => helpers.filterEvents([event('one', '2026-12-01')], { period: 'custom', dateFrom, dateTo }), RangeError);
  }
});

test('custom bounds support open ends, one day and ignore inactive custom dates for presets', () => {
  assert.deepEqual(helpers.filterBounds({ period: 'custom', dateFrom: '2026-12-01' }), ['2026-12-01', '2026-12-24']);
  assert.deepEqual(helpers.filterBounds({ period: 'custom', dateTo: '2026-11-28' }), ['2026-11-20', '2026-11-28']);
  assert.deepEqual(helpers.filterBounds({ period: 'custom' }), ['2026-11-20', '2026-12-24']);
  assert.deepEqual(helpers.filterBounds({ period: 'custom', dateFrom: '2026-12-05', dateTo: '2026-12-05' }), ['2026-12-05', '2026-12-05']);
  for (const period of ['all', 'today', 'weekend']) assert.deepEqual(helpers.filterBounds({ period, dateFrom: 'invalid', dateTo: 'reversed' }, new Date('2026-11-27T23:30:00Z')), helpers.periodBounds(period, new Date('2026-11-27T23:30:00Z')));
});

test('date labels never describe an unknown programme time as all-day', () => {
  assert.equal(typeof helpers.timeLabel, 'function');
  assert.equal(helpers.timeLabel(event('unknown', '2026-11-28')), 'Čas bude upřesněn');
  assert.equal(helpers.timeLabel(event('start', '2026-11-28', '16:00')), 'od 16:00');
  assert.equal(helpers.timeLabel(event('range', '2026-11-28', '16:00', { endTime: '18:00' })), '16:00–18:00');
});
test('public links only allow https and co-located events share one marker', () => {
  assert.equal(typeof helpers.safeHttps, 'function');
  assert.equal(helpers.safeHttps('javascript:alert(1)'), null);
  assert.equal(helpers.safeHttps('http://example.cz'), null);
  assert.equal(helpers.safeHttps('https://user:secret@example.cz'), null);
  assert.equal(helpers.safeHttps('https://example.cz/program'), 'https://example.cz/program');
  const location = { lat: 49.964, lon: 14.073, precision: 'town', label: 'Beroun' };
  const groups = helpers.groupLocations([event('a', '2026-11-28', null, { location }), event('b', '2026-12-05', null, { location }), event('unmapped', '2026-12-06'), event('bad', '2026-12-07', null, { location: { lat: 100, lon: 14 } })]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].events.map(e => e.id), ['a', 'b']);
});
test('individual calendar export distinguishes published time from an estimated end', () => {
  assert.equal(typeof helpers.eventIcs, 'function');
  const base = event('public-123', '2026-11-28', '16:00', { title: 'Dílna, věnce; advent\\\nDalší řádek', description: 'Popis', notes: ['Rezervace nutná'], sourceUrl: 'https://example.cz/program', venue: 'Klub', verifiedAt: '2026-11-12T10:00:00Z' });
  const rawIcs = helpers.eventIcs(base, new Date('2026-11-12T10:00:00Z'));
  const ics = rawIcs.replace(/\r\n /g, '');
  assert.match(ics, /DTSTART;TZID=Europe\/Prague:20261128T160000/);
  assert.match(ics, /DURATION:PT1H/);
  assert.match(ics, /konec orientační/);
  assert.match(ics, /BEGIN:VTIMEZONE/);
  assert.match(ics, /SUMMARY:Dílna\\, věnce\\; advent/);
  assert.match(ics, /DTSTAMP:20261112T100000Z/);
  const known = helpers.eventIcs({ ...base, endTime: '19:00' });
  assert.match(known, /DTEND;TZID=Europe\/Prague:20261128T190000/);
  assert.doesNotMatch(known, /konec orientační/);
  const unknown = helpers.eventIcs({ ...base, startTime: null, endTime: null });
  assert.match(unknown, /DTSTART;VALUE=DATE:20261128/);
  assert.match(unknown, /DTEND;VALUE=DATE:20261129/);
  assert.match(unknown, /Čas programu není zveřejněn/);
  assert.doesNotMatch(unknown, /DURATION:PT1H/);
  assert(rawIcs.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
});

test('calendar export identifies the current nationwide project', () => {
  const ics = helpers.eventIcs(event('brand-check', '2026-11-28'));
  assert(ics.split('\r\n').includes('PRODID:-//Advent v Cesku//CZ'));
});

test('calendar UID is stable across edits and export times in the current season namespace', () => {
  const base = event('public-123', '2026-11-28', '16:00');
  const first = helpers.eventIcs(base, new Date('2026-11-12T10:00:00Z'));
  const edited = helpers.eventIcs({ ...base, title: 'Nový název', date: '2026-12-05', town: 'Praha' }, new Date('2026-11-13T12:00:00Z'));
  const uid = ics => ics.replace(/\r\n /g, '').split('\r\n').find(line => line.startsWith('UID:'));
  assert.equal(uid(first), 'UID:public-123@advent-cesko-2026');
  assert.equal(uid(edited), uid(first));
  assert.notEqual(uid(helpers.eventIcs({ ...base, id: 'public-456' })), uid(first));
});

test('calendar handles overnight published ends without exporting an end before the start', () => {
  const ics = helpers.eventIcs(event('night', '2026-11-28', '23:00', { endTime: '01:00' }));
  assert.match(ics, /DTEND;TZID=Europe\/Prague:20261129T010000/);
});

test('Prague calendar and weekend boundaries survive UTC midnight and DST', () => {
  assert.equal(helpers.pragueDate(new Date('2026-11-27T23:30:00Z')), '2026-11-28');
  assert.deepEqual(helpers.periodBounds('weekend', new Date('2026-11-29T15:00:00Z')), ['2026-11-28', '2026-11-29']);
  assert.deepEqual(helpers.periodBounds('weekend', new Date('2026-10-24T22:30:00Z')), ['2026-10-24', '2026-10-25']);
});

test('next 7 days covers today plus six Prague days across UTC midnight and month end', () => {
  assert.deepEqual(helpers.periodBounds('next7', new Date('2026-11-27T23:30:00Z')), ['2026-11-28', '2026-12-04']);
  assert.deepEqual(helpers.periodBounds('next7', new Date('2026-12-20T12:00:00Z')), ['2026-12-20', '2026-12-26']);
  const events = [event('in', '2026-12-04', null), event('out', '2026-12-05', null), event('long', '2026-11-20', null, { endDate: '2026-11-28' }), event('past', '2026-11-27', null)];
  assert.deepEqual(helpers.filterEvents(events, { period: 'next7' }, new Date('2026-11-28T09:00:00Z')).map(e => e.id).sort(), ['in', 'long']);
});

test('track sends a named GoatCounter event and never breaks the page', () => {
  assert.equal(typeof helpers.track, 'function');
  const calls = [];
  globalThis.goatcounter = { count: value => calls.push(value) };
  try {
    helpers.track('klik-vikend');
    assert.deepEqual(calls, [{ path: 'klik-vikend', title: 'klik-vikend', event: true }]);
    globalThis.goatcounter = { count: () => { throw new Error('blocked'); } };
    assert.doesNotThrow(() => helpers.track('klik-vikend'));
    delete globalThis.goatcounter;
    assert.doesNotThrow(() => helpers.track('klik-vikend'));
  } finally { delete globalThis.goatcounter; }
});

test('weekend shortcut counts this weekend under the active filters and goes quiet after the season', () => {
  assert.equal(typeof helpers.weekendEvents, 'function');
  const events = [event('a', '2026-11-28', null, { region: 'Jihomoravský kraj' }), event('b', '2026-11-29', null, { region: 'Středočeský kraj' }), event('c', '2026-12-05')];
  const friday = new Date('2026-11-27T12:00:00Z');
  assert.deepEqual(helpers.weekendEvents(events, {}, friday).map(e => e.id), ['a', 'b']);
  assert.deepEqual(helpers.weekendEvents(events, { region: 'Jihomoravský kraj', period: 'today' }, friday).map(e => e.id), ['a']);
  assert.deepEqual(helpers.weekendEvents(events, { query: 'c' }, friday).map(e => e.id), []);
  assert.deepEqual(helpers.weekendEvents([event('x', '2026-12-20', null, { endDate: '2026-12-31' })], {}, new Date('2026-12-26T12:00:00Z')), []);
});

test('Czech event counts say akce only for one to four', () => {
  for (const [count, text] of [[0, '0 akcí'], [1, '1 akce'], [4, '4 akce'], [5, '5 akcí'], [989, '989 akcí']]) assert.equal(helpers.eventCount(count), text);
});

test('every cache-busting token and the diagnostic version agree, and local modules import versioned', async () => {
  const read = name => readFile(new URL(`../site/${name}`, import.meta.url), 'utf8');
  const files = await Promise.all(['index.html', 'soukromi.html', 'app.js', 'feedback.js'].map(read));
  const tokens = files.flatMap(text => [...text.matchAll(/\.(?:js|css)\?v=([\w-]+)/g), ...text.matchAll(/Verze: ([\w-]+)/g)].map(match => match[1]));
  assert(tokens.length >= 8, String(tokens.length));
  assert.equal(new Set(tokens).size, 1, tokens.join(' '));
  for (const text of files.slice(2)) assert.doesNotMatch(text, /from '\.\/[\w-]+\.js'/);
});

test('filters become a readable query that keeps foreign parameters and omits defaults', () => {
  assert.equal(typeof helpers.filtersToSearch, 'function');
  assert.equal(helpers.filtersToSearch({}), '');
  assert.equal(helpers.filtersToSearch({ query: '  ', period: 'all', category: '', region: '' }), '');
  assert.equal(helpers.filtersToSearch({ query: ' vánoční trhy ', region: 'Zlínský kraj', period: 'weekend', category: 'trhy' }), '?hledat=v%C3%A1no%C4%8Dn%C3%AD+trhy&kraj=Zl%C3%ADnsk%C3%BD+kraj&termin=vikend&typ=trhy');
  assert.equal(helpers.filtersToSearch({ period: 'custom', dateFrom: '2026-12-01', dateTo: '' }), '?termin=vlastni&od=2026-12-01');
  assert.equal(helpers.filtersToSearch({ period: 'next7', dateFrom: '2026-12-01', dateTo: '2026-12-02' }), '?termin=7-dni');
  assert.equal(helpers.filtersToSearch({ period: 'today' }), '?termin=dnes');
  assert.equal(helpers.filtersToSearch({ period: '__proto__' }), '');
  assert.equal(helpers.filtersToSearch({ category: 'strom' }, '?utm_source=x&hledat=old&od=2026-12-01#akce=e-1'), '?utm_source=x&typ=strom');
  assert.equal(helpers.filtersToSearch({}, '?hledat=old&kraj=x'), '');
});

test('shared queries restore only valid filters and silently drop the rest', () => {
  assert.equal(typeof helpers.filtersFromSearch, 'function');
  const empty = { query: '', period: 'all', dateFrom: '', dateTo: '', category: '', region: '', sort: 'date' };
  const regions = ['Zlínský kraj', 'Středočeský kraj'];
  assert.deepEqual(helpers.filtersFromSearch('', regions), empty);
  assert.deepEqual(helpers.filtersFromSearch('?hledat=+trhy+&kraj=Zl%C3%ADnsk%C3%BD+kraj&termin=vikend&typ=trhy&utm_source=x', regions), { ...empty, query: 'trhy', region: 'Zlínský kraj', period: 'weekend', category: 'trhy' });
  assert.deepEqual(helpers.filtersFromSearch('?termin=vlastni&od=2026-12-01&do=2026-12-06', regions), { ...empty, period: 'custom', dateFrom: '2026-12-01', dateTo: '2026-12-06' });
  for (const [period, value] of [['today', 'dnes'], ['next7', '7-dni']]) assert.equal(helpers.filtersFromSearch(`?termin=${value}`).period, period);
  for (const search of ['?kraj=Praha', '?kraj=', '?typ=mixed', '?typ=__proto__', '?typ=STROM', '?termin=weekend', '?termin=custom', '?termin=all', '?termin=constructor', '?od=2026-12-01&do=2026-12-02', '?hledat=%20%20', '?lat=49.1&query=secret'])
    assert.deepEqual(helpers.filtersFromSearch(search, regions), empty, search);
  assert.deepEqual(helpers.filtersFromSearch('?kraj=Zl%C3%ADnsk%C3%BD+kraj'), empty);
  for (const [search, from, to] of [
    ['?termin=vlastni&od=2026-11-31&do=2026-12-06', '', '2026-12-06'],
    ['?termin=vlastni&od=2026-11-01&do=2026-12-25', '', ''],
    ['?termin=vlastni&od=1.12.2026', '', ''],
    ['?termin=vlastni&od=2026-12-06&do=2026-12-01', '', ''],
    ['?termin=vlastni&do=2026-12-06', '', '2026-12-06']
  ]) assert.deepEqual(helpers.filtersFromSearch(search, regions), { ...empty, period: 'custom', dateFrom: from, dateTo: to }, search);
  assert.equal(helpers.filtersFromSearch('?hledat=%E0%A4%A&hledat=druh%C3%BD').query, '\uFFFD%A');
  assert.equal(helpers.filtersFromSearch(`?hledat=${'a'.repeat(300)}`).query.length, 200);
});

test('a shared selection survives the round trip and keeps the same results', () => {
  const regions = ['Středočeský kraj'];
  const filters = { query: 'dílna', region: 'Středočeský kraj', period: 'custom', dateFrom: '2026-11-25', dateTo: '2026-12-01', category: 'tvoreni', sort: 'name' };
  assert.deepEqual(helpers.filtersFromSearch(helpers.filtersToSearch(filters), regions), filters);
  const events = [event('match', '2026-11-28', null, { title: 'Vánoční dílna', category: 'tvoreni', region: 'Středočeský kraj' }), event('other', '2026-11-28', null, { category: 'tvoreni', region: 'Středočeský kraj' })];
  assert.deepEqual(helpers.filterEvents(events, helpers.filtersFromSearch(helpers.filtersToSearch(filters), regions)).map(e => e.id), ['match']);
});

test('sort order is a short shared parameter; the default date order is never written and unknown values fall back to it', () => {
  assert.equal(helpers.filtersToSearch({ sort: 'date' }), '');
  assert.equal(helpers.filtersToSearch({ sort: 'name' }), '?razeni=nazev');
  assert.equal(helpers.filtersToSearch({ sort: 'distance', category: 'trhy' }), '?typ=trhy&razeni=vzdalenost');
  assert.equal(helpers.filtersToSearch({ sort: '__proto__' }), '');
  assert.equal(helpers.filtersToSearch({}, '?razeni=nazev&utm_source=x'), '?utm_source=x');
  assert.equal(helpers.filtersFromSearch('?razeni=nazev').sort, 'name');
  assert.equal(helpers.filtersFromSearch('?razeni=vzdalenost').sort, 'distance');
  for (const search of ['', '?razeni=', '?razeni=datum', '?razeni=name', '?razeni=NAZEV', '?razeni=constructor', '?sort=name'])
    assert.equal(helpers.filtersFromSearch(search).sort, 'date', search);
});

test('events sort by date, by Czech title or by distance with date, time and title breaking ties, without touching the input', () => {
  assert.equal(typeof helpers.sortEvents, 'function');
  const here = { lat: 50, lon: 14 }, near = { lat: 50, lon: 14.01 }, far = { lat: 50, lon: 15 };
  const events = [
    event('chodov', '2026-12-01', '10:00', { title: 'Chodovský jarmark', location: far }),
    event('hrad', '2026-11-28', null, { title: 'Hradní advent', location: near }),
    event('cukr', '2026-11-28', '09:00', { title: 'Cukrářská dílna', location: near }),
    event('caj', '2026-12-05', '18:00', { title: 'Čajovna', location: near }),
    event('bez', '2026-11-21', '12:00', { title: 'Andělé' }),
    event('ivan', '2026-11-28', '09:00', { title: 'Ivanův betlém', location: near })
  ];
  const before = events.map(e => e.id);
  const ids = list => list.map(e => e.id);
  assert.deepEqual(ids(helpers.sortEvents(events, 'date', here)), ['bez', 'cukr', 'ivan', 'hrad', 'chodov', 'caj']);
  assert.deepEqual(ids(helpers.sortEvents(events, 'name', here)), ['bez', 'cukr', 'caj', 'hrad', 'chodov', 'ivan'], 'č after c, ch after h');
  assert.deepEqual(ids(helpers.sortEvents(events, 'distance', here)), ['cukr', 'ivan', 'hrad', 'caj', 'chodov', 'bez'], 'equal distance falls back to date, time and title; unknown places last');
  for (const sort of [undefined, '', 'nazev', '__proto__']) assert.deepEqual(ids(helpers.sortEvents(events, sort, here)), ids(helpers.sortEvents(events, 'date')), String(sort));
  for (const position of [null, undefined, { lat: NaN, lon: 14 }]) assert.deepEqual(ids(helpers.sortEvents(events, 'distance', position)), ids(helpers.sortEvents(events, 'date')), 'no position means date order');
  assert.deepEqual(events.map(e => e.id), before);
  assert.notEqual(helpers.sortEvents(events, 'date'), events);
  const twins = [event('b', '2026-12-02', null, { title: 'Stejný název' }), event('a', '2026-12-01', null, { title: 'Stejný název' })];
  assert.deepEqual(ids(helpers.sortEvents(twins, 'name')), ['a', 'b'], 'equal titles fall back to date');
});

test('numbers in titles sort by value in the name order and in the date order tie-break', () => {
  const ids = list => list.map(e => e.id);
  const numbered = [event('n18', '2026-12-06', '10:00', { title: '18. Adventní koncert' }), event('n2', '2026-12-06', '10:00', { title: '2. adventní neděle' }), event('text', '2026-12-01', null, { title: 'Adventní trh' })];
  assert.deepEqual(ids(helpers.sortEvents(numbered, 'name')), ['n2', 'n18', 'text']);
  assert.deepEqual(ids(helpers.sortEvents(numbered, 'date')), ['text', 'n2', 'n18']);
  assert.deepEqual(ids(helpers.filterEvents(numbered, {})), ['text', 'n2', 'n18'], 'filterEvents shares the same date order');
});
