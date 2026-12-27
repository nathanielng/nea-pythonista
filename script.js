/*
The page: what it is built with, the three forecasts, the maps and the theme.
The feeds are in feeds.js and the top of the page is in nearme.js.
*/

// ---- Building the page ----

const $ = id => document.getElementById(id);

// Everything from the feeds goes in as text, never as HTML. Empty children are left out.
function make(tag, className, children = []) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...[children].flat().filter(child => child || child === 0));
    return node;
}

// Replaces what an element holds, but only if it changed: the page is drawn again every minute,
// and that shouldn't disturb anyone who is reading it or using the keyboard.
const drawn = {};
function put(id, nodes) {
    const text = nodes.map(node => node.outerHTML).join('');
    if (drawn[id] === text) return;
    drawn[id] = text;
    $(id).replaceChildren(...nodes);
}

// "Partly Cloudy (Night)" becomes "Partly cloudy", since the icon and the times say day or night
const sentence = text => {
    const short = text.replace(/\s*\((day|night)\)/i, '');
    return short.charAt(0).toUpperCase() + short.slice(1).toLowerCase();
};

// The most important weather in a forecast comes first: "Fair, with afternoon showers" is rain.
// icon is its name in icons.js, and rank puts the wettest first.
function weatherKind(forecast) {
    const text = String(forecast || '').toLowerCase();
    const night = text.includes('night');
    const strength = text.includes('heavy') ? 0 : text.includes('moderate') ? 1 : /light|passing|drizzle/.test(text) ? 3 : 2;
    if (text.includes('thunder')) return { icon: strength === 0 ? 'storm-heavy' : 'storm', rank: strength };
    if (/shower|rain|drizzle/.test(text)) return { icon: ['rain-heavy', 'rain', 'rain', 'rain-light'][strength], rank: 10 + strength };
    if (/haz[ey]|mist|fog/.test(text)) return { icon: 'haze', rank: 20 };
    if (text.includes('partly cloud')) return { icon: night ? 'partlyNight' : 'partly', rank: 40 };
    if (/cloudy|overcast/.test(text)) return { icon: 'cloudy', rank: 30 };
    if (/sunny|fair/.test(text)) return { icon: night ? 'night' : 'fair', rank: 50 };
    if (text.includes('wind')) return { icon: 'wind', rank: 25 };
    return { icon: 'partly', rank: 35 };
}
const isWet = forecast => weatherKind(forecast).rank < 20;
const weatherIcon = forecast => Icons.draw(weatherKind(forecast).icon);
// The heaviest weather is drawn largest on the maps, and dry weather smallest
const mapIconSize = forecast => { const { rank } = weatherKind(forecast); return rank % 10 === 0 && rank < 20 ? 25 : rank < 20 ? 22 : 18; };

const range = (values, unit) => (isNumber(values?.low) && isNumber(values?.high) ? `${values.low} to ${values.high}${unit}` : '');
const windText = wind => (wind?.speed ? `Wind ${[wind.direction, range(wind.speed, ' km/h')].filter(Boolean).join(' ')}` : '');
const humidityText = humidity => (range(humidity, '%') ? `Humidity ${range(humidity, '%')}` : '');

// ---- The line under each heading that says when something isn't as it should be ----

function showStatus(id, name) {
    const { data, error, none, loading } = Feeds.all[name];
    const ended = Feeds.hasEnded(name);
    let text = '';
    if (!data) {
        text = none ? `NEA has no ${FEEDS[name].label} right now`
            : error ? `${error} Trying again shortly.`
            : loading && dataGov.queue.length > 0 && dataGov.delay() > 1000 ? 'This will load in a few seconds. data.gov.sg allows only a few requests at a time.'
                : 'Loading…';
    } else if (ended) {
        text = `Old forecast: it ended ${Time.clock(data.end)}. ${error || (loading ? 'Checking for a newer one…' : 'NEA hasn’t sent a newer one yet.')}`;
    } else if (error) {
        text = `${error} This is the forecast from ${Time.clock(data.updated)}.`;
    }
    $(`${id}-status`).textContent = text;
    $(`${id}-status`).classList.toggle('warning', Boolean(ended || error || (none && !data)));
    $(id).classList.toggle('ended', ended);
    $(id).classList.toggle('empty', !data);
}

// ---- Next 2 hours ----

const TwoHour = {
    openGroups: new Set(), // the groups the user has opened
    showOld: false,        // whether they opened a forecast that is over
    selected: '',          // the area they tapped
    askedAgain: false,     // whether they pressed Check now for the forecast that is over

    render() {
        showStatus('two-hour', 'twoHour');
        const { data } = Feeds.all.twoHour;
        const ended = Feeds.hasEnded('twoHour');
        $('two-hour-when').textContent = data ? `${Time.clock(data.start)} to ${Time.clock(data.end)}` : '';
        $('two-hour-body').classList.toggle('hidden', !data || (ended && !this.showOld));
        if (ended || (!data && (Feeds.all.twoHour.none || Feeds.all.twoHour.error))) this.explain();
        else {
            this.askedAgain = false;
            put('two-hour-summary', []);
        }
        if (!data) return;

        const areas = data.areas.filter(a => a.text);
        const groups = Object.entries(Object.groupBy ? Object.groupBy(areas, a => a.text) : areas.reduce((all, a) => {
            (all[a.text] ||= []).push(a);
            return all;
        }, {})).sort(([a, x], [b, y]) => weatherKind(a).rank - weatherKind(b).rank || y.length - x.length);

        put('dot-map', [DotMap.draw(areas, this.selected || NearMe.place()?.name)]);
        const shown = areas.find(a => a.name === (this.selected || NearMe.place()?.name));
        $('map-caption').textContent = shown ? `${shown.name}: ${sentence(shown.text)}` : 'Tap an icon to see the area.';
        put('groups', groups.map(([text, list]) => this.group(text, list, groups.length === 1)));
        StreetMap.update(areas);
    },

    // There is no current forecast. What to say depends on whether NEA has nothing newer, has
    // nothing at all, or couldn't be asked.
    explain() {
        const { data, error, loading, checkedAt } = Feeds.all.twoHour;
        const checked = Time.clock(checkedAt);
        const check = make('button', 'pill', loading ? 'Checking…' : 'Check now');
        check.dataset.do = 'check';
        const old = make('button', 'text-button', this.showOld ? 'Hide the old one' : 'Show the old one');
        old.dataset.do = 'old';
        if (data) $('two-hour-status').textContent = 'No current 2-hour forecast';
        put('two-hour-summary', [
            data && make('p', 'muted', `The last one ended ${Time.clock(data.end)}. ${error || (loading && !this.askedAgain ? 'Checking for a newer one…' : 'NEA hasn’t sent a newer one.')}`),
            make('p', 'small', error ? `${checkedAt ? `Last reached ${checked}. ` : ''}Trying again every minute.`
                : this.askedAgain && !loading ? `Checked again ${checked}. Still nothing ${data ? 'newer ' : ''}from NEA.`
                    : `Checked ${checked}, and again every minute.`),
            make('div', 'actions', [check, data && old])
        ].filter(Boolean));
    },

    // Wet areas are always listed. A long list of dry ones starts closed.
    group(text, list, only) {
        const mine = NearMe.place()?.name;
        const names = make('div', 'names', list.map(({ name }) => {
            const button = make('button', name === this.selected ? 'on' : '', name === mine ? make('strong', '', name) : name);
            button.dataset.area = name;
            return button;
        }));
        const count = only ? `all ${list.length} areas` : `${list.length} ${list.length === 1 ? 'area' : 'areas'}`;
        const here = !only && list.some(a => a.name === mine) ? `, with ${mine}` : '';
        const title = [make('span', 'group-title', sentence(text)), make('span', 'muted', count + here)];
        const folds = list.length > 8 && (only || !isWet(text));
        if (!folds) return make('div', 'group', [weatherIcon(text), make('div', '', [make('div', 'line', title), names])]);

        const details = make('details', '', [make('summary', 'line', title), names]);
        details.toggleAttribute('open', this.openGroups.has(text));
        details.addEventListener('toggle', () => this.openGroups[details.open ? 'add' : 'delete'](text));
        return make('div', 'group', [weatherIcon(text), details]);
    },

    select(name) {
        this.selected = name;
        this.render();
        StreetMap.show(name);
    },

    start() {
        $('two-hour-summary').addEventListener('click', event => {
            const action = event.target.closest('button')?.dataset.do;
            if (!action) return;
            if (action === 'old') this.showOld = !this.showOld;
            else {
                this.askedAgain = true;
                Feeds.check('twoHour');
            }
            this.render();
            $('two-hour-summary').querySelector(`[data-do="${action}"]`)?.focus();
        });
        $('groups').addEventListener('click', event => {
            const name = event.target.closest('button')?.dataset.area;
            if (!name) return;
            this.select(name);
            $('groups').querySelector('button.on')?.focus({ preventScroll: true });
        });
        // The icons are small for a finger, so a tap picks the nearest one
        $('dot-map').addEventListener('click', event => {
            const dots = [...$('dot-map').querySelectorAll('[data-area]')].map(dot => {
                const box = dot.getBoundingClientRect();
                return { name: dot.dataset.area, away: Math.hypot(box.x + box.width / 2 - event.clientX, box.y + box.height / 2 - event.clientY) };
            });
            const dot = dots.reduce((a, b) => (b.away < a.away ? b : a));
            if (dot.away < 30) this.select(dot.name);
        });
    }
};

// A small map of the areas, each with its weather icon. The land is only a soft shape around them,
// not the coastline.
const DotMap = {
    WIDTH: 360,
    HEIGHT: 238,

    // Some areas in the middle are closer together than an icon is wide. Those are moved apart a
    // little, each as far as the other, so that every icon can be read.
    spread(areas) {
        const at = areas.map(a => ({ ...a, x: (a.lon - 103.612) * 760, y: (1.473 - a.lat) * 800, size: mapIconSize(a.text) }));
        for (let round = 0; round < 80; round++) {
            at.forEach((a, i) => at.slice(i + 1).forEach(b => {
                const need = (a.size + b.size) / 2 + 1.5;
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const away = Math.hypot(dx, dy) || 1;
                if (away >= need) return;
                const push = (need - away) / 2 / away;
                a.x -= dx * push;
                a.y -= dy * push;
                b.x += dx * push;
                b.y += dy * push;
            }));
            at.forEach(a => {
                a.x = Math.min(this.WIDTH - 15, Math.max(15, a.x));
                a.y = Math.min(this.HEIGHT - 15, Math.max(15, a.y));
            });
        }
        return at.map(a => ({ ...a, x: Math.round(a.x * 10) / 10, y: Math.round(a.y * 10) / 10 }));
    },

    draw(areas, marked) {
        const svg = (tag, attributes) => {
            const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
            Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
            return node;
        };
        const at = this.spread(areas);
        const map = svg('svg', { viewBox: `0 0 ${this.WIDTH} ${this.HEIGHT}`, role: 'img', 'aria-label': `Map of ${areas.length} forecast areas with weather icons. The list below says the same.` });
        const land = svg('g', { class: 'land' });
        at.forEach(({ x, y }) => land.append(svg('circle', { cx: x, cy: y, r: 25 })));
        map.append(land);
        // The line under the map names the marked area: a label here would cover the icons around it
        const mark = at.find(a => a.name === marked);
        if (mark) map.append(svg('circle', { cx: mark.x, cy: mark.y, r: mark.size / 2 + 2.5, class: 'ring' }));
        // Wet areas last, so that they are drawn on top
        at.sort((a, b) => weatherKind(b.text).rank - weatherKind(a.text).rank).forEach(a => {
            const icon = svg('svg', { x: a.x - a.size / 2, y: a.y - a.size / 2, width: a.size, height: a.size, viewBox: '0 0 24 24', class: 'spot', 'data-area': a.name });
            icon.innerHTML = Icons.shapes[weatherKind(a.text).icon];
            map.append(icon);
        });
        return map;
    }
};

// The street map is loaded with Leaflet, and only drawn when the user asks for it
const StreetMap = {
    map: null,
    open: false,
    markers: {},
    me: null,
    drawnFor: '',

    toggle() {
        if (typeof L === 'undefined') {
            $('map-caption').textContent = 'The street map couldn’t load. Check your connection and reload the page.';
            return;
        }
        this.open = !this.open;
        $('weather-map').classList.toggle('hidden', !this.open);
        $('dot-map').classList.toggle('hidden', this.open);
        $('toggle-map').textContent = this.open ? 'Simple map' : 'Street map';
        if (!this.open) return;
        if (!this.map) {
            const place = NearMe.place();
            this.map = L.map('weather-map').setView(place ? [place.lat, place.lon] : [1.3521, 103.8198], place ? 12 : 11);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                attribution: '© OpenStreetMap contributors'
            }).addTo(this.map);
        }
        this.map.invalidateSize();
        TwoHour.render();
    },

    update(areas) {
        if (!this.open || !this.map) return;
        // Drawing the same markers again would close a popup that is open
        const place = NearMe.place();
        const state = JSON.stringify([areas, place]);
        if (state === this.drawnFor) return;
        this.drawnFor = state;
        Object.values(this.markers).forEach(marker => this.map.removeLayer(marker));
        this.markers = {};
        areas.forEach(({ name, lat, lon, text }) => {
            const size = mapIconSize(text) + 12;
            const icon = L.divIcon({ className: 'street-icon', html: weatherIcon(text), iconSize: [size, size] });
            this.markers[name] = L.marker([lat, lon], { icon, title: name, alt: name, zIndexOffset: isWet(text) ? 500 : 0 }).bindPopup(make('div', '', [make('strong', '', name), make('div', '', sentence(text))])).addTo(this.map);
        });
        if (this.me) this.map.removeLayer(this.me);
        this.me = place?.gps
            ? L.circleMarker([place.lat, place.lon], { className: 'me', radius: 7, weight: 3, color: '#ffffff', fillOpacity: 1 }).bindPopup('You are here').addTo(this.map)
            : null;
    },

    show(name) {
        if (!this.open || !this.markers[name]) return;
        this.map.setView(this.markers[name].getLatLng(), 13);
        this.markers[name].openPopup();
    }
};

// ---- Next 24 hours ----

const Today = {
    render() {
        showStatus('today', 'today');
        const { data } = Feeds.all.today;
        // NEA updates it every 6 hours, so an older one says how old it is
        const age = data ? Date.now() - Date.parse(data.updated) : 0;
        $('today-when').textContent = !data ? '' : age > FEEDS.today.every
            ? `Issued ${Math.floor(age / HOUR)} hours ago` : `Issued ${Time.clock(data.updated)}`;
        if (!data) return put('today-body', []);

        const now = Date.now();
        const left = data.periods.filter(p => new Date(p.end) > now);
        const periods = left.length > 0 ? left : data.periods;
        const when = p => {
            const text = new Date(p.start) <= now && new Date(p.end) > now ? `Until ${Time.hourName(p.end)}` : `${Time.hourName(p.start)} to ${Time.hourName(p.end)}`;
            return text[0].toUpperCase() + text.slice(1);
        };
        const names = ['north', 'east', 'central', 'west', 'south'].filter(name => periods.some(p => p.regions[name]));
        const same = periods.every(p => names.every(name => p.regions[name] === p.regions[names[0]]));
        const texts = new Set(periods.map(p => p.regions[names[0]]));
        const facts = make('p', 'facts', [
            range(data.temperature, '°C'), humidityText(data.humidity), windText(data.wind)
        ].filter(Boolean).map(text => make('span', '', text)));

        // Every region and every period the same: one line says it all
        if (same && texts.size === 1) {
            const last = periods.at(-1).end;
            const tomorrow = Time.day(last) !== Time.day(now) && left.length > 0 ? ' tomorrow' : '';
            return put('today-body', [make('div', 'one-line', [
                weatherIcon([...texts][0]),
                make('div', '', [make('div', 'group-title', sentence([...texts][0])), make('div', 'muted', `All five regions, until ${Time.hourName(last)}${tomorrow}`)])
            ]), facts]);
        }

        const mine = NearMe.region();
        const head = make('tr', '', [make('td'), ...periods.map(p => scoped(make('th', '', when(p)), 'col'))]);
        const row = (name, label) => make('tr', !same && name === mine ? 'mine' : '', [
            scoped(make('th', '', [label, !same && name === mine && make('span', 'small', ' You')]), 'row'),
            ...periods.map(p => make('td', '', p.regions[name] ? [weatherIcon(p.regions[name]), sentence(p.regions[name])] : '–'))
        ]);
        put('today-body', [
            make('table', 'regions', [make('thead', '', head), make('tbody', '', same ? row(names[0], 'All regions') : names.map(name => row(name, regionName(name))))]),
            facts
        ]);
    }
};

function scoped(cell, scope) {
    cell.scope = scope;
    return cell;
}

// ---- Next 4 days ----

const FourDay = {
    render() {
        showStatus('four-day', 'fourDay');
        const { data } = Feeds.all.fourDay;
        $('four-day-when').textContent = data ? `Issued ${Time.clock(data.updated)}` : '';
        const ended = Feeds.hasEnded('fourDay');
        const days = (data?.days || []).filter(d => ended || new Date(d.date).getTime() + 24 * HOUR > Date.now());
        const lows = days.map(d => d.temperature?.low).filter(isNumber);
        const highs = days.map(d => d.temperature?.high).filter(isNumber);
        const min = Math.min(...lows);
        const span = Math.max(...highs) - min || 1;
        put('four-day-body', days.map(d => {
            const { low, high } = d.temperature || {};
            const bar = make('span', 'spread', make('i'));
            if (isNumber(low) && isNumber(high)) {
                bar.firstChild.style.left = `${Math.round((low - min) / span * 100)}%`;
                bar.firstChild.style.right = `${Math.round((1 - (high - min) / span) * 100)}%`;
            }
            return make('div', 'day', [
                make('div', '', [make('div', 'group-title', Time.format(d.date, { weekday: 'short' })), make('div', 'small', Time.format(d.date, { day: 'numeric', month: 'short' }))]),
                weatherIcon(d.text),
                make('div', '', [make('div', '', sentence(d.text)), make('div', 'small', [humidityText(d.humidity), windText(d.wind)].filter(Boolean).join(', '))]),
                make('div', 'temps', [`${low ?? '–'}° `, make('strong', '', `${high ?? '–'}°`), bar])
            ]);
        }));
    }
};

// ---- Theme: the device's, until the user picks one ----

const Theme = {
    device: matchMedia('(prefers-color-scheme: dark)'),

    choice: null,

    render() {
        const dark = this.choice ?? this.device.matches;
        document.documentElement.dataset.theme = dark ? 'dark' : 'light';
        $('theme-toggle').replaceChildren(Icons.draw(dark ? 'light' : 'dark'));
        $('theme-toggle').setAttribute('aria-label', dark ? 'Light mode' : 'Dark mode');
        return dark;
    },

    start() {
        this.choice = Store.read('darkMode');
        this.render();
        $('theme-toggle').addEventListener('click', () => {
            this.choice = !(this.choice ?? this.device.matches);
            Store.write('darkMode', this.choice);
            this.render();
        });
        this.device.addEventListener('change', () => this.render());
    }
};

// ---- The answer to pressing Refresh, which can find nothing new to show ----

const Refresh = {
    asked: false,
    timer: null,

    press() {
        this.asked = true;
        refreshPage();
        this.answer();
    },

    // Once every reply is in, says how it went
    answer() {
        const feeds = Object.values(Feeds.all);
        if (!this.asked || feeds.some(feed => feed.loading)) return;
        this.asked = false;
        $('toast').textContent = feeds.some(feed => feed.error) ? 'Some of the weather couldn’t be updated'
            : Feeds.all.twoHour.none && !Feeds.all.twoHour.data ? 'Up to date, but NEA has no 2-hour forecast'
                : Feeds.hasEnded('twoHour') ? 'Up to date, but NEA’s 2-hour forecast is late'
                    : 'Up to date';
        clearTimeout(this.timer);
        this.timer = setTimeout(() => { $('toast').textContent = ''; }, 4000);
    }
};

// ---- The page as a whole ----

function renderPage() {
    NearMe.render();
    TwoHour.render();
    Today.render();
    FourDay.render();
    $('refresh').classList.toggle('busy', Object.values(Feeds.all).some(feed => feed.loading));
    Refresh.answer();
}

// Draws the page again, since what is current depends on the time, and asks for what is due
function refreshPage() {
    if (document.hidden) return;
    renderPage();
    Feeds.load({ hasPlace: Boolean(NearMe.place()) });
}

document.addEventListener('DOMContentLoaded', () => {
    Feeds.start();
    Theme.start();
    NearMe.start();
    TwoHour.start();
    $('refresh').append(Icons.draw('refresh'));
    $('refresh').addEventListener('click', () => Refresh.press());
    $('toggle-map').addEventListener('click', () => StreetMap.toggle());
    Feeds.onChange = name => {
        // The first list of areas can bring back the saved area, which needs readings
        const hadPlace = Boolean(NearMe.place());
        if (name === 'twoHour') NearMe.useAreas(Feeds.all.twoHour.data?.areas);
        if (!hadPlace && NearMe.place()) refreshPage();
        else renderPage();
    };
    refreshPage();

    // Keep an open page up to date, and check at once when the user comes back to it
    setInterval(refreshPage, MINUTE);
    document.addEventListener('visibilitychange', refreshPage);
});
