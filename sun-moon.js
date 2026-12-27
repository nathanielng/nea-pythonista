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
    // the edge of the picture or over the other symbol and its name
    names(at) {
        const HALF = { sun: 14, moon: 19 }; // half the width of each name
        const places = body => {
            const above = { x: 0, y: -20 };
            const below = { x: 0, y: 28 };
            const side = 20 + HALF[body];
            const beside = [{ x: side, y: 5 }, { x: -side, y: 5 }];
            return [...(at[body].y > 0 ? [above, below] : [below, above]), ...(at[body].x > 0 ? beside.reverse() : beside)];
        };
        const box = (body, { x, y }) => ({ left: at[body].x + x - HALF[body], right: at[body].x + x + HALF[body], top: at[body].y + y - 12, bottom: at[body].y + y + 4 });
        const disc = body => ({ left: at[body].x - 15, right: at[body].x + 15, top: at[body].y - 15, bottom: at[body].y + 15 });
        const touch = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const inside = a => a.left > -184 && a.right < 184 && a.top > -184 && a.bottom < 184;
        for (const sun of places('sun')) {
            for (const moon of places('moon')) {
                const [a, b] = [box('sun', sun), box('moon', moon)];
                if (inside(a) && inside(b) && !touch(a, b) && !touch(a, disc('moon')) && !touch(b, disc('sun'))) return { sun, moon };
            }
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
                return svg('text', { x: x * 142 / this.BELOW, y: y * 142 / this.BELOW + 5, class: 'letter' }, letter);
            }),
            this.path('sun', now, here),
            this.path('moon', now, here),
            symbol('sun', sun),
            symbol('moon', moonShape(11, Sky.moon(now).fraction, leaning(now, here)))
        ]);
    }
};

// ---- In words ----

function whereabouts(body, now, here) {
    const { azimuth, altitude } = Sky.at(body, now, here);
    const towards = Sky.direction(azimuth);
    if (altitude < 0) {
        const rise = Sky.next(body, 'rise', now, here);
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
        next: `Sets ${Sky.when(Sky.next(body, 'set', now, here), now)}`
    };
}

function renderNow(now, here) {
    const words = { sun: whereabouts('sun', now, here), moon: whereabouts('moon', now, here) };
    const summary = Object.entries(words).map(([body, { title, exact }]) => `${NAMES[body]}: ${title}, ${exact}.`).join(' ');
    $('now-when').textContent = `${here.name ? `${here.near ? 'Near ' : ''}${here.name}, ` : ''}${Sky.clock(now)}`;
    put('dial', [Dial.draw(now, here, summary)]);
    put('now-bodies', Object.entries(words).map(([body, { title, exact, next }]) => make('div', 'where', [
        body === 'sun' ? Icons.draw('fair') : moonIcon(now, leaning(now, here)),
        make('div', '', [
            make('h2', 'muted', NAMES[body]),
            make('div', 'group-title', title),
            make('div', 'muted', exact),
            make('div', 'muted', next)
        ])
    ])));
}

// ---- Today ----

function renderToday(now, here) {
    const bodies = Object.keys(NAMES);
    const times = bodies.map(body => Sky.times(body, now, here));
    const cell = (body, event, time) => {
        if (!time) {
            // Only the moon misses a day
            const next = Sky.next(body, event, now, here);
            return make('td', '', [make('strong', 'muted', 'None today'), make('span', 'small', `Next ${Sky.when(next, now)}`)]);
        }
        const { azimuth, altitude } = Sky.at(body, time, here);
        return make('td', '', [
            make('strong', '', Sky.clock(time)),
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
    $('today-when').textContent = Time.format(now, { weekday: 'long', day: 'numeric', month: 'short' });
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

// ---- The page as a whole ----

function render() {
    if (document.hidden) return;
    const now = Date.now();
    const here = Sky.place();
    renderNow(now, here);
    renderToday(now, here);
    renderPhase(now, here);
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
    render();
    setInterval(render, MINUTE / 2);
    document.addEventListener('visibilitychange', render);
    window.addEventListener('hashchange', render);
});
