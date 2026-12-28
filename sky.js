/*
Where the sun and moon are, when they rise and set, and the moon's phase. All of it is worked out
on the device by SunCalc (vendor/suncalc.js), so there is no feed to wait for.
Used by sun-moon.html, and by the line with today's sunrise and sunset on the weather page.
*/
const Sky = (() => {
    const DAY = 24 * HOUR;
    const SINGAPORE = { name: '', lat: 1.3521, lon: 103.8198 };
    const ZONE = 480; // Singapore's time zone in minutes, so that a day is always a Singapore day

    // The nearest of eight, since the degrees are always given as well
    const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
    const direction = azimuth => POINTS[Math.round(azimuth / 45) % 8];
    const degrees = angle => `${Math.round(angle) % 360}°`;

    // ---- The place: the one chosen on the weather page ----

    // A phone's own location is never saved. The weather page passes on only the name of the
    // forecast area it is in, after the # of the link. Across Singapore it changes the times by
    // less than two minutes, so without a place the middle of the island does well.
    function place() {
        const saved = Store.read('nearMe.place');
        let passed = '';
        try { passed = decodeURIComponent(location.hash.slice(1)); } catch { /* not a name */ }
        const area = NearMe.AREAS.find(a => a.name === (saved?.gps ? passed : saved?.area));
        return area ? { ...area, near: Boolean(saved.gps) } : SINGAPORE;
    }

    // ---- Times ----

    const dayStart = time => Math.floor((time + 8 * HOUR) / DAY) * DAY - 8 * HOUR;

    // To the nearest minute, but never into the next day
    function clock(time) {
        const near = Math.round(time / MINUTE) * MINUTE;
        const text = Time.format(dayStart(near) === dayStart(+time) ? near : time, { hour: 'numeric', minute: '2-digit', hour12: true });
        return text.toLowerCase();
    }

    // "7:05 am", "7:05 am tomorrow", "7:05 am yesterday" or "7:05 am, 29 Dec"
    function when(time, now) {
        const days = Math.round((dayStart(+time) - dayStart(now)) / DAY);
        if (days === 0) return clock(time);
        if (Math.abs(days) === 1) return `${clock(time)} ${days > 0 ? 'tomorrow' : 'yesterday'}`;
        return `${clock(time)}, ${Time.format(time, { day: 'numeric', month: 'short' })}`;
    }

    // ---- The sun and moon ----

    const BODIES = {
        sun: {
            at: (time, { lat, lon }) => SunCalc.getPosition(new Date(time), lat, lon),
            times(time, { lat, lon }) {
                const { sunrise, solarNoon, sunset } = SunCalc.getTimes(new Date(time), lat, lon, 0, ZONE);
                return { rise: sunrise, highest: solarNoon, set: sunset };
            }
        },
        moon: {
            at: (time, { lat, lon }) => SunCalc.getMoonPosition(new Date(time), lat, lon),
            // Each of these is missing on one day or so a month, because the moon is about
            // 50 minutes later every day
            times(time, { lat, lon }) {
                const { rise, transit, set } = SunCalc.getMoonTimes(new Date(time), lat, lon, ZONE);
                return { rise, highest: transit, set };
            }
        }
    };

    // The first rise, highest point or set after a time
    function next(body, event, time, here) {
        for (let day = 0; day < 4; day++) {
            const found = BODIES[body].times(time + day * DAY, here)[event];
            if (found && +found > time) return +found;
        }
        return null;
    }

    // From rising to setting: the time above the horizon that is going on now, or else the next one
    function pass(body, now, here) {
        const up = BODIES[body].times(now, here);
        const set = next(body, 'set', now, here);
        const rise = [-1, 0, 1, 2].map(day => BODIES[body].times(now + day * DAY, here).rise)
            .filter(time => time && +time < set).at(-1);
        return { rise: +(rise || up.rise), set };
    }

    // ---- The moon's phase ----

    const PHASES = ['New moon', 'First quarter', 'Full moon', 'Last quarter'];
    const quarterOf = time => Math.floor(SunCalc.getMoonIllumination(new Date(time)).phase * 4) % 4;

    // The next new moon, first quarter, full moon or last quarter after a time
    function nextPhase(time) {
        const before = quarterOf(time);
        let from = time;
        while (quarterOf(from + DAY) === before) from += DAY;
        let to = from + DAY;
        while (to - from > 1000) {
            const middle = (from + to) / 2;
            if (quarterOf(middle) === before) from = middle;
            else to = middle;
        }
        return { name: PHASES[(before + 1) % 4], time: to };
    }

    // The four main phases last a moment, so each names only the day it falls on
    function phase(now) {
        const main = nextPhase(dayStart(now));
        if (main.time < dayStart(now) + DAY) return { name: main.name, main: true, time: main.time };
        const name = ['Waxing crescent', 'Waxing gibbous', 'Waning gibbous', 'Waning crescent'][quarterOf(now)];
        return { name, main: false };
    }

    // Which way the lit side faces for someone looking at the moon: degrees anticlockwise from up
    function tilt(time, here) {
        return SunCalc.getMoonIllumination(new Date(time)).angle - BODIES.moon.at(time, here).parallacticAngle;
    }

    return {
        place, clock, when, direction, degrees, next, pass, dayStart, nextPhase, phase, tilt, DAY,
        at: (body, time, here) => BODIES[body].at(time, here),
        times: (body, time, here) => BODIES[body].times(time, here),
        moon: time => SunCalc.getMoonIllumination(new Date(time))
    };
})();

// The line and the button on the weather page, which open sun-moon.html
const SunLine = {
    render() {
        const place = NearMe.place();
        const here = place || Sky.place();
        const { rise, set } = Sky.times('sun', Date.now(), here);
        const text = `Sunrise ${Sky.clock(rise)}, sunset ${Sky.clock(set)}`;
        const link = make('a', 'sun-line', [Icons.draw('fair'), make('span', '', text), make('span', 'more', 'More')]);
        link.setAttribute('aria-label', `${text}. More about the sun and moon`);
        link.href = `sun-moon.html${place?.gps && place.name ? `#${encodeURIComponent(place.name)}` : ''}`;
        put('sun-line', [link]);
        $('sky-link').href = link.href;
        put('sky-link', [Icons.draw('sky')]);
    }
};
