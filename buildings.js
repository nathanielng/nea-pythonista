/*
The 3D map: OpenStreetMap's buildings drawn as tall as they are, with MapLibre and OpenFreeMap.
Both are only loaded when the user asks for this map, since together they are far larger than the page.
*/
const Buildings = (() => {
    const LIBRARY = 'https://unpkg.com/maplibre-gl@6.23.1/dist/maplibre-gl';
    const STYLE = { light: 'https://tiles.openfreemap.org/styles/liberty', dark: 'https://tiles.openfreemap.org/styles/dark' };
    const AROUND = [[103.5, 1.1], [104.2, 1.55]];
    const CITY = { lat: 1.2838, lon: 103.8512 };    // where to start without a place
    const PATIENCE = 20 * 1000;

    // The tiles give a building without a known height 5 m, so 5 m means "not known". Nothing in
    // Singapore is taller than 310 m, so anything above that is a mistake in the data.
    const HEIGHT = ['coalesce', ['get', 'render_height'], 5];
    const KNOWN = ['all', ['!=', HEIGHT, 5], ['<=', HEIGHT, 310], ['!=', ['get', 'hide_3d'], true]];

    let library = null;     // the promise of the library
    let gl = null;
    let map = null;
    let markers = [];
    let drawnFor = '';
    let theme = '';

    const themeNow = () => document.documentElement.dataset.theme || 'light';

    function load() {
        library ||= new Promise((resolve, reject) => {
            const styles = document.createElement('link');
            styles.rel = 'stylesheet';
            styles.href = `${LIBRARY}.css`;
            document.head.append(styles);
            import(`${LIBRARY}.mjs`).then(resolve, reject);
        }).catch(error => {
            library = null;
            throw error;
        });
        return library;
    }

    // The map's own building layers are replaced, so that an unknown height is never drawn as a known one
    function addBuildings() {
        if (map.getLayer('heights')) return;
        const dark = themeNow() === 'dark';
        const layers = map.getStyle().layers;
        const own = layers.filter(l => l['source-layer'] === 'building');
        const source = own[0]?.source || 'openmaptiles';
        own.forEach(l => map.removeLayer(l.id));
        const labels = map.getStyle().layers.find(l => l.type === 'symbol' && l.layout?.['text-field'])?.id;
        map.addLayer({
            id: 'outlines', type: 'fill', source, 'source-layer': 'building', minzoom: 13,
            paint: { 'fill-color': dark ? '#2b333b' : '#dedbd5', 'fill-outline-color': dark ? '#46515b' : '#bdb8ae' }
        }, labels);
        map.addLayer({
            id: 'heights', type: 'fill-extrusion', source, 'source-layer': 'building', minzoom: 13, filter: KNOWN,
            paint: {
                'fill-extrusion-color': dark
                    ? ['interpolate', ['linear'], HEIGHT, 0, '#3d5a75', 60, '#5a86ad', 200, '#8fbfe8']
                    : ['interpolate', ['linear'], HEIGHT, 0, '#c9dbec', 60, '#86aed2', 200, '#4a7fb0'],
                'fill-extrusion-height': HEIGHT,
                'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
                'fill-extrusion-opacity': 0.92
            }
        }, labels);
    }

    function tapped({ point, lngLat }) {
        const [tall] = map.queryRenderedFeatures(point, { layers: ['heights'] });
        const [flat] = map.queryRenderedFeatures(point, { layers: ['outlines'] });
        if (!tall && !flat) return;
        new gl.Popup({ closeButton: false }).setLngLat(lngLat).setDOMContent(make('div', '', tall
            ? [make('strong', '', `About ${tall.properties.render_height} m tall`), make('div', '', 'From OpenStreetMap, often worked out from its floors.')]
            : make('div', '', 'OpenStreetMap has no height for this building.'))).addTo(map);
    }

    // Resolves once the map can be seen, and rejects if it can't be
    async function open(place) {
        gl = await load();
        if (map) return;
        const start = place || CITY;
        theme = themeNow();
        // Throws where the browser can't draw in 3D
        map = new gl.Map({
            container: 'building-map', style: STYLE[theme], center: [start.lon, start.lat], zoom: 14.8, pitch: 55, bearing: -20,
            minZoom: 9.5, maxBounds: AROUND, attributionControl: { compact: true },
            // One finger or the wheel scrolls the page, as on the street map
            cooperativeGestures: true
        });
        map.addControl(new gl.NavigationControl({ visualizePitch: true }), 'top-left');
        map.on('style.load', addBuildings);
        map.on('click', tapped);
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('the 3D map took too long')), PATIENCE);
            map.once('idle', () => {
                clearTimeout(timer);
                if (map.getLayer('heights')) resolve();
                else reject(new Error('the 3D map has no style'));
            });
            // Before the style has come, an error means that there will be no map
            map.on('error', () => {
                if (map?.getLayer('heights')) return;
                clearTimeout(timer);
                reject(new Error('the 3D map did not load'));
            });
        });
    }

    function close() {
        markers = [];
        drawnFor = '';
        map?.remove();
        map = null;
    }

    function update(areas) {
        if (!map) return;
        if (theme !== themeNow()) {
            theme = themeNow();
            map.setStyle(STYLE[theme], { diff: false });
        }
        const place = NearMe.place();
        const state = JSON.stringify([areas, place, Icons.sets.detailed, Compass.on]);
        if (state === drawnFor) return;
        const moved = drawnFor && place && JSON.stringify(JSON.parse(drawnFor)[1]) !== JSON.stringify(place);
        drawnFor = state;
        markers.forEach(marker => marker.remove());
        const add = (node, at, words) => {
            markers.push(new gl.Marker({ element: node }).setLngLat([at.lon, at.lat])
                .setPopup(new gl.Popup({ closeButton: false, offset: 18 }).setDOMContent(words)).addTo(map));
        };
        markers = [];
        areas.forEach(area => {
            const mine = !place?.gps && area.name === place?.name;
            const node = make('div', `street-icon${mine ? ' mine' : ''}`, weatherIcon(area.text));
            const size = `${mapIconSize(area.text) + 12}px`;
            node.style.width = size;
            node.style.height = size;
            node.setAttribute('aria-label', area.name);
            add(node, area, make('div', '', [make('strong', '', area.name), make('div', '', sentence(area.text))]));
        });
        if (place && (place.gps || !areas.some(a => a.name === place.name))) {
            add(make('div', 'here'), place, make('div', '', place.gps ? 'You are here' : place.name));
        }
        // Lies on the ground, so that it stays right when the user turns or tips the map
        if (place && Compass.on) {
            markers.push(new gl.Marker({ element: Compass.fanMarker(), rotationAlignment: 'map', pitchAlignment: 'map' })
                .setLngLat([place.lon, place.lat]).addTo(map));
        }
        if (moved) map.jumpTo({ center: [place.lon, place.lat], zoom: Math.max(map.getZoom(), 14.8) });
    }

    function show({ lat, lon }) {
        map?.jumpTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 14.8) });
    }

    const supported = () => Boolean(document.createElement('canvas').getContext('webgl2'));

    return { supported, open, close, update, show };
})();
