/*
"Right now, near me" view: the 2-hour forecast for the user's area, plus the
nearest rain, temperature, PSI and UV readings from data.gov.sg.

The view follows its own tab. The other tabs belong to script.js, which hides
this section and un-highlights this button when one of them is opened.
*/
const NearMe = (() => {
    const API = 'https://api-open.data.gov.sg/v2/real-time/api/';
    const MINUTE = 60 * 1000;
    const HOUR = 60 * MINUTE;

    // keep: how long to reuse a response. Without a key, data.gov.sg allows
    //       6 real-time calls every 10 seconds, and a full load here uses 5.
    // old:  age at which a reading is marked as old. Rain and temperature
    //       normally arrive 10 to 15 minutes late; PSI and UV are hourly and
    //       can arrive most of an hour late.
    const FEEDS = {
        forecast: { path: 'two-hr-forecast', parse: parseForecast, keep: 5 * MINUTE },
        rain: { path: 'rainfall', parse: parseStations, keep: 2 * MINUTE, old: 30 * MINUTE },
        temperature: { path: 'air-temperature', parse: parseStations, keep: 2 * MINUTE, old: 30 * MINUTE },
        psi: { path: 'psi', parse: parsePsi, keep: 10 * MINUTE, old: 3 * HOUR },
        uv: { path: 'uv', parse: parseUv, keep: 10 * MINUTE, old: 3 * HOUR }
    };
    const PSI_BANDS = [[50, 'Good'], [100, 'Moderate'], [200, 'Unhealthy'], [300, 'Very unhealthy'], [Infinity, 'Hazardous']];
    const UV_BANDS = [[2, 'Low'], [5, 'Moderate'], [7, 'High'], [10, 'Very high'], [Infinity, 'Extreme']];

    // ---- Reading the feeds: each parser throws if the response has another shape ----

    const isNumber = value => typeof value === 'number' && Number.isFinite(value);

    function latest(items, timeOf) {
        return items.reduce((a, b) => (!a || new Date(timeOf(b)) > new Date(timeOf(a)) ? b : a), null);
    }

    function parseForecast(data) {
        const item = latest(data.items, i => i.timestamp);
        const textByArea = new Map((item?.forecasts || []).map(f => [f.area, f.forecast]));
        return {
            end: item?.valid_period.end,
            period: item?.valid_period.text,
            areas: data.area_metadata.map(a => ({
                name: a.name,
                lat: a.label_location.latitude,
                lon: a.label_location.longitude,
                text: textByArea.get(a.name) || ''
            }))
        };
    }

    // Rainfall and air temperature. Stations without a value are left out, so
    // the nearest station that does have one is used instead.
    function parseStations(data) {
        const reading = latest(data.readings, r => r.timestamp);
        const values = new Map((reading?.data || []).map(d => [d.stationId, d.value]));
        return {
            time: reading?.timestamp,
            places: data.stations.filter(s => isNumber(values.get(s.id))).map(s => ({
                name: s.name === s.id ? `Station ${s.id}` : s.name,
                lat: s.location.latitude,
                lon: s.location.longitude,
                value: values.get(s.id)
            }))
        };
    }

    function parsePsi(data) {
        const item = latest(data.items, i => i.timestamp);
        const values = item?.readings.psi_twenty_four_hourly || {};
        return {
            time: item?.timestamp,
            places: data.regionMetadata.filter(r => isNumber(values[r.name])).map(r => ({
                name: `${r.name[0].toUpperCase()}${r.name.slice(1)} region`,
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

    // ---- Small helpers ----

    function distanceKm(a, b) {
        const rad = Math.PI / 180;
        const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
            Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
        return 12742 * Math.asin(Math.sqrt(h));
    }

    function nearest(places, here) {
        return places
            .map(p => ({ ...p, km: distanceKm(here, p) }))
            .reduce((a, b) => (!a || b.km < a.km ? b : a), null);
    }

    const band = (bands, value) => bands.find(([max]) => value <= max)[1];

    // Always Singapore time, whatever the device is set to.
    const inSingapore = (date, options) =>
        new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore', ...options }).format(date);

    function clock(time, now) {
        const date = new Date(time);
        const day = { day: 'numeric', month: 'short' };
        const text = inSingapore(date, { hour: 'numeric', minute: '2-digit' });
        return inSingapore(date, day) === inSingapore(now, day) ? text : `${inSingapore(date, day)}, ${text}`;
    }

    // UV is measured at one place, Changi, from 7 am to 7 pm:
    // https://www.weather.gov.sg/weather-uv
    function isUvNight(now) {
        const hour = Number(inSingapore(now, { hour: '2-digit', hourCycle: 'h23' }));
        return hour < 7 || hour >= 19;
    }

    const emoji = forecast => WeatherApp.prototype.getWeatherEmoji(forecast);

    // ---- Browser storage: a convenience only, so failures are ignored ----

    function read(storage, key) {
        try { return JSON.parse(window[storage].getItem(key)); } catch { return null; }
    }

    function write(storage, key, value) {
        try { window[storage].setItem(key, JSON.stringify(value)); } catch { /* private mode or full */ }
    }

    // ---- State ----

    const feeds = {};       // per feed: { data, fetchedAt, error }
    let areas = [];         // forecast areas, for the picker
    let place = null;       // { name, lat, lon, gps }
    let message = '';       // about the location, shown under the picker
    let loading = null;     // the load in progress
    let retried = false;    // one quick retry after a failure, then once a minute

    const $ = id => document.getElementById(id);
    const isOpen = () => !$('forecast-now').classList.contains('hidden');

    // ---- Loading ----

    async function fetchFeed(name) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10 * 1000);
        const feed = feeds[name];
        try {
            const response = await fetch(API + FEEDS[name].path, { signal: controller.signal });
            if (response.status === 429) throw new Error('data.gov.sg is busy');
            if (!response.ok) throw new Error(`Could not load (${response.status})`);
            const body = await response.json();
            if (body.code !== 0) throw new Error('Could not load');
            feed.data = FEEDS[name].parse(body.data);
            feed.fetchedAt = Date.now();
            feed.error = null;
            if (name === 'forecast') weatherApp?.accept2HourReply(body);
            write('sessionStorage', `nearMe.${name}`, { data: feed.data, fetchedAt: feed.fetchedAt });
        } catch (error) {
            console.error(`Near me: ${name} feed failed:`, error);
            feed.error = /^(data\.gov\.sg|Could not)/.test(error.message) ? error.message : 'Could not load';
        } finally {
            clearTimeout(timer);
        }
        if (name === 'forecast' && feed.data) useAreas(feed.data.areas);
        render();
    }

    // Fetches only what is needed and due. The forecast comes first because it
    // carries the list of areas; readings wait until there is a place to show.
    function load() {
        if (loading) return loading;
        const due = Object.keys(FEEDS).filter(name =>
            (name === 'forecast' || place) &&
            (feeds[name].error || !feeds[name].data || Date.now() - feeds[name].fetchedAt >= FEEDS[name].keep));
        loading = Promise.all(due.map(fetchFeed)).then(() => {
            loading = null;
            render();
            if (due.some(name => feeds[name].error)) {
                if (!retried) setTimeout(() => isOpen() && load(), 11 * 1000);
                retried = true;
            } else {
                retried = false;
            }
        });
        render();
        return loading;
    }

    // Loads again if the place was set while an earlier load was running.
    async function loadForPlace() {
        if (loading) await loading;
        return load();
    }

    // ---- Choosing the place ----

    function useAreas(list) {
        if (list.length === 0) return;
        areas = list.map(({ name, lat, lon }) => ({ name, lat, lon }));
        write('localStorage', 'nearMe.areas', areas);
        restoreArea();
        const picker = $('now-area');
        if (picker.options.length !== areas.length + 1) {
            picker.replaceChildren(new Option('Pick an area', ''), ...areas.map(a => new Option(a.name, a.name)));
        }
    }

    function restoreArea() {
        const saved = read('localStorage', 'nearMe.place');
        const area = !place && saved?.area && areas.find(a => a.name === saved.area);
        if (area) setPlace({ ...area, gps: false });
    }

    function setPlace(next) {
        place = next;
        // Only the choice is saved, never the user's coordinates.
        write('localStorage', 'nearMe.place', next.gps ? { gps: true } : { area: next.name });
        render();
        loadForPlace();
    }

    function locate() {
        if (!navigator.geolocation) {
            message = 'This browser can’t share your location. Pick your area instead.';
            render();
            return;
        }
        message = 'Finding you…';
        render();
        navigator.geolocation.getCurrentPosition(({ coords }) => {
            const here = { lat: coords.latitude, lon: coords.longitude };
            const area = nearest(areas, here);
            if (distanceKm(here, { lat: 1.3521, lon: 103.8198 }) > 40) {
                message = 'You seem to be outside Singapore. Pick an area instead.';
                render();
                return;
            }
            message = '';
            setPlace({ ...here, name: area ? area.name : '', gps: true });
        }, error => {
            message = error.code === 1
                ? 'Location is turned off for this page. Pick your area instead.'
                : 'Couldn’t find your location. Try again, or pick your area.';
            render();
        }, { timeout: 10 * 1000, maximumAge: 5 * MINUTE });
    }

    // ---- Drawing ----

    function element(className, text) {
        const node = document.createElement('div');
        node.className = className;
        node.textContent = text;
        return node;
    }

    function tile(name, title, describe, now) {
        const feed = feeds[name];
        const node = element('now-tile', '');
        node.id = `now-${name}`;
        node.append(element('now-tile-title', title));

        const shown = feed.data && describe(feed.data);
        if (!shown) {
            const waiting = !feed.data && !feed.error;
            node.classList.add('now-tile-empty');
            node.append(element('now-tile-value', '–'));
            node.append(element('now-tile-note', waiting ? 'Loading…' : feed.error || 'No reading right now'));
            return node;
        }
        node.append(element('now-tile-value', shown.value));
        if (shown.note) node.append(element('now-tile-note', shown.note));
        node.append(element('now-tile-where', shown.where));
        if (shown.time) {
            const old = !shown.expected && now - new Date(shown.time) > FEEDS[name].old;
            if (old) node.classList.add('now-tile-old');
            node.append(element('now-tile-time', `${old ? '⚠️ Old reading: ' : ''}${clock(shown.time, now)}`));
        }
        if (feed.error) node.append(element('now-tile-time', 'Couldn’t update'));
        return node;
    }

    function atStation(describeValue) {
        return data => {
            const station = nearest(data.places, place);
            return station && {
                ...describeValue(station.value),
                where: `${station.name}, ${station.km.toFixed(1)} km away`,
                time: data.time
            };
        };
    }

    function describePsi(data) {
        const region = nearest(data.places, place);
        return region && {
            value: String(region.value),
            note: band(PSI_BANDS, region.value),
            where: `${region.name}, 24-hour PSI`,
            time: data.time
        };
    }

    function describeUv(now) {
        return data => {
            if (isUvNight(now)) {
                return { value: 'Night', note: 'Measured 7 am to 7 pm', where: 'Changi station, for all Singapore', expected: true };
            }
            return data.value !== null && {
                value: String(data.value),
                note: band(UV_BANDS, data.value),
                where: 'Changi station, for all Singapore',
                time: data.time
            };
        };
    }

    function forecastCard(now) {
        const { data, error } = feeds.forecast;
        const card = element('now-forecast', '');
        // Looked up by position each time, because the area list can arrive after the location.
        const area = data && nearest(data.areas, place);
        const name = area ? area.name : place.name;
        card.append(element('now-forecast-area', place.gps ? `Near ${name || 'you'}` : name));
        if (!area || !area.text) {
            card.append(element('now-forecast-text', '–'));
            card.append(element('now-forecast-time', !data && !error ? 'Loading…' : error || 'No forecast right now'));
            return card;
        }
        card.append(element('now-forecast-text', `${emoji(area.text)} ${area.text}`));
        const over = now > new Date(data.end);
        if (over) card.classList.add('now-tile-old');
        card.append(element('now-forecast-time', over ? `⚠️ Old forecast: ended ${clock(data.end, now)}` : `Forecast for ${data.period}`));
        if (error) card.append(element('now-forecast-time', 'Couldn’t update'));
        return card;
    }

    function render() {
        const now = new Date();
        const listFailed = areas.length === 0 && feeds.forecast.error;
        $('now-message').textContent = message || (listFailed ? 'The list of areas didn’t load. Your location still works.' : '');
        $('now-area').disabled = areas.length === 0;
        $('now-area').value = place && !place.gps ? place.name : '';
        $('now-refresh').disabled = Boolean(loading);
        $('now-refresh').classList.toggle('hidden', !place && !listFailed);
        $('now-intro').classList.toggle('hidden', Boolean(place));
        $('now-readings').replaceChildren(...(place ? [
            forecastCard(now),
            tile('rain', '🌧️ Rain', atStation(mm => (mm > 0
                ? { value: `${mm} mm`, note: 'In 5 minutes' }
                : { value: 'None', note: 'In the last 5-minute reading' })), now),
            tile('temperature', '🌡️ Temperature', atStation(c => ({ value: `${c.toFixed(1)}°C` })), now),
            tile('psi', '😷 PSI', describePsi, now),
            tile('uv', '🧴 UV index', describeUv(now), now)
        ] : []));
    }

    // ---- Start ----

    function open() {
        document.querySelectorAll('.forecast-btn').forEach(button => button.classList.remove('active'));
        document.querySelectorAll('.forecast-section').forEach(section => section.classList.add('hidden'));
        $('btn-now').classList.add('active');
        $('forecast-now').classList.remove('hidden');
        $('error').classList.add('hidden');
        $('loading').classList.add('hidden');
        load();
    }

    function start() {
        Object.keys(FEEDS).forEach(name => {
            feeds[name] = { data: null, fetchedAt: 0, error: null, ...read('sessionStorage', `nearMe.${name}`) };
        });
        $('btn-now').addEventListener('click', open);
        $('now-locate').addEventListener('click', locate);
        $('now-refresh').addEventListener('click', load);
        $('now-area').addEventListener('change', event => {
            const area = areas.find(a => a.name === event.target.value);
            message = '';
            if (area) setPlace({ ...area, gps: false });
        });

        useAreas(feeds.forecast.data?.areas || read('localStorage', 'nearMe.areas') || []);
        load();
        // Ask for the location on opening only if they chose it last time.
        if (read('localStorage', 'nearMe.place')?.gps) locate();

        const refresh = () => {
            if (!document.hidden && isOpen()) load();
        };
        setInterval(refresh, MINUTE);
        document.addEventListener('visibilitychange', refresh);
    }

    return { start };
})();

document.addEventListener('DOMContentLoaded', NearMe.start);
