/*
What NEA's stations measured, on the simple map: how much rain each gauge collected, and which way
the wind blows. The forecast is on the same map in script.js, and the user picks one of the three.
*/
const Measured = (() => {
    const KNOT = 1.852;     // km/h
    const CALM = 1;         // km/h: below this, the direction means nothing

    // How hard it rains, in millimetres an hour, and what that is like. From 10 mm up, this follows the
    // Japan Meteorological Agency's guide: https://www.jma.go.jp/jma/kishou/know/yougo_hp/amehyo.html
    // Below that it follows tenki.jp, where some people take an umbrella at 1 mm and most do at 2 mm:
    // https://tenki.jp/suppl/m_seta/2025/08/12/32679.html
    // The driving advice below 20 mm is the usual advice for wet roads, since neither gives any.
    const RAIN = [
        { below: 2, drops: 0, size: 12, label: 'Drizzle', walk: 'An umbrella is optional', drive: 'Wet road, so brake a little earlier' },
        { below: 10, drops: 1, size: 17, label: 'Rain', walk: 'Take an umbrella', drive: 'Lights on, and keep a longer gap' },
        { below: 20, drops: 2, size: 21, label: 'Heavy', walk: 'Take an umbrella, but your feet will get wet', drive: 'Slow down, there are puddles across the road' },
        { below: 50, drops: 3, size: 24, label: 'Downpour', walk: 'You’ll get wet even with an umbrella', drive: 'Go much slower: it’s hard to see, and tyres can slide' },
        { below: Infinity, drops: 3, size: 28, label: 'Torrential', walk: 'An umbrella is no use, so wait indoors', drive: 'Dangerous to drive, so wait if you can' }
    ];
    const DRY = { label: 'No rain', walk: 'No umbrella needed right now', drive: 'No rain on the road right now' };
    const WIND = [
        { below: 10, size: 20, label: 'Under 10' }, { below: 20, size: 25, label: '10 to 20' },
        { below: 40, size: 30, label: '20 to 40' }, { below: Infinity, size: 35, label: '40+ km/h' }
    ];

    let view = 'forecast';  // or 'rain' or 'wind'
    let selected = '';      // the station the user tapped
    let listOpen = false;
    let guideOpen = false;

    const level = (bands, value) => bands.findIndex(band => value < band.below);
    const { svg } = Compass;

    // The names in the water, as boxes: a letter is about 5.6 units wide
    const nameBoxes = Island.names.map(([name, x, y, anchor]) => {
        const wide = name.length * 5.6;
        const left = x - { start: 0, middle: wide / 2, end: wide }[anchor];
        return { left, right: left + wide, top: y - 9, bottom: y + 3 };
    });

    // Where a station's speed goes: at the arrow's tail, or else as near to it as there is room, clear
    // of the arrow's head, the names and the edge of the map. turn is where the tail is.
    function speedPlace(s, size, turn) {
        const half = String(s.value).length * 3.2 + 1;
        const places = [0, 35, -35, 65, -65, 90, -90].map(step => {
            const angle = (turn + step) * Math.PI / 180;
            // An arrow is much longer than it is wide
            const away = (step === 0 ? size / 2 : Math.abs(step) < 60 ? size / 2 - 2 : size / 4) + 6;
            return { x: Math.sin(angle) * away, y: -Math.cos(angle) * away + 3.5 };
        });
        return places.find(({ x, y }) => {
            const box = { left: s.x + x - half, right: s.x + x + half, top: s.y + y - 9, bottom: s.y + y + 1 };
            return box.left > 1 && box.right < Island.WIDTH - 1 && box.top > 1 && box.bottom < Island.HEIGHT - 1
                && !nameBoxes.some(n => n.left < box.right && n.right > box.left && n.top < box.bottom && n.bottom > box.top);
        }) || places[0];
    }

    // Some stations have only a number for a name
    const nameOf = place => (/^Station S\d+$/.test(place.name) ? `Station near ${NearMe.nearest(NearMe.areas(), place).name}` : place.name);

    const inText = place => nameOf(place).replace(/^Station near/, 'the station near');

    // ---- The two maps. Each says what its stations are, and how to draw and name one. ----

    const maps = {
        rain: {
            title: () => 'Rain now',
            feeds: ['rain'],
            bands: RAIN,

            // Gauges send their readings at different moments, so the latest can be missing for many.
            // Those are shown up to the reading before. value is the amount in an hour at this rate.
            stations() {
                const { data } = Feeds.all.rain;
                if (!data) return null;
                const all = [...data.places, ...(data.late || [])].filter(p => isNumber(p.recent))
                    .map(p => ({ ...p, over: Math.min(p.minutes, RAIN_NOW) })).map(p => ({ ...p, lately: p.value, value: p.recent * 60 / p.over }));
                // Just after midnight there are fewer readings to add up
                const longest = Math.max(...all.map(p => p.over));
                return all.filter(p => p.over >= longest - RAIN_STEP);
            },
            time: () => Feeds.all.rain.data.time,
            when: time => `To ${Time.clock(time)}`,
            shown: s => s.value > 0,
            words: s => (s.value > 0 ? RAIN[level(RAIN, s.value)].label : DRY.label),
            amount: s => `${s.recent}\u00a0mm in the ${s.over} minutes to ${Time.clock(s.until)}`,

            // Drizzle is a hollow drop and rain a solid one. Harder rain has more drops, so that the levels
            // can be told apart without their colours. Behind them is a disc in the same colour.
            shape(s, size) {
                const { drops } = RAIN[level(RAIN, s.value)];
                const drop = ([x, y, scale]) => svg('g', { transform: `translate(${x} ${y}) scale(${scale})` }, [
                    svg('path', { class: 'body', d: 'M0-10C3-5.200 6.600-1.500 6.600 2.800a6.600 6.600 0 0 1-13.200 0C-6.600-1.500-3-5.200 0-10z' }),
                    ...(drops > 0 ? [svg('path', { class: 'glint', d: 'M-3.600 2.600a3.600 3.600 0 0 0 2.800 3.500' })] : [])
                ]);
                const at = [[[0, 0, 0.9]], [[0, 0, 1]], [[-4.4, 1.2, 0.68], [4.4, -1.2, 0.68]], [[0, -4.4, 0.56], [-4.3, 3.8, 0.56], [4.3, 3.8, 0.56]]];
                return svg('g', drops > 0 ? {} : { class: 'hollow' }, [
                    ...(drops > 0 ? [svg('circle', { class: 'glow', r: size * 0.7 })] : []),
                    svg('g', { transform: `scale(${size / 20})` }, at[drops].map(drop))
                ]);
            },

            summary(stations) {
                const wet = stations.filter(this.shown);
                if (wet.length === 0) return `No rain at any of the ${stations.length} gauges.`;
                const hardest = wet.reduce((a, b) => (b.value > a.value ? b : a));
                const words = this.words(hardest);
                const same = wet.every(s => this.words(s) === words);
                return `${same ? words : 'Rain'} at ${wet.length} of ${stations.length} gauges.${same ? '' : ` It’s hardest at ${inText(hardest)}: ${words.toLowerCase()}.`}`;
            },

            // What the rain at one gauge means for someone going out there
            advice(s) {
                const { label, walk, drive } = s.value > 0 ? RAIN[level(RAIN, s.value)]
                    : s.minutes > s.over && s.lately > 0 ? { ...DRY, label: 'Rain has stopped', drive: 'The road may still be wet' } : DRY;
                const line = (icon, text) => make('div', 'advice-line', [Icons.draw(icon), make('span', '', text)]);
                return make('div', 'advice', [
                    make('div', 'group-title', label), line('umbrella', walk), line('car', drive), make('div', 'small', this.amount(s))
                ]);
            },
            listed: stations => stations.filter(s => s.value > 0).sort((a, b) => b.value - a.value),
            listTitle: count => `${count} ${count === 1 ? 'gauge' : 'gauges'} with rain`,
            note: 'Each drop is one of NEA’s rain gauges, and each small dot is one with no rain. This isn’t a radar map: a shower between gauges, or out at sea, doesn’t show. What each kind of rain is like comes mainly from the Japan Meteorological Agency’s guide. Rain can change in minutes, so on the road go by what you see.'
        },

        wind: {
            title: () => 'Wind now',
            feeds: ['windSpeed', 'windDirection'],
            bands: WIND,
            stations() {
                const [speed, direction] = this.feeds.map(name => Feeds.all[name].data);
                if (!speed || !direction) return null;
                const from = new Map(direction.places.map(p => [p.id, p.value]));
                return speed.places.filter(p => from.has(p.id)).map(p => ({ ...p, value: Math.round(p.value * KNOT), from: from.get(p.id) }));
            },
            // The older of the two, which can be a few minutes apart
            time() { return this.feeds.map(name => Feeds.all[name].data.time).sort((a, b) => new Date(a) - new Date(b))[0]; },
            when: time => Time.clock(time),
            shown: () => true,
            words: s => (s.value < CALM ? 'no wind' : `from the ${Sky.direction(s.from)}, ${s.value}\u00a0km/h`),

            // NEA gives the direction that the wind comes from. The arrow points where it goes, with one
            // half in the light and the other in the shade.
            shape(s, size) {
                if (s.value < CALM) return svg('circle', { class: 'calm', r: 4 });
                const { x, y } = speedPlace(s, size, s.from);
                return svg('g', {}, [
                    svg('g', { transform: `rotate(${s.from + 180}) scale(${size / 30})` }, [
                        svg('path', { class: 'body', d: 'M0-15L8-2.500 2.600-4.600 3.600 14 0 10.500-3.600 14-2.600-4.600-8-2.500z' }),
                        svg('path', { class: 'shade', d: 'M0-15L8-2.500 2.600-4.600 3.600 14 0 10.500z' })
                    ]),
                    svg('text', { class: 'speed', x: x.toFixed(1), y: y.toFixed(1) }, String(s.value))
                ]);
            },

            // The middle of all directions, with strong winds counting for more
            summary(stations) {
                const part = f => stations.reduce((sum, s) => sum + s.value * f(s.from * Math.PI / 180), 0);
                const [x, y, total] = [part(Math.sin), part(Math.cos), part(() => 1)];
                const top = stations.reduce((a, b) => (b.value > a.value ? b : a));
                if (top.value < CALM) return 'No wind at any station.';
                const towards = Math.hypot(x, y) < total / 2 ? 'Wind from different directions'
                    : `Mostly from the ${Sky.direction((Math.atan2(x, y) * 180 / Math.PI + 360) % 360)}`;
                return `${towards}. The strongest is ${top.value}\u00a0km/h at ${inText(top)}.`;
            },
            listed: stations => [...stations].sort((a, b) => b.value - a.value),
            listTitle: count => `All ${count} stations`,
            note: 'Arrows point the way the wind is blowing, so a wind from the north points down. The numbers are km/h, averaged over 10 minutes. Buildings and trees near a station can turn the wind.'
        }
    };

    // ---- Drawing ----

    const symbol = (map, s, size) => {
        const node = map.shape({ x: 0, y: 0, ...s }, size);
        node.classList.add(view, `level-${level(map.bands, s.value)}`);
        return node;
    };

    function drawMap(map, stations, marked) {
        const sizeOf = s => (map.shown(s) ? map.bands[level(map.bands, s.value)].size : 4);
        const at = DotMap.spread(stations.filter(map.shown), sizeOf);
        const quiet = stations.filter(s => !map.shown(s)).map(s => ({ ...s, x: Island.x(s.lon), y: Island.y(s.lat), size: 4 }));
        const node = DotMap.base(stations.length > 0 ? `Map. ${map.summary(stations)} The list below says the same.` : 'Map with no readings to show.');
        quiet.forEach(s => node.append(svg('circle', { cx: s.x, cy: s.y, r: 1.7, class: 'dry', 'data-area': s.id })));
        const mark = [...at, ...quiet].find(s => s.id === marked?.id);
        if (mark) node.append(svg('circle', { cx: mark.x, cy: mark.y, r: mark.size / 2 + 3.5, class: 'ring' }));
        at.sort((a, b) => a.value - b.value).forEach(s => {
            node.append(svg('g', { transform: `translate(${s.x} ${s.y})`, 'data-area': s.id }, symbol(map, s, s.size)));
        });
        // Again on top, without its middle, since the symbols around it can cover it
        if (mark) node.append(svg('circle', { cx: mark.x, cy: mark.y, r: mark.size / 2 + 3.5, class: 'ring over' }));
        const place = NearMe.place();
        if (place) {
            const [cx, cy] = [Island.x(place.lon), Island.y(place.lat)];
            // The ring says enough if the station is that close, and the dot would cover it
            const covered = mark && Math.hypot(mark.x - cx, mark.y - cy) < mark.size / 2 + 3;
            if (!covered) node.append(svg('circle', { cx, cy, r: 3.6, class: 'me here-dot' }));
        }
        if (Compass.on) node.append(...DotMap.facing(NearMe.areas().map(a => ({ ...a, x: Island.x(a.lon), y: Island.y(a.lat), size: 8 }))));
        return node;
    }

    // What each kind of rain means, for all of them
    function guide(map) {
        const details = make('details', 'stations', [
            make('summary', 'line', make('span', 'group-title', 'Umbrella or not, and driving')),
            ...map.bands.map((band, i) => make('div', 'guide-row', [
                svg('svg', { viewBox: '-15 -15 30 30', 'aria-hidden': 'true' }, symbol(map, { value: i > 0 ? map.bands[i - 1].below : 1 }, 22)),
                make('div', '', [make('strong', '', band.label), ...[['umbrella', band.walk], ['car', band.drive]].map(([icon, text]) =>
                    make('div', 'advice-line', [Icons.draw(icon), make('span', '', text)]))])
            ]))
        ]);
        details.open = guideOpen;
        details.addEventListener('toggle', () => { guideOpen = details.open; });
        return details;
    }

    // One of each step, in the order of strength. For wind they all point down, like a wind from the north.
    const key = map => make('div', 'map-key', map.bands.map(({ size, label }, i) => {
        const picture = symbol(map, { value: i > 0 ? map.bands[i - 1].below : map.bands[0].below / 2, from: 0 }, size * 0.8);
        picture.querySelector('.speed')?.remove();
        return make('span', '', [svg('svg', { viewBox: '-15 -15 30 30', 'aria-hidden': 'true' }, picture), label]);
    }));

    function list(map, stations) {
        const rows = map.listed(stations);
        if (rows.length === 0) return null;
        const details = make('details', 'stations', [
            make('summary', 'line', make('span', 'group-title', map.listTitle(rows.length))),
            make('ul', '', rows.map(s => {
                const picture = symbol(map, s, view === 'wind' ? 24 : 18);
                picture.querySelector('.speed')?.remove();
                const words = map.words(s) + (view === 'rain' ? `, ${s.recent}\u00a0mm` : '');
                return make('li', '', [svg('svg', { viewBox: '-15 -15 30 30', 'aria-hidden': 'true' }, picture),
                    make('span', '', nameOf(s)), make('span', 'muted', words[0].toUpperCase() + words.slice(1))]);
            }))
        ]);
        details.open = listOpen;
        details.addEventListener('toggle', () => { listOpen = details.open; });
        return details;
    }

    function render() {
        const map = maps[view];
        const stations = map.stations();
        const feeds = map.feeds.map(name => Feeds.all[name]);
        const failed = map.feeds.find(name => Missing.reason(name, stations?.length > 0));
        const waiting = !stations && !failed;
        const time = stations && map.time();
        const old = time && Date.now() - new Date(time) > FEEDS[map.feeds[0]].old;
        const error = feeds.find(feed => feed.error)?.error;
        $('two-hour-title').textContent = map.title();
        $('two-hour-when').textContent = stations ? map.when(time) : '';
        put('two-hour-status', failed ? [Missing.link()] : waiting ? [make('span', '', 'Loading…')]
            : old ? [make('span', '', `Old reading. ${error || 'NEA hasn’t sent a newer one yet.'}`)] : []);
        $('two-hour-status').classList.toggle('warning', Boolean(old));
        $('two-hour').classList.remove('ended', 'empty');

        const place = NearMe.place();
        const near = place && stations?.length ? NearMe.nearest(stations, place) : null;
        const shown = stations?.find(s => s.id === selected) || near;
        put('dot-map', [drawMap(map, stations?.length ? stations : [], shown)]);
        Compass.paint();
        const said = view === 'rain' || !shown ? '' : map.words(shown);
        $('map-caption').textContent = !shown ? (stations?.length ? 'Tap the map to see a station.' : '')
            : shown.id === near?.id ? `Nearest to ${place.name}: ${nameOf(shown)}${said && `, ${said}`}` : `${nameOf(shown)}${said && `: ${said}`}`;
        put('groups', stations?.length ? [
            shown && map.advice?.(shown), key(map), make('p', 'measured-summary', map.summary(stations)), map.advice && guide(map), list(map, stations), make('p', 'small', map.note)
        ].filter(Boolean) : []);
    }

    function show(next) {
        view = next;
        selected = '';
        listOpen = false;
        $('two-hour').classList.toggle('measured', view !== 'forecast');
        if (view === 'forecast') $('two-hour-title').textContent = 'Next 2 hours';
        refreshPage(); // the readings for this map are only asked for once it is wanted
    }

    // Drawn with the rest of the page, since the user can change the set of icons
    function buttons() {
        const focused = document.activeElement?.closest('#map-views button')?.value;
        put('map-views', [['forecast', 'Forecast', 'partly'], ['rain', 'Rain', 'rain'], ['wind', 'Wind', 'wind']].map(([value, label, icon]) => {
            const button = make('button', '', [Icons.draw(icon), label]);
            button.value = value;
            button.setAttribute('aria-pressed', value === view);
            return button;
        }));
        if (focused) $('map-views').querySelector(`[value="${focused}"]`).focus();
    }

    function start() {
        $('map-views').addEventListener('click', event => {
            const button = event.target.closest('button');
            if (button) show(button.value);
        });
    }

    return {
        start, render, buttons, show,
        on: () => view !== 'forecast',
        wants: name => Boolean(maps[view]?.feeds.includes(name)),
        select(id) {
            selected = id;
            render();
        }
    };
})();
