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

// ---- What can't be shown: "Not available*" in its place, and why in a footnote ----

const Missing = {
    NONE: 'none', // NEA has nothing for the feed, which isn't a fault

    // Why there is nothing to show from a feed, or null if there is, or while it is still loading
    reason(name, shown = Feeds.all[name].data) {
        const { data, error, none } = Feeds.all[name];
        return shown ? null : error || (none || data ? this.NONE : null);
    },

    link() {
        const link = make('a', 'missing', 'Not available*');
        link.href = '#footnote';
        link.setAttribute('aria-describedby', 'footnote');
        return link;
    },

    // One line for each reason. A fault says what it affects only when there is more than one reason.
    lines() {
        const reasons = new Map();
        const add = (name, reason) => reason && reasons.set(reason, [...(reasons.get(reason) || []), FEEDS[name].label]);
        for (const name of Object.keys(FEEDS)) {
            add(name, FEEDS[name].near ? NearMe.missing(name) : this.reason(name));
        }
        const list = (labels, word) => (labels.length > 1 ? `${labels.slice(0, -1).join(', ')} ${word} ${labels.at(-1)}` : labels[0]);
        const faults = [...reasons].filter(([reason]) => reason !== this.NONE).map(([reason, labels]) => {
            const about = list(labels, 'and');
            return reasons.size > 1 ? `${about.charAt(0).toUpperCase()}${about.slice(1)}: ${reason}` : reason;
        });
        if (faults.length > 0) faults.push(`${faults.pop()} Trying again shortly.`);
        const none = reasons.get(this.NONE);
        return [...(none ? [`NEA has no ${list(none, 'or')} right now.`] : []), ...faults];
    },

    render() {
        put('footnote', this.lines().map(line => make('p', '', `* ${line}`)));
    },

    start() {
        document.querySelector('footer').prepend(...['footnote', 'haze-note'].map(id => {
            const note = make('div', 'footnote');
            note.id = id;
            note.tabIndex = -1;
            return note;
        }));
        // Goes to the footnote without changing the page's address
        document.addEventListener('click', event => {
            const link = event.target.closest('.missing, .mark');
            if (!link) return;
            event.preventDefault();
            const note = $(link.hash.slice(1));
            note.focus({ preventScroll: true });
            note.scrollIntoView({ block: 'center' });
        });
    }
};

// ---- The line under each heading that says when something isn't as it should be ----

function showStatus(id, name) {
    const { data, error, loading } = Feeds.all[name];
    const missing = Missing.reason(name);
    const ended = Feeds.hasEnded(name);
    let text = '';
    if (!data) {
        text = missing ? ''
            : loading && dataGov.queue.length > 0 && dataGov.delay() > 1000 ? 'This will load in a few seconds. data.gov.sg allows only a few requests at a time.'
                : 'Loading…';
    } else if (ended) {
        text = name === 'twoHour' ? 'No current 2-hour forecast'
            : `Old forecast: it ended ${Time.clock(data.end)}. ${error || (loading ? 'Checking for a newer one…' : 'NEA hasn’t sent a newer one yet.')}`;
    } else if (error) {
        text = `${error} This is the forecast from ${Time.clock(data.updated)}.`;
    }
    put(`${id}-status`, missing ? [Missing.link()] : text ? [make('span', '', text)] : []);
    $(`${id}-status`).classList.toggle('warning', Boolean(data && (ended || error)));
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
        if (Measured.on()) {
            Measured.render();
            return;
        }
        showStatus('two-hour', 'twoHour');
        const { data } = Feeds.all.twoHour;
        const ended = Feeds.hasEnded('twoHour');
        $('two-hour-when').textContent = data ? `${Time.clock(data.start)} to ${Time.clock(data.end)}` : '';
        if (ended || Missing.reason('twoHour')) this.explain();
        else {
            this.askedAgain = false;
            put('two-hour-summary', []);
        }

        // The map is always there. Without a forecast to show, it has the areas and the user's place.
        const areas = data && (!ended || this.showOld) ? data.areas.filter(a => a.text) : [];
        const groups = Object.entries(Object.groupBy ? Object.groupBy(areas, a => a.text) : areas.reduce((all, a) => {
            (all[a.text] ||= []).push(a);
            return all;
        }, {})).sort(([a, x], [b, y]) => weatherKind(a).rank - weatherKind(b).rank || y.length - x.length);

        Maps.render(areas);
        const onDots = areas.length > 0 ? areas : NearMe.areas().map(a => ({ ...a, text: '' }));
        const marked = this.selected || NearMe.place()?.name;
        put('dot-map', [DotMap.draw(onDots, marked)]);
        Compass.paint();
        const shown = onDots.find(a => a.name === marked);
        $('map-caption').textContent = Maps.message
            || (shown ? [shown.name, shown.text && sentence(shown.text)].filter(Boolean).join(': ')
                : areas.length > 0 ? 'Tap an icon to see the area.' : '');
        put('groups', groups.map(([text, list]) => this.group(text, list, groups.length === 1)));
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
        put('two-hour-summary', [
            data && make('p', 'muted', `The last one ended ${Time.clock(data.end)}. ${error || (loading && !this.askedAgain ? 'Checking for a newer one…' : 'NEA hasn’t sent a newer one.')}`),
            make('p', 'small', error ? `${checkedAt ? `Last reached ${checked}. ` : ''}Trying again every minute.`
                : this.askedAgain && !loading ? `Checked again ${checked}. Still nothing ${data ? 'newer ' : ''}from NEA.`
                    : `Checked ${checked}, and again every ${FEEDS.twoHour.wait / MINUTE} minutes.`),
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
        Maps.show(name);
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
            const dot = dots.reduce((a, b) => (a && a.away <= b.away ? a : b), null);
            if (dot?.away < 30) (Measured.on() ? Measured : this).select(dot.name);
        });
    }
};

// The simple map: the island, drawn by the page itself, with each area's weather icon at the place
// that NEA gives for it. The borders are OpenStreetMap's. NEA gives none for its areas, so the land
// isn't coloured by forecast.
const DotMap = {
    // Some areas in the middle are closer together than an icon is wide. Those are moved apart a
    // little, each as far as the other, so that every icon can be read. In between, each is drawn
    // back towards its own place, so none goes further than it has to.
    spread(areas, sizeOf = a => (a.text ? mapIconSize(a.text) : 8)) {
        const at = areas.map(a => {
            const home = { x: Island.x(a.lon), y: Island.y(a.lat) };
            return { ...a, ...home, home, size: sizeOf(a) };
        });
        for (let round = 0; round < 160; round++) {
            if (round < 100) {
                at.forEach(a => {
                    a.x += (a.home.x - a.x) * 0.1;
                    a.y += (a.home.y - a.y) * 0.1;
                });
            }
            at.forEach((a, i) => at.slice(i + 1).forEach(b => {
                const need = (a.size + b.size) / 2 + 1;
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
        }
        return at.map(({ home, ...a }) => {
            const x = Math.round(a.x * 10) / 10;
            const y = Math.round(a.y * 10) / 10;
            return { ...a, x, y, lon: Island.lon(x), lat: Island.lat(y) };
        });
    },

    // Which way the user faces, from their own location or from the area they picked
    facing(at) {
        const place = NearMe.place();
        const from = place && (place.gps ? { x: Island.x(place.lon), y: Island.y(place.lat), size: 10 } : at.find(a => a.name === place.name));
        if (!from) return [];
        const group = Compass.svg('g', { transform: `translate(${from.x} ${from.y})` }, Compass.fan(from.size / 2 + 4, from.size / 2 + 36));
        if (place.gps) group.append(Compass.svg('circle', { r: 5, class: 'me' }));
        return [group];
    },

    // The island and the names around it
    base(label) {
        const { svg } = Compass;
        const island = svg('g', { transform: 'scale(.1)', 'fill-rule': 'evenodd' },
            ['land', 'lakes', 'borders', 'roads'].map(part => svg('path', { class: part, d: Island[part] })));
        const names = Island.names.map(([name, x, y, anchor]) => svg('text', { x, y, 'text-anchor': anchor, class: 'sea-name' }, name));
        return svg('svg', { viewBox: `0 0 ${Island.WIDTH} ${Island.HEIGHT}`, role: 'img', 'aria-label': label }, [island, ...names]);
    },

    // Areas without a forecast are plain dots
    draw(areas, marked) {
        const { svg } = Compass;
        const at = this.spread(areas);
        const map = this.base(areas.some(a => a.text)
            ? `Map of ${areas.length} forecast areas with weather icons. The list below says the same.`
            : `Map of ${areas.length} forecast areas, with no forecast to show.`);
        // The line under the map names the marked area: a label here would cover the icons around it
        const mark = at.find(a => a.name === marked);
        if (mark) map.append(svg('circle', { cx: mark.x, cy: mark.y, r: mark.size / 2 + 2.5, class: 'ring' }));
        // Wet areas last, so that they are drawn on top
        at.sort((a, b) => weatherKind(b.text).rank - weatherKind(a.text).rank).forEach(a => {
            if (!a.text) {
                map.append(svg('circle', { cx: a.x, cy: a.y, r: 3.5, class: 'dot', 'data-area': a.name }));
                return;
            }
            const icon = svg('svg', { x: a.x - a.size / 2, y: a.y - a.size / 2, width: a.size, height: a.size, viewBox: '0 0 24 24', class: 'spot', 'data-area': a.name });
            icon.innerHTML = Icons.shape(weatherKind(a.text).icon);
            map.append(icon);
        });
        if (Compass.on) map.append(...this.facing(at));
        return map;
    }
};

// Which of the three maps is shown: the simple one, the street map, or the one with 3D buildings
const Maps = {
    view: 'simple',
    message: '',         // why the map that was asked for isn't there, or that it is on its way

    render(areas) {
        if (this.view === 'street' && !StreetMap.map && !StreetMap.create()) this.fail('street');
        const { view } = this;
        $('simple-map').classList.toggle('hidden', view !== 'simple');
        $('weather-map').classList.toggle('hidden', view !== 'street');
        $('building-map').classList.toggle('hidden', view !== '3d');
        $('toggle-map').textContent = view === 'simple' ? 'Street map' : 'Simple map';
        $('toggle-3d').textContent = view === '3d' ? 'Street map' : '3D buildings';
        $('map-note').textContent = view === '3d' && !this.message
            ? 'Tap a building for its height. Flat grey ones have no height in OpenStreetMap.' : '';
        if (view === 'street') StreetMap.update(areas);
        if (view === '3d') Buildings.update(areas);
    },

    fail(view) {
        this.view = 'simple';
        this.message = `The ${view === '3d' ? '3D' : 'street'} map couldn’t load, so this is the simple one.`;
    },

    go(view, message = '') {
        this.view = view;
        this.message = message;
        TwoHour.render();
        if (this.view === 'street') StreetMap.map.invalidateSize();
    },

    async go3d() {
        if (!Buildings.supported()) {
            this.go(this.view, 'This browser can’t draw the 3D map.');
            return;
        }
        this.go('3d', 'Loading the 3D map…');
        try {
            await Buildings.open(NearMe.place());
            if (this.view === '3d') this.go('3d');
        } catch (error) {
            console.error('3D map failed:', error);
            Buildings.close();
            if (this.view !== '3d') return;
            this.fail('3d');
            TwoHour.render();
        }
    },

    show(name) {
        if (this.view === 'street') StreetMap.show(name);
        if (this.view === '3d') Buildings.show(NearMe.areas().find(a => a.name === name));
    },

    start() {
        $('toggle-map').addEventListener('click', () => this.go(this.view === 'simple' ? 'street' : 'simple'));
        $('toggle-3d').addEventListener('click', () => (this.view === '3d' ? this.go('street') : this.go3d()));
    }
};

// The street map, from Leaflet and OpenStreetMap, for when the user asks for it. It opens on the
// whole island.
const StreetMap = {
    ISLAND: [[1.2, 103.6], [1.475, 104.06]],
    WHOLE: 10,           // up to this zoom the island is small, and so are the icons

    map: null,
    markers: {},
    me: null,
    fan: null,
    drawnFor: '',

    // Whether there is a map now
    create() {
        if (typeof L === 'undefined') return false;
        $('weather-map').classList.remove('hidden');
        // One finger or the wheel scrolls the page. Two fingers or the buttons move the map.
        this.map = L.map('weather-map', { dragging: !this.touch(), scrollWheelZoom: false }).fitBounds(this.ISLAND);
        let loaded = false;
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        }).on('tileload', () => { loaded = true; }).on('load', () => {
            if (loaded) return;
            // Every part of the map has failed. Leaflet has to finish this event before the map can go.
            setTimeout(() => {
                this.remove();
                if (Maps.view !== 'street') return;
                Maps.fail('street');
                TwoHour.render();
            });
        }).addTo(this.map);
        this.map.on('zoomend', () => TwoHour.render());
        return true;
    },

    remove() {
        this.map?.remove();
        this.map = null;
        this.markers = {};
        this.me = null;
        this.fan = null;
        this.drawnFor = '';
    },

    touch: () => matchMedia('(pointer: coarse)').matches,

    // areas is empty when there is no current forecast. The user's place is still marked.
    update(areas) {
        // Drawing the same markers again would close a popup that is open
        const place = NearMe.place();
        const whole = this.map.getZoom() <= this.WHOLE;
        const state = JSON.stringify([areas, place, whole, Icons.sets.detailed, Compass.on]);
        if (state === this.drawnFor) return;
        this.drawnFor = state;
        const opened = Object.keys(this.markers).find(name => this.markers[name].isPopupOpen());
        Object.values(this.markers).forEach(marker => marker.remove());
        this.markers = {};
        this.me?.remove();
        this.me = null;
        (whole ? DotMap.spread(areas) : areas).forEach(({ name, lat, lon, text }) => {
            const size = mapIconSize(text) + (whole ? 2 : 12);
            const mine = !place?.gps && name === place?.name;
            const icon = L.divIcon({ className: `street-icon${whole ? ' plain' : ''}${mine ? ' mine' : ''}`, html: weatherIcon(text), iconSize: [size, size] });
            this.markers[name] = L.marker([lat, lon], { icon, title: name, alt: name, zIndexOffset: mine ? 1000 : isWet(text) ? 500 : 0 })
                .bindPopup(make('div', '', [make('strong', '', name), make('div', '', sentence(text))])).addTo(this.map);
        });
        if (place && !this.markers[place.gps ? '' : place.name]) {
            this.me = L.circleMarker([place.lat, place.lon], { className: 'me', radius: 7, weight: 3, color: '#ffffff', fillOpacity: 1 })
                .bindPopup(place.gps ? 'You are here' : place.name).addTo(this.map);
        }
        this.fan?.remove();
        this.fan = null;
        if (place && Compass.on) {
            // From the area's icon, which can be a little away from the area's own place
            const from = !place.gps && this.markers[place.name]?.getLatLng();
            const icon = L.divIcon({ className: '', html: Compass.fanMarker(), iconSize: [120, 120] });
            this.fan = L.marker(from || [place.lat, place.lon], { icon, interactive: false, keyboard: false, zIndexOffset: 2000 }).addTo(this.map);
        }
        this.markers[opened]?.openPopup();
    },

    show(name) {
        if (!this.markers[name]) return;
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
            TwoHour.render();
        });
        this.device.addEventListener('change', () => {
            this.render();
            TwoHour.render();
        });
    }
};

// ---- The answer to pressing Refresh, which can find nothing new to show ----

const Refresh = {
    asked: false,
    timer: null,

    press() {
        this.asked = true;
        refreshPage({ force: true });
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
    $('toggle-icons').textContent = Icons.sets.detailed ? 'Simple icons' : 'Detailed icons';
    NearMe.render();
    SunLine.render();
    Measured.buttons();
    TwoHour.render();
    Today.render();
    FourDay.render();
    Missing.render();
    Haze.render();
    $('refresh').classList.toggle('busy', Object.values(Feeds.all).some(feed => feed.loading));
    Refresh.answer();
}

// Draws the page again, since what is current depends on the time, and asks for what is due, or for
// everything if the user pressed Refresh
function refreshPage({ force = false } = {}) {
    if (document.hidden) return;
    renderPage();
    Feeds.load({ hasPlace: Boolean(NearMe.place()), force });
}

document.addEventListener('DOMContentLoaded', () => {
    Feeds.start();
    Theme.start();
    Missing.start();
    NearMe.start();
    TwoHour.start();
    $('refresh').append(Icons.draw('refresh'));
    $('refresh').addEventListener('click', () => Refresh.press());
    $('toggle-icons').addEventListener('click', () => {
        Icons.sets.toggle();
        renderPage();
    });
    Compass.start();
    Maps.start();
    Measured.start();
    Feeds.onChange = name => {
        // The first list of areas can bring back the saved area, which needs readings
        const hadPlace = Boolean(NearMe.place());
        if (name === 'twoHour') NearMe.useAreas(Feeds.all.twoHour.data?.areas);
        if (!hadPlace && NearMe.place()) refreshPage();
        else renderPage();
    };
    refreshPage();

    // Keep an open page up to date, and check at once when the user comes back to it
    setInterval(() => refreshPage(), MINUTE);
    document.addEventListener('visibilitychange', () => refreshPage());
});
