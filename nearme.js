/*
The top of the page: the weather and live readings for the user's own place.
*/
const NearMe = (() => {
    const PSI_BANDS = [[50, 'Good'], [100, 'Moderate'], [200, 'Unhealthy'], [300, 'Very unhealthy'], [Infinity, 'Hazardous']];
    // 1-hour PM2.5 in µg/m³: https://www.moh.gov.sg/others/haze/
    const PM25_BANDS = [[55, 'Normal'], [150, 'Elevated'], [250, 'High'], [Infinity, 'Very high']];
    const UV_BANDS = [[2, 'Low'], [5, 'Moderate'], [7, 'High'], [10, 'Very high'], [Infinity, 'Extreme']];

    // Where data.gov.sg places the five regions of the 24-hour forecast, which doesn't say itself
    const REGIONS = [
        { name: 'north', lat: 1.41803, lon: 103.82 },
        { name: 'south', lat: 1.29587, lon: 103.82 },
        { name: 'east', lat: 1.35735, lon: 103.94 },
        { name: 'west', lat: 1.35735, lon: 103.7 },
        { name: 'central', lat: 1.35735, lon: 103.82 }
    ];

    // NEA's forecast areas, as the 2-hour forecast listed them on 26 Dec 2026. They fill the picker
    // until that forecast has loaded, and its own list then takes over.
    const AREAS = [
        ['Ang Mo Kio', 1.375, 103.839], ['Bedok', 1.321, 103.924], ['Bishan', 1.350772, 103.839],
        ['Boon Lay', 1.304, 103.701], ['Bukit Batok', 1.353, 103.754], ['Bukit Merah', 1.277, 103.819],
        ['Bukit Panjang', 1.362, 103.77195], ['Bukit Timah', 1.325, 103.791], ['Central Water Catchment', 1.38, 103.805],
        ['Changi', 1.357, 103.987], ['Choa Chu Kang', 1.377, 103.745], ['City', 1.292, 103.844],
        ['Clementi', 1.315, 103.76], ['Geylang', 1.318, 103.884], ['Hougang', 1.361218, 103.886],
        ['Jalan Bahar', 1.347, 103.67], ['Jurong East', 1.326, 103.737], ['Jurong Island', 1.266, 103.699],
        ['Jurong West', 1.34039, 103.705], ['Kallang', 1.312, 103.862], ['Lim Chu Kang', 1.423, 103.717332],
        ['Mandai', 1.419, 103.812], ['Marine Parade', 1.297, 103.891], ['Novena', 1.327, 103.826],
        ['Pasir Ris', 1.37, 103.948], ['Paya Lebar', 1.358, 103.914], ['Pioneer', 1.315, 103.675],
        ['Pulau Tekong', 1.403, 104.053], ['Pulau Ubin', 1.404, 103.96], ['Punggol', 1.401, 103.904],
        ['Queenstown', 1.291, 103.78576], ['Seletar', 1.404, 103.869], ['Sembawang', 1.445, 103.818495],
        ['Sengkang', 1.384, 103.891443], ['Sentosa', 1.243, 103.832], ['Serangoon', 1.357, 103.865],
        ['Southern Islands', 1.208, 103.842], ['Sungei Kadut', 1.413, 103.756], ['Tampines', 1.345, 103.944],
        ['Tanglin', 1.308, 103.813], ['Tengah', 1.374, 103.715], ['Toa Payoh', 1.334304, 103.856327],
        ['Tuas', 1.294947, 103.635], ['Western Islands', 1.205926, 103.746], ['Western Water Catchment', 1.405, 103.689],
        ['Woodlands', 1.432, 103.786528], ['Yishun', 1.418, 103.839]
    ].map(([name, lat, lon]) => ({ name, lat, lon }));

    // How far to look for rain when the nearest gauge has none. Almost every gauge has another within
    // 3 km, so 5 km takes in the few around the user, and a shower that far off can soon reach them.
    const RAIN_NEARBY_KM = 5;

    let areas = [];         // forecast areas, for the picker
    let place = null;       // { name, lat, lon, gps }
    let message = '';       // about the location, shown under the picker
    let helpOpen = false;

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

    // ---- Choosing the place ----

    function useAreas(list) {
        if (!list?.length) return;
        areas = list.map(({ name, lat, lon }) => ({ name, lat, lon }));
        const saved = Store.read('nearMe.place');
        const area = !place && saved?.area && areas.find(a => a.name === saved.area);
        if (area) place = { ...area, gps: false };
        // Looked up again, because the list can arrive after the location
        if (place?.gps) place.name = nearest(areas, place).name;
        const picker = $('now-area');
        const listed = [...picker.options].slice(1).map(option => option.value);
        if (listed.join() !== areas.map(a => a.name).join()) {
            picker.replaceChildren(new Option('Pick an area', ''), ...areas.map(a => new Option(a.name, a.name)));
        }
    }

    function setPlace(next) {
        place = next;
        // Only the choice is saved, never the user's coordinates.
        Store.write('nearMe.place', next.gps ? { gps: true } : { area: next.name });
        refreshPage();
    }

    function say(text) {
        message = text;
        render();
    }

    function locate() {
        if (!navigator.geolocation) {
            say('This browser can’t share your location. Pick your area instead.');
            return;
        }
        say('Finding you…');
        navigator.geolocation.getCurrentPosition(({ coords }) => {
            const here = { lat: coords.latitude, lon: coords.longitude };
            if (distanceKm(here, { lat: 1.3521, lon: 103.8198 }) > 40) {
                say('You seem to be outside Singapore. Pick an area instead.');
                return;
            }
            message = '';
            setPlace({ ...here, name: nearest(areas, here)?.name || '', gps: true });
        }, error => {
            say(error.code === 1
                ? 'Location is turned off for this page. Pick your area instead.'
                : 'Couldn’t find your location. Try again, or pick your area.');
        }, { timeout: 10 * 1000, maximumAge: 5 * MINUTE });
    }

    const region = () => place && nearest(REGIONS, place).name;

    // ---- Drawing ----

    // The reading of a feed nearest to the place, and whether it is too old to trust
    function readingOf(name) {
        const { data } = Feeds.all[name];
        const found = data && nearest(data.places, place);
        return found && { ...found, time: data.time, old: Date.now() - new Date(data.time) > FEEDS[name].old };
    }

    // A gauge without rain doesn't mean that it is dry all around
    function rainNearby() {
        const wet = Feeds.all.rain.data.places.filter(p => p.value > 0);
        const found = nearest(wet, place);
        return found && found.km <= RAIN_NEARBY_KM ? found : null;
    }

    // Why a reading can't be shown, or null if it can, isn't wanted now or is still loading
    function missing(name) {
        if (!place || (name === 'uv' && isUvNight())) return null;
        return Missing.reason(name, name === 'uv' ? isNumber(Feeds.all.uv.data?.value) : readingOf(name));
    }

    const inPlaceOf = name => (missing(name) ? Missing.link() : 'Loading…');

    // The 2-hour forecast for the area. When NEA hasn't sent a current one, the 24-hour forecast
    // for the region stands in for it.
    function outlook() {
        const now = Date.now();
        const area = Feeds.all.twoHour.data && nearest(Feeds.all.twoHour.data.areas, place);
        const periods = (Feeds.all.today.data?.periods || [])
            .filter(p => new Date(p.end) > now && p.regions[region()])
            .map(p => ({ ...p, text: p.regions[region()] }));
        const later = periods.find(p => new Date(p.start) > now);
        const next = text => later && later.text !== text &&
            `${sentence(later.text)} from ${Time.hourName(later.start)}${Time.day(later.start) === Time.day(now) ? '' : ' tomorrow'}`;

        if (area?.text && !Feeds.hasEnded('twoHour')) {
            return { text: area.text, until: `Until ${Time.clock(Feeds.all.twoHour.data.end)}`, next: next(area.text) };
        }
        const current = periods.find(p => new Date(p.start) <= now);
        if (current && (Feeds.all.twoHour.data || Feeds.all.twoHour.error || Feeds.all.twoHour.none)) {
            return {
                text: current.text,
                until: `Until ${Time.hourName(current.end)}, ${regionName(region())} region`,
                next: next(current.text),
                standIn: true
            };
        }
        return null;
    }

    function hero() {
        const temperature = readingOf('temperature');
        const weather = outlook();
        const waiting = Feeds.all.twoHour.loading || Feeds.all.today.loading;
        const noForecast = Missing.reason('twoHour') && Missing.reason('today');
        return make('div', 'hero', [
            weather ? weatherIcon(weather.text) : null,
            make('div', '', [
                make('div', `degrees${temperature && !temperature.old ? '' : ' faint'}`, temperature ? `${temperature.value.toFixed(1)}°` : '–'),
                make('div', 'sky', weather ? sentence(weather.text) : noForecast ? Missing.link() : waiting ? 'Loading…' : 'No current forecast'),
                weather && make('div', 'muted', [weather.until, weather.next].filter(Boolean).join('. ')),
                weather?.standIn && make('div', 'muted', 'From the 24-hour forecast, as there is no current 2-hour one.'),
                make('div', 'small', temperature
                    ? `${temperature.old ? 'Old reading. ' : ''}Measured ${temperature.km.toFixed(1)} km away, ${Time.clock(temperature.time)}`
                    : ['Temperature: ', inPlaceOf('temperature')])
            ])
        ]);
    }

    function reading(name, title, shown) {
        const { error } = Feeds.all[name];
        const node = make('div', `reading${!shown || shown.old ? ' faint' : ''}`, [
            make('dt', '', title),
            make('dd', 'value', shown ? shown.value : '–'),
            shown?.alert && make('dd', 'alert', shown.alert),
            shown?.note && make('dd', '', shown.note),
            !shown && make('dd', 'small', inPlaceOf(name)),
            shown?.old && make('dd', 'small', shown.timed ? 'Old reading' : `Old reading: ${Time.clock(shown.time)}`),
            shown && error && make('dd', 'small', 'Couldn’t update')
        ]);
        node.id = `now-${name}`;
        return node;
    }

    function readings() {
        const rain = readingOf('rain');
        const nearby = rain && rain.value === 0 && rainNearby();
        const pm25 = readingOf('pm25');
        const psi = readingOf('psi');
        const uv = Feeds.all.uv.data;
        const list = make('dl', 'readings', [
            reading('rain', 'Rain', rain && {
                value: `${rain.value} mm`,
                alert: nearby && `Rain ${nearby.km.toFixed(1)} km away`,
                note: `${rain.minutes || 5} min to ${Time.clock(rain.time)}`, timed: true, time: rain.time, old: rain.old
            }),
            reading('pm25', 'PM2.5 now', pm25 && {
                value: String(pm25.value), note: `${band(PM25_BANDS, pm25.value)}, µg/m³`,
                time: pm25.time, old: pm25.old
            }),
            reading('psi', 'PSI', psi && {
                value: String(psi.value), note: `${band(PSI_BANDS, psi.value)}, 24 hours`,
                time: psi.time, old: psi.old
            }),
            reading('uv', 'UV index', isUvNight()
                ? { value: 'Night', note: 'Measured from 7 am' }
                : uv && uv.value !== null && {
                    value: String(uv.value), note: band(UV_BANDS, uv.value),
                    time: uv.time, old: Date.now() - new Date(uv.time) > FEEDS.uv.old
                })
        ]);
        const station = (title, name) => {
            const found = readingOf(name);
            return found && make('li', '', `${title}: ${found.name}, ${found.km.toFixed(1)} km away, ${Time.clock(found.time)}`);
        };
        const region = (title, found) => found && make('li', '', `${title}: ${found.name} region, ${Time.clock(found.time)}`);
        const help = make('details', 'help', [
            make('summary', '', 'About these readings'),
            make('ul', '', [
                station('Temperature', 'temperature'), station('Rain', 'rain'), region('PM2.5', pm25), region('PSI', psi),
                make('li', '', `UV: Changi, for all Singapore, 7 am to 7 pm${uv?.time && !isUvNight() ? `, ${Time.clock(uv.time)}` : ''}`)
            ]),
            make('p', '', `Rain is what the nearest gauge collected in ${rain?.minutes || 30} minutes. Gauges count in steps of 0.2 mm, so 0 mm can still be a drizzle. If yours has none, the page looks for rain at gauges within ${RAIN_NEARBY_KM} km.`),
            make('p', '', 'PM2.5 is the haze in the last hour, so use it for going out now. PSI is an average over 24 hours, so it is slower to show a change.')
        ]);
        help.open = helpOpen;
        help.addEventListener('toggle', () => { helpOpen = help.open; });
        return [list, help];
    }

    function render() {
        $('now-message').textContent = message || (place ? ''
            : 'Use your location or pick an area to see the weather where you are.');
        const picker = $('now-area');
        // With a location, the first option says which area that is
        picker.options[0].textContent = place?.gps ? `Near ${place.name || 'you'}` : 'Pick an area';
        picker.value = place && !place.gps ? place.name : '';
        $('now-locate').classList.toggle('on', Boolean(place?.gps));
        put('now-hero', place ? [hero()] : []);
        put('now-readings', place ? readings() : []);
    }

    function start() {
        $('now-area').disabled = false;
        $('now-locate').append(Icons.draw('locate'));
        $('now-locate').addEventListener('click', locate);
        $('now-area').addEventListener('change', event => {
            const area = areas.find(a => a.name === event.target.value);
            message = '';
            if (area) setPlace({ ...area, gps: false });
        });
        useAreas(Feeds.all.twoHour.data?.areas || AREAS);
        // Ask for the location on opening only if they chose it last time.
        if (Store.read('nearMe.place')?.gps) locate();
    }

    return { start, render, useAreas, region, missing, areas: () => areas, place: () => place };
})();
