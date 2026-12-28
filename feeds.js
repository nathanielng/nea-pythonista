/*
The data.gov.sg feeds that the page shows: asking for them within the rate
limit, reading them, and keeping the last reply in the browser.
*/
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const API = 'https://api-open.data.gov.sg/v2/real-time/api/';

const REQUEST_TIMEOUT = 15 * 1000;
// Without a key, data.gov.sg allows 6 requests every 10 seconds. The extra half second allows
// for requests that take longer than others to arrive.
const RATE_LIMIT = 6;
const RATE_LIMIT_PAUSE = 10.5 * 1000;
const CHECK_PAUSE = 10 * 1000;
// The page looks for what is due once a minute. A little under that, or a reply that took a moment
// to arrive would put off the next request to the minute after.
const NEXT_MINUTE = 50 * 1000;

// An error whose message can be shown on the page as it is
class ForecastError extends Error {}

// data.gov.sg works, but NEA has given it nothing for this feed. Its reply is a 404 with this code.
class NoDataError extends Error {}
const NO_DATA = 17;

// Every request to data.gov.sg goes through here, so that the page as a whole stays within the
// rate limit. A request over the limit waits for its turn instead of being refused.
class DataGov {
    constructor() {
        this.queue = [];
        this.pausedUntil = 0;
        this.started = [];
        this.timer = null;
    }

    // Returns the reply as it was sent. A lower priority number goes first.
    get(url, priority = 0) {
        return new Promise((resolve, reject) => {
            this.queue.push({ url, priority, resolve, reject });
            this.queue.sort((a, b) => a.priority - b.priority);
            this.run();
        });
    }

    // The start times are kept in the browser, so that reloading the page doesn't forget them
    recentStarts() {
        const now = Date.now();
        this.started = (Store.read('nea-weather-requests') || this.started)
            .filter(time => time <= now && now - time < RATE_LIMIT_PAUSE);
        return this.started;
    }

    // How long the next request has to wait, in milliseconds
    delay() {
        if (navigator.onLine === false) return 0; // offline, so it fails at once
        const started = this.recentStarts();
        const turn = started.length < RATE_LIMIT ? 0 : started[started.length - RATE_LIMIT] + RATE_LIMIT_PAUSE;
        return Math.max(0, turn - Date.now(), this.pausedUntil - Date.now());
    }

    run() {
        clearTimeout(this.timer);
        while (this.queue.length > 0) {
            const delay = this.delay();
            if (delay > 0) {
                this.timer = setTimeout(() => this.run(), delay);
                return;
            }
            const { url, resolve, reject } = this.queue.shift();
            if (navigator.onLine !== false) this.started.push(Date.now());
            Store.write('nea-weather-requests', this.started);
            this.send(url).then(resolve, reject);
        }
    }

    async send(url) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
        try {
            const response = await fetch(url, { signal: controller.signal });
            if (response.status === 429) {
                this.pausedUntil = Date.now() + RATE_LIMIT_PAUSE;
                throw new ForecastError('data.gov.sg is limiting requests right now.');
            }
            if (response.status === 404 && (await response.json().catch(() => null))?.code === NO_DATA) {
                throw new NoDataError();
            }
            if (!response.ok) {
                throw new ForecastError(`data.gov.sg returned an error (${response.status}).`);
            }
            return await response.json();
        } catch (error) {
            if (error instanceof ForecastError || error instanceof NoDataError) throw error;
            console.error('Request failed:', error);
            if (error instanceof SyntaxError) {
                throw new ForecastError('data.gov.sg sent a reply that this page couldn’t read.');
            }
            throw new ForecastError(navigator.onLine === false
                ? 'You appear to be offline.'
                : 'Couldn’t reach data.gov.sg.');
        } finally {
            clearTimeout(timer);
        }
    }
}

// Browser storage: a convenience only, so failures (private mode, or full) are ignored
const Store = {
    read(key) {
        try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
    },
    write(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* not kept */ }
    }
};

// ---- Times: always Singapore's, whatever the device is set to ----

const Time = {
    format: (time, options) =>
        new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore', ...options }).format(new Date(time)),
    day: time => Time.format(time, { dateStyle: 'short' }),
    hour: time => Number(Time.format(time, { hour: '2-digit', hourCycle: 'h23' })),

    // "7:23 pm", with the date if that isn't today
    clock(time) {
        const text = Time.format(time, { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
        return Time.day(time) === Time.day(Date.now())
            ? text
            : `${Time.format(time, { day: 'numeric', month: 'short' })}, ${text}`;
    },

    // "6 pm", "midday" or "midnight"
    hourName(time) {
        const text = Time.format(time, { hour: 'numeric', hour12: true }).toLowerCase();
        return { '12 am': 'midnight', '0 am': 'midnight', '12 pm': 'midday', '0 pm': 'midday' }[text] || text;
    }
};

// ---- Reading the replies: each parser throws if the reply has another shape ----

const isNumber = value => typeof value === 'number' && Number.isFinite(value);

const latest = (items, timeOf) =>
    items.reduce((a, b) => (!a || new Date(timeOf(b)) > new Date(timeOf(a)) ? b : a), null);

function need(value, what) {
    if (!value || value.length === 0) throw new Error(`no ${what}`);
    return value;
}

function parseTwoHour(data) {
    const item = need(latest(data.items, i => i.timestamp), 'items');
    const textByArea = new Map(item.forecasts.map(f => [f.area, f.forecast]));
    return {
        updated: item.update_timestamp,
        start: item.valid_period.start,
        end: item.valid_period.end,
        areas: need(data.area_metadata.map(a => ({
            name: a.name,
            lat: a.label_location.latitude,
            lon: a.label_location.longitude,
            text: textByArea.get(a.name) || ''
        })), 'areas')
    };
}

function parseToday(data) {
    const record = need(latest(data.records, r => r.updatedTimestamp), 'records');
    const periods = need(record.periods, 'periods').map(p => ({
        start: p.timePeriod.start,
        end: p.timePeriod.end,
        regions: Object.fromEntries(Object.entries(p.regions).map(([name, f]) => [name, f.text]))
    }));
    const { temperature, relativeHumidity, wind } = record.general || {};
    return { updated: record.updatedTimestamp, end: periods.at(-1).end, periods, temperature, humidity: relativeHumidity, wind };
}

function parseFourDay(data) {
    const record = need(latest(data.records, r => r.updatedTimestamp), 'records');
    const days = need(record.forecasts, 'forecasts').map(f => ({
        date: f.timestamp,
        text: f.forecast.summary || f.forecast.text,
        temperature: f.temperature,
        humidity: f.relativeHumidity,
        wind: f.wind
    }));
    return { updated: record.updatedTimestamp, end: new Date(days.at(-1).date).getTime() + 24 * HOUR, days };
}

// Air temperature and wind. Stations without a value are left out, so the nearest
// station that does have one is used instead.
function parseStations(data) {
    const reading = latest(data.readings, r => r.timestamp);
    const values = new Map((reading?.data || []).map(d => [d.stationId, d.value]));
    return {
        time: reading?.timestamp,
        places: data.stations.filter(s => isNumber(values.get(s.id))).map(s => ({
            id: s.id,
            name: s.name === s.id ? `Station ${s.id}` : s.name,
            lat: s.location.latitude,
            lon: s.location.longitude,
            value: values.get(s.id)
        }))
    };
}

// Each rain reading is the total for 5 minutes, in steps of 0.2 mm, so one gauge often reads 0 while
// light rain is falling. This adds up the last half hour. If a reading is missing, it adds up only
// the ones since then, and minutes says how long that is.
const RAIN_STEP = 5;
const RAIN_MINUTES = 30;
// How hard it is raining now, which the rain map shows, is taken from the last 15 minutes
const RAIN_NOW = 15;

function parseRain(data) {
    const readings = data.readings.map(r => ({
        time: Date.parse(r.timestamp),
        values: new Map(r.data.map(d => [d.stationId, d.value]))
    }));
    const byTime = new Map(readings.map(r => [r.time, r.values]));
    const last = latest(data.readings, r => r.timestamp)?.timestamp;
    const totals = until => data.stations.map(s => {
        let value = 0;
        let minutes = 0;
        let recent = 0;
        while (minutes < RAIN_MINUTES) {
            const amount = byTime.get(until - minutes * MINUTE)?.get(s.id);
            if (!isNumber(amount)) break;
            value += amount;
            if (minutes < RAIN_NOW) recent += amount;
            minutes += RAIN_STEP;
        }
        return {
            id: s.id,
            name: s.name === s.id ? `Station ${s.id}` : s.name,
            lat: s.location.latitude,
            lon: s.location.longitude,
            value: Math.round(value * 10) / 10,
            minutes,
            recent: Math.round(recent * 10) / 10,
            until
        };
    }).filter(p => p.minutes > 0);
    const places = totals(Date.parse(last));
    const sent = new Set(places.map(p => p.id));
    // late: gauges whose latest reading isn't in yet, up to the one before. Only the rain map has them.
    const late = totals(Date.parse(last) - RAIN_STEP * MINUTE).filter(p => !sent.has(p.id));
    return { time: last, places, late };
}

// Asking for a day brings its latest two hours of readings in one reply. Just after midnight the
// day has too few, or none, so then it is only the latest reading.
const rainPath = () => (Time.day(Date.now() - 45 * MINUTE) === Time.day(Date.now())
    ? `rainfall?date=${new Date(Date.now() + 8 * HOUR).toISOString().slice(0, 10)}` : 'rainfall');

const regionName = name => `${name[0].toUpperCase()}${name.slice(1)}`;

// PSI and PM2.5
function parseRegions(data, reading) {
    const item = latest(data.items, i => i.timestamp);
    const values = item?.readings[reading] || {};
    return {
        time: item?.timestamp,
        places: data.regionMetadata.filter(r => isNumber(values[r.name])).map(r => ({
            name: regionName(r.name),
            lat: r.labelLocation.latitude,
            lon: r.labelLocation.longitude,
            value: values[r.name]
        }))
    };
}

function parseUv(data) {
    const hours = data.records.flatMap(r => r.index).filter(i => isNumber(i.value));
    if (hours.length === 0) return { time: null, value: null };
    const last = latest(hours, i => i.hour);
    return { time: last.hour, value: last.value };
}

// UV is measured at one place, Changi, from 7 am to 7 pm:
// https://www.weather.gov.sg/weather-uv
const isUvNight = () => Time.hour(Date.now()) < 7 || Time.hour(Date.now()) >= 19;

// ---- The feeds ----

// In order of importance, so what is at the top of the page loads first: with 6 requests every
// 10 seconds, the last ones on a first visit wait for their turn.
// keep:  how long to reuse a reply.
// every: for forecasts, how often data.gov.sg says the feed is updated. Once an update is due,
//        the page asks again every minute.
// wait:  how long to wait before asking again when NEA has no current forecast, instead of a minute.
// old:   for readings, the age at which one is marked as old. Rain and temperature normally
//        arrive 10 to 15 minutes late; PM2.5, PSI and UV are hourly and can be most of an hour late.
// near:  only needed once there is a place to show it for, or while the map of it is shown (measured.js).
const FEEDS = {
    twoHour: { label: '2-hour forecast', path: 'two-hr-forecast', parse: parseTwoHour, keep: 30 * MINUTE, wait: 10 * MINUTE },
    temperature: { label: 'temperature reading', path: 'air-temperature', parse: parseStations, keep: 2 * MINUTE, old: 30 * MINUTE, near: true },
    today: { label: '24-hour forecast', path: 'twenty-four-hr-forecast', parse: parseToday, keep: 15 * MINUTE, every: 6 * HOUR },
    rain: { label: 'rain reading', path: rainPath, parse: parseRain, keep: 2 * MINUTE, old: 30 * MINUTE, near: true },
    pm25: { label: 'PM2.5 reading', path: 'pm25', parse: data => parseRegions(data, 'pm25_one_hourly'), keep: 10 * MINUTE, old: 2 * HOUR, near: true },
    psi: { label: 'PSI reading', path: 'psi', parse: data => parseRegions(data, 'psi_twenty_four_hourly'), keep: 10 * MINUTE, old: 3 * HOUR, near: true },
    uv: { label: 'UV reading', path: 'uv', parse: parseUv, keep: 10 * MINUTE, old: 3 * HOUR, near: true, skip: isUvNight },
    fourDay: { label: '4-day outlook', path: 'four-day-outlook', parse: parseFourDay, keep: 15 * MINUTE, every: 12 * HOUR },
    windSpeed: { label: 'wind speed', path: 'wind-speed', parse: parseStations, keep: 5 * MINUTE, old: 30 * MINUTE, near: true, skip: () => !Measured.wants('windSpeed') },
    windDirection: { label: 'wind direction', path: 'wind-direction', parse: parseStations, keep: 5 * MINUTE, old: 30 * MINUTE, near: true, skip: () => !Measured.wants('windDirection') }
};

const dataGov = new DataGov();

const Feeds = {
    // Per feed: { data, fetchedAt, checkedAt, error, none, loading }. none: NEA has nothing for it.
    all: {},
    onChange: () => {},  // called with the name of a feed after it changes
    retried: false,      // one quick retry after a failure, then once a minute

    start() {
        for (const name of Object.keys(FEEDS)) {
            const saved = Store.read(`nea-weather-v2-${name}`);
            this.all[name] = { data: null, fetchedAt: 0, error: null, none: false, loading: false, ...saved };
            this.all[name].checkedAt = saved?.checkedAt ?? this.all[name].fetchedAt;
        }
    },

    // A saved reply stands in for a request only for a short time, never past the end of the
    // period it covers, and only for a minute at a time once the next update is due.
    isFresh(name) {
        const { data, fetchedAt, checkedAt, error, none } = this.all[name];
        const { keep, every, wait } = FEEDS[name];
        const age = Date.now() - fetchedAt;
        const ended = this.hasEnded(name);
        if (wait && !error && (none || ended)) {
            // Asks once when the period ends, and after that only now and then. The page looks once a
            // minute, so a little under the wait keeps it from being a minute longer.
            const sinceCheck = Date.now() - checkedAt;
            const askedSince = !ended || checkedAt >= new Date(data.end).getTime();
            return askedSince && sinceCheck >= 0 && sinceCheck < wait - (MINUTE - NEXT_MINUTE);
        }
        if (none) return Date.now() - checkedAt < NEXT_MINUTE;
        if (!data || error || !(age >= 0 && age < keep)) return false;
        return age < NEXT_MINUTE || !every || (!ended && Date.now() < Date.parse(data.updated) + every);
    },

    // For forecasts: the period it covers is over
    hasEnded(name) {
        const { data } = this.all[name];
        return Boolean(data) && Date.now() >= new Date(data.end).getTime();
    },

    // Asked for so recently that asking again would bring the same
    justAsked(name) {
        const { loading, error, checkedAt } = this.all[name];
        const sinceCheck = Date.now() - checkedAt;
        return loading || (!error && sinceCheck >= 0 && sinceCheck < CHECK_PAUSE);
    },

    // Asks for everything that is needed and due. With force, a saved reply doesn't count.
    async load({ hasPlace, force = false }) {
        const due = Object.keys(FEEDS).filter(name =>
            !this.all[name].loading && (hasPlace || !FEEDS[name].near || Measured.wants(name)) && !FEEDS[name].skip?.()
            && !(force ? this.justAsked(name) : this.isFresh(name)));
        const replies = await Promise.all(due.map(name => this.fetch(name)));
        if (due.length === 0) return;
        const failed = replies.includes(false);
        if (failed && !this.retried) setTimeout(() => refreshPage(), RATE_LIMIT_PAUSE + 500);
        this.retried = failed;
    },

    // Asks for one feed because the user wants to know now. Presses close together share one request.
    async check(name) {
        if (this.justAsked(name)) return;
        await this.fetch(name);
    },

    async fetch(name) {
        const feed = this.all[name];
        feed.loading = true;
        this.onChange(name);
        try {
            const { path } = FEEDS[name];
            const reply = await dataGov.get(API + (typeof path === 'function' ? path() : path), Object.keys(FEEDS).indexOf(name));
            try {
                if (reply.code) throw new Error(`code ${reply.code}: ${reply.errorMsg}`);
                feed.data = FEEDS[name].parse(reply.data);
            } catch (error) {
                console.error(`Unexpected ${name} reply:`, error);
                throw new ForecastError('data.gov.sg sent data that this page couldn’t read.');
            }
            feed.fetchedAt = Date.now();
            feed.checkedAt = feed.fetchedAt;
            feed.error = null;
            feed.none = false;
            Store.write(`nea-weather-v2-${name}`, { data: feed.data, fetchedAt: feed.fetchedAt });
        } catch (error) {
            feed.none = error instanceof NoDataError;
            feed.error = feed.none ? null : error.message;
            if (feed.none) {
                feed.checkedAt = Date.now();
                // Kept, so that reloading the page doesn't ask again before the wait is over
                if (FEEDS[name].wait) {
                    const { data, fetchedAt, checkedAt, none } = feed;
                    Store.write(`nea-weather-v2-${name}`, { data, fetchedAt, checkedAt, none });
                }
            }
        }
        feed.loading = false;
        this.onChange(name);
        return !feed.error;
    }
};
