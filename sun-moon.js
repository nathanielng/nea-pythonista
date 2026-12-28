/*
The sun and moon page. What it shows is worked out in sky.js.
*/

// ---- Building the page, as on the weather page ----

const $ = id => document.getElementById(id);

function make(tag, className, children = []) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...[children].flat().filter(Boolean));
    return node;
}

function svg(tag, attributes, children = []) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
    node.append(...[children].flat().filter(Boolean));
    return node;
}

// Replaces what an element holds, but only if it changed, so that nobody's reading is disturbed
function put(id, nodes) {
    const node = $(id);
    const next = make('div', '', nodes);
    if (next.innerHTML !== node.innerHTML) node.replaceChildren(...next.childNodes);
}

const NAMES = { sun: 'Sun', moon: 'Moon' };

// ---- The moon as it looks: how much is lit, and which way it leans ----

function moonShape(radius, fraction, tilt) {
    const r = radius;
    const edge = r * Math.abs(1 - 2 * fraction);
    // Drawn with the lit side up, then turned
    const lit = `M${-r} 0A${r} ${r} 0 0 1 ${r} 0A${r} ${edge.toFixed(2)} 0 0 ${fraction > 0.5 ? 1 : 0} ${-r} 0z`;
    return svg('g', { transform: `rotate(${(-tilt).toFixed(1)})` }, [
        svg('circle', { r, class: 'moon-dark' }),
        svg('path', { d: lit, class: 'moon-lit' }),
        svg('circle', { r, class: 'moon-edge' })
    ]);
}

function moonIcon(time, tilt) {
    const node = make('span', 'icon');
    node.append(svg('svg', { viewBox: '-12 -12 24 24', 'aria-hidden': 'true' }, moonShape(10, Sky.moon(time).fraction, tilt)));
    return node;
}

// The moon is drawn as it leans now or, when it is down, as it will on rising
const leaning = (now, here) =>
    Sky.tilt(Sky.at('moon', now, here).altitude > 0 ? now : Sky.next('moon', 'rise', now, here), here);

// ---- The dial ----

const Dial = {
    HORIZON: 130,
    LETTERS: 142,
    BELOW: 164,      // where something below the horizon is drawn, outside the letters

    point(azimuth, altitude) {
        const away = altitude < 0 ? this.BELOW : this.HORIZON * (90 - altitude) / 90;
        const angle = azimuth * Math.PI / 180;
        return { x: away * Math.sin(angle), y: -away * Math.cos(angle) };
    },

    path(body, now, here) {
        const { rise, set } = Sky.pass(body, now, here);
        const points = [];
        for (let i = 0; i <= 48; i++) {
            const { azimuth, altitude } = Sky.at(body, rise + (set - rise) * i / 48, here);
            const { x, y } = this.point(azimuth, Math.max(0, altitude));
            points.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
        }
        return svg('path', { d: `M${points.join('L')}`, class: `path ${body}` });
    },

    // Where each name goes next to its symbol: towards the middle if there is room, and never over
    // the edge of the picture or over the letters, the other symbol or its name
    names(at) {
        const HALF = { sun: 14, moon: 19 }; // half the width of each name
        const places = body => {
            const above = { x: 0, y: -20 };
            const below = { x: 0, y: 28 };
            const side = 20 + HALF[body];
            const beside = [{ x: side, y: 5 }, { x: -side, y: 5 }];
            const corners = beside.flatMap(({ x }) => [{ x: x * 0.85, y: -11 }, { x: x * 0.85, y: 21 }]);
            return [...(at[body].y > 0 ? [above, below] : [below, above]), ...(at[body].x > 0 ? beside.reverse() : beside), ...corners];
        };
        const box = (body, { x, y }) => ({ left: at[body].x + x - HALF[body], right: at[body].x + x + HALF[body], top: at[body].y + y - 12, bottom: at[body].y + y + 4 });
        const disc = body => ({ left: at[body].x - 15, right: at[body].x + 15, top: at[body].y - 15, bottom: at[body].y + 15 });
        const touch = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const letters = [0, 90, 180, 270].map(angle => this.point(angle, -1)).map(({ x, y }) => [x, y].map(at => at * this.LETTERS / this.BELOW))
            .map(([x, y]) => ({ left: x - 8, right: x + 8, top: y - 8, bottom: y + 8 }));
        const clear = a => !letters.some(letter => touch(a, letter));
        const inside = a => a.left > -184 && a.right < 184 && a.top > -184 && a.bottom < 184;
        const fits = (sun, moon) => {
            const [a, b] = [box('sun', sun), box('moon', moon)];
            return inside(a) && inside(b) && !touch(a, b) && !touch(a, disc('moon')) && !touch(b, disc('sun')) && clear(a) && clear(b);
        };
        for (const sun of places('sun')) {
            const moon = places('moon').find(place => fits(sun, place));
            if (moon) return { sun, moon };
        }
        return { sun: places('sun')[0], moon: places('moon')[1] };
    },

    draw(now, here, summary) {
        const at = Object.fromEntries(Object.keys(NAMES).map(body => {
            const { azimuth, altitude } = Sky.at(body, now, here);
            return [body, { ...this.point(azimuth, altitude), down: altitude < 0 }];
        }));
        const names = this.names(at);
        const symbol = (body, shape) => svg('g', { class: `body${at[body].down ? ' down' : ''}`, transform: `translate(${at[body].x.toFixed(1)} ${at[body].y.toFixed(1)})` }, [
            shape,
            svg('text', names[body], NAMES[body])
        ]);
        const sun = svg('g', { transform: 'scale(1.25) translate(-12 -12)' });
        sun.innerHTML = Icons.shape('fair');
        return svg('svg', { viewBox: '-184 -184 368 368', class: 'dial', role: 'img', 'aria-label': summary }, [
            svg('circle', { r: this.HORIZON, class: 'sky-disc' }),
            ...[30, 60].map(altitude => svg('circle', { r: this.HORIZON * (90 - altitude) / 90, class: 'ring-line' })),
            svg('path', { d: 'M-4 0H4M0 -4V4', class: 'ring-line' }),
            ...['N', 'E', 'S', 'W'].map((letter, i) => {
                const { x, y } = this.point(i * 90, -1);
                return svg('text', { x: x * this.LETTERS / this.BELOW, y: y * this.LETTERS / this.BELOW + 5, class: 'letter' }, letter);
            }),
            this.path('sun', now, here),
            this.path('moon', now, here),
            symbol('sun', sun),
            symbol('moon', moonShape(11, Sky.moon(now).fraction, leaning(now, here)))
        ]);
    }
};

// ---- In words ----

// time is the one shown, and now is the real one, which "tomorrow" is counted from
function whereabouts(body, time, now, here) {
    const { azimuth, altitude } = Sky.at(body, time, here);
    const towards = Sky.direction(azimuth);
    if (altitude < 0) {
        const rise = Sky.next(body, 'rise', time, here);
        return {
            title: 'Below the horizon',
            exact: `${Math.round(-altitude)}° below, direction ${Sky.degrees(azimuth)}`,
            next: `Rises ${Sky.when(rise, now)} in the ${Sky.direction(Sky.at(body, rise, here).azimuth)}`
        };
    }
    return {
        title: altitude >= 89 ? 'Straight overhead' : altitude >= 80 ? `Almost overhead, slightly ${towards}`
            : `${altitude < 15 ? 'Low in' : altitude < 55 ? 'In' : 'High in'} the ${towards}`,
        exact: `${Math.round(altitude)}° up, direction ${Sky.degrees(azimuth)}`,
        next: `Sets ${Sky.when(Sky.next(body, 'set', time, here), now)}`
    };
}

function renderSky(time, now, here) {
    const words = { sun: whereabouts('sun', time, now, here), moon: whereabouts('moon', time, now, here) };
    const summary = Object.entries(words).map(([body, { title, exact }]) => `${NAMES[body]}: ${title}, ${exact}.`).join(' ');
    $('now-place').textContent = here.name ? `${here.near ? 'Near ' : ''}${here.name}` : '';
    put('dial', [Dial.draw(time, here, summary)]);
    put('now-bodies', Object.entries(words).map(([body, { title, exact, next }]) => make('div', 'where', [
        body === 'sun' ? Icons.draw('fair') : moonIcon(time, leaning(time, here)),
        make('div', '', [
            make('h2', 'muted', NAMES[body]),
            make('div', 'group-title', title),
            make('div', 'muted', exact),
            make('div', 'muted', next)
        ])
    ])));
}

// ---- The slider, which moves the time shown up to a day back or ahead ----

const Slider = {
    IDLE: 10 * MINUTE,   // left alone for this long, the page goes back to the present
    from: 0,             // the time in the middle of the slider
    touched: 0,

    // The time to show. It stays as chosen while the clock goes on, and is a round one, like 3:10 am.
    time(now) {
        const moved = Number($('time').value);
        if (moved === 0 || now - this.touched > this.IDLE) {
            $('time').value = 0;
            this.from = now;
            return now;
        }
        return Math.round((this.from + moved * MINUTE) / (10 * MINUTE)) * 10 * MINUTE;
    },

    render(time, now) {
        const live = time === now;
        const text = live ? `Now, ${Sky.clock(now)}` : Sky.when(time, now);
        $('chosen-time').textContent = text;
        $('time').setAttribute('aria-valuetext', text);
        $('to-now').classList.toggle('unused', live);
    },

    start() {
        let waiting = false;
        $('time').addEventListener('input', () => {
            this.touched = Date.now();
            if (waiting) return;
            waiting = true;
            requestAnimationFrame(() => {
                waiting = false;
                renderTime(Date.now(), Sky.place());
            });
        });
        $('to-now').addEventListener('click', () => {
            $('time').value = 0;
            renderTime(Date.now(), Sky.place());
            $('time').focus({ preventScroll: true });
        });
    }
};

// ---- The day's times ----

function renderDay(time, now, here) {
    const bodies = Object.keys(NAMES);
    const times = bodies.map(body => Sky.times(body, time, here));
    const cell = (body, event, at) => {
        if (!at) {
            // Only the moon misses a day
            const next = Sky.next(body, event, time, here);
            return make('td', '', [make('strong', 'muted', 'None this day'), make('span', 'small', `Next ${Sky.when(next, now)}`)]);
        }
        const { azimuth, altitude } = Sky.at(body, at, here);
        return make('td', '', [
            make('strong', '', Sky.clock(at)),
            make('span', 'small', event === 'highest'
                ? `${Math.round(altitude)}° up, to the ${azimuth > 90 && azimuth < 270 ? 'south' : 'north'}`
                : `${Sky.direction(azimuth)}, ${Sky.degrees(azimuth)}`)
        ]);
    };
    const header = (text, scope) => {
        const node = make('th', '', text);
        node.scope = scope;
        return node;
    };
    const days = Math.round((Sky.dayStart(time) - Sky.dayStart(now)) / Sky.DAY);
    $('today-title').textContent = { '-1': 'Yesterday', 0: 'Today', 1: 'Tomorrow' }[days];
    $('today-when').textContent = Time.format(time, { weekday: 'long', day: 'numeric', month: 'short' });
    put('today-body', [make('table', 'times', [
        make('thead', '', make('tr', '', [make('td'), ...bodies.map(body => header(NAMES[body], 'col'))])),
        make('tbody', '', Object.entries({ rise: 'Rises', highest: 'Highest', set: 'Sets' }).map(([event, label]) =>
            make('tr', '', [header(label, 'row'), ...bodies.map((body, i) => cell(body, event, times[i][event]))])))
    ])]);
}

// ---- The moon's phase ----

function renderPhase(now, here) {
    const { fraction, waxing } = Sky.moon(now);
    const { name, main } = Sky.phase(now);
    const phases = [];
    for (let time = now; phases.length < 4; time = phases.at(-1).time + MINUTE) phases.push(Sky.nextPhase(time));
    const inDays = time => {
        const days = Math.round((Sky.dayStart(time) - Sky.dayStart(now)) / Sky.DAY);
        return days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
    };
    put('phase-body', [
        make('div', 'one-line', [
            moonIcon(now, leaning(now, here)),
            make('div', '', [
                make('div', 'group-title', name),
                make('div', 'muted', `${Math.round(fraction * 100)}% lit${main ? '' : `, ${waxing ? 'growing' : 'shrinking'} each night`}`)
            ])
        ]),
        make('ul', 'phases', phases.map(({ name, time }) => make('li', '', [
            // The usual picture: the lit side on the right while it grows and on the left while it shrinks
            moonIcon(time, name === 'Last quarter' ? 90 : -90),
            make('span', 'group-title', name),
            make('span', 'muted', `${Time.format(time, { weekday: 'short', day: 'numeric', month: 'short' })}, ${Sky.clock(time)}`),
            make('span', 'small', inDays(time))
        ])))
    ]);
}

// ---- The month, with the moon on each day ----

const Calendar = {
    WEEKDAYS: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    day: null,       // the start of the day picked, or null for today
    month: null,     // the start of the first day of the month shown, or null for the one with that day

    // The Singapore day at a time, and the start of a month there
    parts(time) {
        const there = new Date(+time + 8 * HOUR);
        return { year: there.getUTCFullYear(), month: there.getUTCMonth(), date: there.getUTCDate(), weekday: there.getUTCDay() };
    },
    firstOf: (year, month) => Date.UTC(year, month, 1) - 8 * HOUR,

    picked: () => Calendar.day ?? Sky.dayStart(Date.now()),

    shown() {
        const { year, month } = this.parts(this.month ?? this.picked());
        return { year, month };
    },

    // The moon at midday, or at the moment of a main phase on the day it has one
    moon(day) {
        const midday = day + Sky.DAY / 2;
        const { name, main, time } = Sky.phase(midday);
        const { fraction, waxing } = Sky.moon(main ? time : midday);
        return { name, main, time, lit: `${Math.round(fraction * 100)}% lit`, picture: () => moonIcon(main ? time : midday, waxing ? -90 : 90) };
    },

    cell(day, today) {
        const moon = this.moon(day);
        const button = make('button', '', [
            make('span', 'date', String(this.parts(day).date)),
            moon.picture(),
            make('span', 'small', moon.main ? moon.name.split(' ')[0] : '')
        ]);
        button.dataset.day = day;
        button.setAttribute('aria-label', `${Time.format(day, { day: 'numeric', month: 'long' })}, ${moon.name}, ${moon.lit}`);
        button.setAttribute('aria-pressed', day === this.picked());
        if (day === today) button.setAttribute('aria-current', 'date');
        // The Tab key stops once in the month, and the arrow keys go from day to day
        button.tabIndex = day === this.picked() || (this.month !== null && this.parts(day).date === 1) ? 0 : -1;
        return make('td', '', button);
    },

    render(now, here) {
        const { year, month } = this.shown();
        const first = this.firstOf(year, month);
        const days = Math.round((this.firstOf(year, month + 1) - first) / Sky.DAY);
        const blanks = this.parts(first).weekday;
        const cells = [...Array(blanks).fill(null), ...Array.from({ length: days }, (_, i) => first + i * Sky.DAY)];
        const today = Sky.dayStart(now);
        const rows = [];
        for (let i = 0; i < cells.length; i += 7) {
            rows.push(make('tr', '', cells.slice(i, i + 7).map(day => (day === null ? make('td') : this.cell(day, today)))));
        }
        const table = make('table', 'month', [
            make('thead', '', make('tr', '', this.WEEKDAYS.map(name => {
                const node = make('th', '', name.slice(0, 3));
                node.scope = 'col';
                node.abbr = name;
                return node;
            }))),
            make('tbody', '', rows)
        ]);
        table.setAttribute('aria-labelledby', 'month-name');
        $('month-name').textContent = Time.format(first, { month: 'long', year: 'numeric' });
        $('this-month').classList.toggle('unused', this.day === null && this.month === null);
        put('month', [table]);
        this.renderPicked(here);
    },

    // The day picked, in words
    renderPicked(here) {
        const day = this.picked();
        const { name, main, time, lit } = this.moon(day);
        const { rise, set } = Sky.times('moon', day, here);
        const events = [rise && { time: rise, text: `rises ${Sky.clock(rise)}` }, set && { time: set, text: `sets ${Sky.clock(set)}` }]
            .filter(Boolean).sort((a, b) => a.time - b.time).map(({ text }) => text);
        const missing = !rise ? '. No moonrise this day' : !set ? '. No moonset this day' : '';
        const words = events.join(', ') + missing;
        put('picked-day', [
            make('div', 'group-title', Time.format(day, { weekday: 'long', day: 'numeric', month: 'long' })),
            make('div', '', `${name}${main ? ` at ${Sky.clock(time)}` : ''}, ${lit}`),
            make('div', 'muted', words.charAt(0).toUpperCase() + words.slice(1))
        ]);
    },

    pick(day) {
        this.day = day === Sky.dayStart(Date.now()) ? null : day;
        this.month = null;
        this.render(Date.now(), Sky.place());
        $('month').querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
    },

    turn(months) {
        const { year, month } = this.shown();
        const next = this.firstOf(year, month + months);
        const own = this.parts(this.picked());
        this.month = next === this.firstOf(own.year, own.month) ? null : next;
        this.render(Date.now(), Sky.place());
    },

    start() {
        $('month').addEventListener('click', event => {
            const button = event.target.closest('button');
            if (button) this.pick(Number(button.dataset.day));
        });
        $('month').addEventListener('keydown', event => {
            const days = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
            const from = event.target.closest('button');
            if (!days || !from) return;
            event.preventDefault();
            this.pick(Number(from.dataset.day) + days * Sky.DAY);
        });
        $('month-back').addEventListener('click', () => this.turn(-1));
        $('month-ahead').addEventListener('click', () => this.turn(1));
        $('this-month').addEventListener('click', () => this.pick(Sky.dayStart(Date.now())));
    }
};

// ---- The page as a whole ----

// What the slider moves
function renderTime(now, here) {
    const time = Slider.time(now);
    Slider.render(time, now);
    renderSky(time, now, here);
    renderDay(time, now, here);
}

function render() {
    if (document.hidden) return;
    const now = Date.now();
    const here = Sky.place();
    renderTime(now, here);
    renderPhase(now, here);
    Calendar.render(now, here);
    $('about-place').textContent = `For ${here.name || 'the middle of Singapore'}. Times differ by less than 2 minutes across the island.`;
}

// The same choice as on the weather page: the device's, until the user picks one
const Theme = {
    device: matchMedia('(prefers-color-scheme: dark)'),

    render() {
        const dark = Store.read('darkMode') ?? this.device.matches;
        document.documentElement.dataset.theme = dark ? 'dark' : 'light';
        $('theme-toggle').replaceChildren(Icons.draw(dark ? 'light' : 'dark'));
        $('theme-toggle').setAttribute('aria-label', dark ? 'Light mode' : 'Dark mode');
        return dark;
    },

    start() {
        this.render();
        $('theme-toggle').addEventListener('click', () => {
            Store.write('darkMode', document.documentElement.dataset.theme !== 'dark');
            this.render();
        });
        this.device.addEventListener('change', () => this.render());
    }
};

document.addEventListener('DOMContentLoaded', () => {
    Theme.start();
    Slider.start();
    Calendar.start();
    render();
    setInterval(render, MINUTE / 2);
    document.addEventListener('visibilitychange', render);
    window.addEventListener('hashchange', render);
});
