const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

// reuseFor: how long a forecast is shown again without asking data.gov.sg for a new one.
// updateEvery: how often data.gov.sg says each feed is updated.
const FORECASTS = {
    '2hr': {
        label: '2-hour forecast',
        url: 'https://api-open.data.gov.sg/v2/real-time/api/two-hr-forecast',
        reuseFor: 5 * MINUTE,
        updateEvery: 30 * MINUTE
    },
    '24hr': {
        label: '24-hour forecast',
        url: 'https://api-open.data.gov.sg/v2/real-time/api/twenty-four-hr-forecast',
        reuseFor: 15 * MINUTE,
        updateEvery: 6 * HOUR
    },
    '4day': {
        label: '4-day outlook',
        url: 'https://api-open.data.gov.sg/v2/real-time/api/four-day-outlook',
        reuseFor: 15 * MINUTE,
        updateEvery: 12 * HOUR
    }
};

const REQUEST_TIMEOUT = 15 * 1000;
// Without a key, data.gov.sg allows 6 requests every 10 seconds. The extra half second allows
// for requests that take longer than others to arrive.
const RATE_LIMIT = 6;
const RATE_LIMIT_PAUSE = 10.5 * 1000;
// NEA's times are always shown in Singapore time, whatever the device is set to
const SINGAPORE = 'Asia/Singapore';
const CLOCK = { hour: '2-digit', minute: '2-digit', timeZone: SINGAPORE };
const SAVED_KEY_PREFIX = 'nea-weather-saved-v1-';

// An error whose message can be shown on the page as it is
class ForecastError extends Error {}

// Every request to data.gov.sg goes through here, so that the page as a whole stays within the
// rate limit. A request over the limit waits for its turn instead of being refused.
class DataGov {
    constructor() {
        this.queue = [];
        this.pending = {};
        this.pausedUntil = 0;
        this.started = [];
        this.timer = null;
    }

    // Returns the reply as it was sent. Callers that want the same address at the same time share
    // one request. urgent: the user is waiting for this one, so it goes ahead of the others.
    get(url, { urgent = false } = {}) {
        const waiting = this.queue.find(request => request.url === url);
        if (waiting && urgent) waiting.urgent = true;
        if (!this.pending[url]) {
            this.pending[url] = new Promise((resolve, reject) => {
                this.queue.push({ url, urgent, resolve, reject });
            }).finally(() => delete this.pending[url]);
            this.run();
        }
        return this.pending[url];
    }

    // The start times are kept in the browser, so that reloading the page doesn't forget them
    recentStarts() {
        const now = Date.now();
        try {
            this.started = JSON.parse(localStorage.getItem('nea-weather-requests')) || this.started;
        } catch { /* private mode: use the times this page knows */ }
        this.started = this.started.filter(time => time <= now && now - time < RATE_LIMIT_PAUSE);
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
            const next = Math.max(0, this.queue.findIndex(request => request.urgent));
            const { url, resolve, reject } = this.queue.splice(next, 1)[0];
            if (navigator.onLine !== false) this.started.push(Date.now());
            try {
                localStorage.setItem('nea-weather-requests', JSON.stringify(this.started));
            } catch { /* private mode or full */ }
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
            if (!response.ok) {
                throw new ForecastError(`data.gov.sg returned an error (${response.status}).`);
            }
            return await response.json();
        } catch (error) {
            if (error instanceof ForecastError) throw error;
            console.error('Request failed:', error);
            if (error instanceof SyntaxError) {
                throw new ForecastError("data.gov.sg sent a reply that this page couldn't read.");
            }
            throw new ForecastError(navigator.onLine === false
                ? 'You appear to be offline.'
                : "Couldn't reach data.gov.sg.");
        } finally {
            clearTimeout(timer);
        }
    }
}

const dataGov = new DataGov();

class WeatherApp {
    constructor() {
        this.currentForecast = '2hr';
        this.compactView = true;
        this.mapVisible = false;
        this.map = null;
        this.userMarker = null;
        this.darkMode = false;
        this.saved = {};
        this.shown = {};
        this.pending = {};
        this.retried = false; // one quick retry after a failure, then once a minute
        this.init();
    }

    init() {
        this.setupEventListeners();
        this.loadThemePreference();
        // Set initial compact view
        document.getElementById('areas-grid').classList.add('compact');
        // Only if it is the tab showing: the near-me view opens first where it is on the page
        if (document.getElementById('btn-2hr').classList.contains('active')) this.loadForecast('2hr');

        // Keep an open tab up to date, and check at once when the user comes back to the page
        setInterval(() => this.refresh(), MINUTE);
        document.addEventListener('visibilitychange', () => this.refresh());
    }

    setupEventListeners() {
        document.getElementById('btn-2hr').addEventListener('click', () => this.switchForecast('2hr'));
        document.getElementById('btn-24hr').addEventListener('click', () => this.switchForecast('24hr'));
        document.getElementById('btn-4day').addEventListener('click', () => this.switchForecast('4day'));
        document.getElementById('toggle-layout').addEventListener('click', () => this.toggleLayout());
        document.getElementById('toggle-map').addEventListener('click', () => this.toggleMap());
        document.getElementById('locate-user').addEventListener('click', () => this.locateUser());
        document.getElementById('theme-toggle').addEventListener('click', () => this.toggleTheme());
    }

    switchForecast(type) {
        // Update active button
        document.querySelectorAll('.forecast-btn').forEach(btn => btn.classList.remove('active'));
        document.getElementById(`btn-${type}`).classList.add('active');

        // Hide all sections
        document.querySelectorAll('.forecast-section').forEach(section => section.classList.add('hidden'));
        
        // Show selected section
        document.getElementById(`forecast-${type}`).classList.remove('hidden');
        
        this.currentForecast = type;
        this.loadForecast(type);
    }

    // The near-me view has its own tab, so currentForecast alone doesn't say what is on the page
    isShowing(type) {
        return !document.getElementById(`forecast-${type}`).classList.contains('hidden');
    }

    // Asks for a new forecast if the one on the page is due for it
    refresh() {
        const type = this.currentForecast;
        if (document.hidden || !this.isShowing(type) || this.pending[type]) return;
        const saved = this.getSaved(type);
        if (saved && this.canReuse(type, saved) && this.shown[type] === saved.data) return;

        const shown = this.shown[type];
        const section = document.getElementById(`forecast-${type}`);
        const justExpired = shown && this.hasExpired(type, shown) && !section.classList.contains('expired');
        if (justExpired) this.markExpired(type, shown);
        this.loadForecast(type, { quiet: Boolean(shown) && !justExpired });
    }

    // quiet: a forecast is on the page already, so keep it as it is until there is something new to say
    async loadForecast(type, { quiet = false } = {}) {
        if (!quiet) this.hideError();

        const saved = this.getSaved(type);
        if (saved && this.canReuse(type, saved)) {
            try {
                this.renderForecast(type, saved.data);
                this.hideLoading();
                return;
            } catch (error) {
                console.error('Could not show the saved forecast:', error);
            }
        }

        // A saved forecast that is still valid can be read while the new one is on its way
        if (!quiet && saved && !this.hasExpired(type, saved.data)) {
            try {
                this.renderForecast(type, saved.data);
                quiet = true;
                this.hideLoading();
            } catch (error) {
                console.error('Could not show the saved forecast:', error);
            }
        }

        if (!quiet) {
            this.showLoading(dataGov.delay() > 1000
                ? 'data.gov.sg allows only a few requests at a time. This will load in a few seconds...'
                : 'Loading weather data...');
        }
        let notice = '';
        try {
            const data = await this.requestForecast(type);
            // Drawing the same forecast again would close a popup that is open on the map
            const unchanged = quiet && JSON.stringify(data) === JSON.stringify(this.shown[type]);
            if (!unchanged) this.renderForecast(type, data);
            this.shown[type] = data;
            this.save(type, data);
            this.retried = false;
            if (this.hasExpired(type, data)) {
                notice = this.describeSaved(type, data);
            }
        } catch (error) {
            console.error('Error loading forecast:', error);
            const reason = error instanceof ForecastError ? error.message : 'Failed to load weather data.';
            notice = `${reason} ${this.showSaved(type)}`;
            this.retrySoon();
        }

        // The user may have moved to another forecast while this one was loading
        if (this.isShowing(type)) {
            this.hideLoading();
            if (notice) this.showError(notice);
            else this.hideError();
        }
    }

    retrySoon() {
        if (!this.retried) setTimeout(() => this.refresh(), RATE_LIMIT_PAUSE + 500);
        this.retried = true;
    }

    // The near-me view uses some of the same forecasts, so its replies are saved for the other tabs
    acceptReply(type, json) {
        try {
            this.save(type, this.readForecast(type, json));
        } catch (error) {
            console.error('Could not keep the reply for the other tabs:', error);
        }
    }

    renderForecast(type, data) {
        switch(type) {
            case '2hr':
                this.render2HourForecast(data);
                break;
            case '24hr':
                this.render24HourForecast(data);
                break;
            case '4day':
                this.render4DayOutlook(data);
                break;
        }
        this.shown[type] = data;
        this.markExpired(type, data);
    }

    // Fades a forecast whose period is over, so it doesn't look like a current one
    markExpired(type, data) {
        document.getElementById(`forecast-${type}`).classList.toggle('expired', this.hasExpired(type, data));
    }

    // Shows the last saved forecast and returns the words that say how old it is
    showSaved(type) {
        const saved = this.getSaved(type);
        if (saved) {
            try {
                this.renderForecast(type, saved.data);
                return this.describeSaved(type, saved.data);
            } catch (error) {
                console.error('Could not show the saved forecast:', error);
            }
        }
        return 'There is no saved forecast to show. Please try again shortly.';
    }

    describeSaved(type, data) {
        const { updated, start, end } = this.getForecastTimes(type, data);
        const label = FORECASTS[type].label;
        const issued = updated ? ` issued ${this.formatDateTime(updated)}` : '';
        if (!end) return `Showing the last ${label}${issued}. It may be out of date.`;
        if (this.hasExpired(type, data)) {
            const from = start ? `from ${this.formatDateTime(start)} ` : '';
            return `This ${label} has expired. It covered ${from}to ${this.formatDateTime(end)}.`;
        }
        return `Showing the last saved ${label}${issued}. It covers up to ${this.formatDateTime(end)}.`;
    }

    formatDateTime(time) {
        return new Date(time).toLocaleString('en-SG', {
            weekday: 'short', day: 'numeric', month: 'short', ...CLOCK
        });
    }

    // When a forecast was issued and the period it covers, in milliseconds (NaN where not given)
    getForecastTimes(type, data) {
        if (type === '2hr') {
            const { update_timestamp, start_time, end_time } = data[0] || {};
            return { updated: Date.parse(update_timestamp), start: Date.parse(start_time), end: Date.parse(end_time) };
        }
        if (type === '24hr') {
            const issued = Date.parse(data.timestamp);
            const period = data.general?.validPeriod;
            return {
                updated: Date.parse(data.updatedTimestamp),
                start: Date.parse(period?.start) || issued,
                end: Date.parse(period?.end) || issued + 24 * HOUR
            };
        }
        // The outlook has no period of its own. data.gov.sg says that it is valid for four days.
        const record = data.data?.records?.[0];
        const issued = Date.parse(record?.timestamp);
        return { updated: Date.parse(record?.updatedTimestamp), start: issued, end: issued + 4 * 24 * HOUR };
    }

    hasExpired(type, data) {
        return Date.now() >= this.getForecastTimes(type, data).end;
    }

    // A saved forecast stands in for a request only for a short time, never past the end of
    // the period it covers, and only for a minute at a time once the next update is due.
    canReuse(type, saved) {
        const now = Date.now();
        const age = now - saved.fetchedAt;
        const { updated, end } = this.getForecastTimes(type, saved.data);
        if (!(age >= 0 && age < FORECASTS[type].reuseFor && now < end)) return false;
        return now < updated + FORECASTS[type].updateEvery || age < MINUTE;
    }

    save(type, data) {
        this.saved[type] = { fetchedAt: Date.now(), data };
        try {
            localStorage.setItem(SAVED_KEY_PREFIX + type, JSON.stringify(this.saved[type]));
        } catch (error) {
            console.warn('Could not save the forecast in this browser:', error);
        }
    }

    getSaved(type) {
        if (!this.saved[type]) {
            try {
                const saved = JSON.parse(localStorage.getItem(SAVED_KEY_PREFIX + type));
                if (saved?.data) this.saved[type] = saved;
            } catch (error) {
                console.warn('Could not read the saved forecast:', error);
            }
        }
        return this.saved[type];
    }

    // Shares one request between callers that want the same forecast at the same time
    requestForecast(type) {
        if (!this.pending[type]) {
            this.pending[type] = this.fetchForecast(type).finally(() => delete this.pending[type]);
        }
        return this.pending[type];
    }

    async fetchForecast(type) {
        return this.readForecast(type, await dataGov.get(FORECASTS[type].url, { urgent: true }));
    }

    readForecast(type, json) {
        try {
            if (json.code) throw new Error(`code ${json.code}: ${json.errorMsg}`);
            switch(type) {
                case '2hr': {
                    const areas = this.convert2HourData(json);
                    if (areas.length === 0) throw new Error('no areas');
                    return areas;
                }
                case '24hr': {
                    const forecast = this.organize24HourData(json);
                    if (!forecast) throw new Error('no records');
                    return forecast;
                }
                case '4day':
                    if (!json.data.records[0].forecasts.length) throw new Error('no forecasts');
                    return json;
            }
        } catch (error) {
            console.error('Unexpected forecast data:', error);
            throw new ForecastError("data.gov.sg sent a forecast that this page couldn't read.");
        }
    }

    convert2HourData(data) {
        const areaCoords = {};
        data.data.area_metadata.forEach(area => {
            areaCoords[area.name] = {
                latitude: area.label_location.latitude,
                longitude: area.label_location.longitude
            };
        });

        const forecasts = data.data.items[0].forecasts;
        const validPeriod = data.data.items[0].valid_period;
        const updateTimestamp = data.data.items[0].update_timestamp;

        return forecasts.map(forecast => ({
            location_name: forecast.area,
            latitude: areaCoords[forecast.area]?.latitude,
            longitude: areaCoords[forecast.area]?.longitude,
            forecast: forecast.forecast,
            start_time: validPeriod.start,
            end_time: validPeriod.end,
            update_timestamp: updateTimestamp
        })).filter(item => item.latitude && item.longitude && item.forecast);
    }

    organize24HourData(data) {
        if (!data?.data?.records?.[0]) return null;

        const record = data.data.records[0];
        const result = {
            timestamp: record.timestamp,
            updatedTimestamp: record.updatedTimestamp,
            date: record.date,
            general: record.general,
            regions: {
                west: { forecasts: [] },
                east: { forecasts: [] },
                central: { forecasts: [] },
                south: { forecasts: [] },
                north: { forecasts: [] }
            }
        };

        record.periods?.forEach(period => {
            ['west', 'east', 'central', 'south', 'north'].forEach(region => {
                if (period.regions?.[region]) {
                    result.regions[region].forecasts.push({
                        timePeriod: period.timePeriod,
                        forecast: period.regions[region]
                    });
                }
            });
        });

        return result;
    }

    toggleMap() {
        this.mapVisible = !this.mapVisible;
        const mapDiv = document.getElementById('weather-map');
        const toggleBtn = document.getElementById('toggle-map');
        
        if (this.mapVisible) {
            mapDiv.classList.remove('hidden');
            document.getElementById('areas-grid').classList.add('map-open');
            toggleBtn.textContent = 'Hide Map';
            this.initMap();
            // Re-render current data on map
            if (this.currentForecast === '2hr') {
                this.loadForecast('2hr');
            }
        } else {
            mapDiv.classList.add('hidden');
            document.getElementById('areas-grid').classList.remove('map-open');
            toggleBtn.textContent = 'Show Map';
        }
    }

    initMap() {
        if (typeof L === 'undefined') {
            console.error('The map library did not load');
            return;
        }
        if (!this.map) {
            this.map = L.map('weather-map').setView([1.3521, 103.8198], 11);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                attribution: '© OpenStreetMap contributors'
            }).addTo(this.map);
            console.log('Map initialized'); // Debug log
        }
        setTimeout(() => {
            this.map.invalidateSize();
            console.log('Map size invalidated'); // Debug log
        }, 200);
    }

    // The most important weather in a forecast comes first: "Fair, with afternoon showers" is rain
    getWeatherKind(forecast) {
        const text = String(forecast || '').toLowerCase();
        const night = text.includes('night');
        if (text.includes('thunder')) return { icon: '⛈️', color: '#4B0082' }; // Indigo
        if (/shower|rain|drizzle/.test(text)) return { icon: '🌧️', color: '#4169E1' }; // Royal blue
        if (/haz[ey]|mist|fog/.test(text)) return { icon: '🌫️', color: '#D3D3D3' }; // Light gray
        if (text.includes('partly cloud')) return { icon: night ? '☁️' : '⛅', color: '#87CEEB' }; // Sky blue
        if (/cloudy|overcast/.test(text)) return { icon: '☁️', color: '#708090' }; // Slate gray
        if (/sunny|fair/.test(text)) return { icon: night ? '🌙' : '☀️', color: '#FFD700' }; // Gold
        if (text.includes('wind')) return { icon: '💨', color: '#00CED1' }; // Dark turquoise
        return { icon: '🌤️', color: '#32CD32' }; // Lime green (default)
    }

    getWeatherColor(forecast) {
        return this.getWeatherKind(forecast).color;
    }

    updateMapMarkers(data) {
        if (!this.map) return;
        
        console.log('Updating map with data:', data); // Debug log
        
        // Clear existing weather markers (but keep user marker)
        this.map.eachLayer(layer => {
            if ((layer instanceof L.Marker || layer instanceof L.CircleMarker) && layer !== this.userMarker) {
                this.map.removeLayer(layer);
            }
        });
        
        // Add markers for each location
        data.forEach(area => {
            console.log(`Area: ${area.location_name}, Lat: ${area.latitude}, Lng: ${area.longitude}`); // Debug log
            if (area.latitude && area.longitude) {
                const emoji = this.getWeatherEmoji(area.forecast);
                const color = this.getWeatherColor(area.forecast);
                
                // Create custom colored circle marker
                const marker = L.circleMarker([area.latitude, area.longitude], {
                    className: 'forecast-marker',
                    color: '#ffffff',
                    fillColor: color,
                    fillOpacity: 0.8,
                    radius: 10,
                    weight: 2
                }).addTo(this.map);
                
                marker.bindPopup(`
                    <strong>${area.location_name}</strong><br>
                    ${emoji} ${area.forecast}
                `);
                console.log(`Added marker for ${area.location_name}`); // Debug log
            } else {
                console.log(`No coordinates for ${area.location_name}`); // Debug log
            }
        });
    }

    toggleTheme() {
        this.darkMode = !this.darkMode;
        const body = document.body;
        const themeBtn = document.getElementById('theme-toggle');
        
        if (this.darkMode) {
            body.classList.add('dark-mode');
            themeBtn.textContent = '☀️';
        } else {
            body.classList.remove('dark-mode');
            themeBtn.textContent = '🌙';
        }
        
        // Save preference
        localStorage.setItem('darkMode', this.darkMode);
    }

    loadThemePreference() {
        const savedTheme = localStorage.getItem('darkMode');
        if (savedTheme === 'true') {
            this.darkMode = true;
            document.body.classList.add('dark-mode');
            document.getElementById('theme-toggle').textContent = '☀️';
        }
    }

    locateUser() {
        // The location is marked on the map, so show the map first
        if (!this.mapVisible) {
            this.toggleMap();
        }
        if (!this.map) {
            alert('The map could not load, so your location cannot be shown. Please check your connection and reload the page.');
            return;
        }

        const locateBtn = document.getElementById('locate-user');
        locateBtn.textContent = '📍 Locating...';
        locateBtn.disabled = true;

        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    const lat = position.coords.latitude;
                    const lng = position.coords.longitude;
                    
                    // Remove existing user marker
                    if (this.userMarker) {
                        this.map.removeLayer(this.userMarker);
                    }
                    
                    // Create custom red circle marker for user location
                    this.userMarker = L.circleMarker([lat, lng], {
                        color: '#ff0000',
                        fillColor: '#ff0000',
                        fillOpacity: 0.8,
                        radius: 8,
                        weight: 3
                    }).addTo(this.map);
                    
                    this.userMarker.bindPopup('📍 Your Location');
                    
                    // Center map on user location
                    this.map.setView([lat, lng], 13);
                    
                    locateBtn.textContent = '📍 My Location';
                    locateBtn.disabled = false;
                },
                (error) => {
                    console.error('Geolocation error:', error);
                    alert('Unable to get your location. Please check your browser permissions.');
                    locateBtn.textContent = '📍 My Location';
                    locateBtn.disabled = false;
                },
                {
                    enableHighAccuracy: true,
                    timeout: 10000,
                    maximumAge: 300000
                }
            );
        } else {
            alert('Geolocation is not supported by this browser.');
            locateBtn.textContent = '📍 My Location';
            locateBtn.disabled = false;
        }
    }

    toggleLayout() {
        this.compactView = !this.compactView;
        const grid = document.getElementById('areas-grid');
        const toggleBtn = document.getElementById('toggle-layout');
        
        if (this.compactView) {
            grid.classList.add('compact');
            toggleBtn.textContent = 'Standard View';
        } else {
            grid.classList.remove('compact');
            toggleBtn.textContent = 'Compact View';
        }
    }

    getWeatherEmoji(forecast) {
        return this.getWeatherKind(forecast).icon;
    }

    render2HourForecast(data) {
        const grid = document.getElementById('areas-grid');
        const periodDiv = document.getElementById('forecast-period');
        
        // Get time range and additional info from first item
        if (data.length > 0) {
            const start = new Date(data[0].start_time);
            const end = new Date(data[0].end_time);
            const timeRange = `${start.toLocaleTimeString('en-SG', CLOCK)} - ${end.toLocaleTimeString('en-SG', CLOCK)}`;
            
            // Add update time if available
            const updateTime = data[0].update_timestamp ? 
                `<div class="last-updated">Last updated: ${new Date(data[0].update_timestamp).toLocaleTimeString('en-SG', CLOCK)}</div>` : '';
            
            periodDiv.innerHTML = `Forecast Period: ${timeRange}${updateTime}`;
        } else {
            periodDiv.textContent = '';
        }
        
        grid.innerHTML = data.map(area => {
            return `
                <div class="area-card" data-lat="${area.latitude}" data-lng="${area.longitude}" data-name="${area.location_name}">
                    <div class="area-name">${area.location_name}</div>
                    <div class="area-forecast">${this.getWeatherEmoji(area.forecast)} ${area.forecast}</div>
                </div>
            `;
        }).join('');
        
        // Add click listeners to area cards
        document.querySelectorAll('.area-card').forEach(card => {
            card.addEventListener('click', (e) => {
                if (this.mapVisible && this.map) {
                    const lat = parseFloat(card.dataset.lat);
                    const lng = parseFloat(card.dataset.lng);
                    const name = card.dataset.name;
                    
                    if (lat && lng) {
                        this.map.setView([lat, lng], 14);
                        
                        // Find and open the popup for this location
                        this.map.eachLayer(layer => {
                            if (layer instanceof L.CircleMarker && layer !== this.userMarker && layer.getPopup()) {
                                const popupContent = layer.getPopup().getContent();
                                if (popupContent.includes(name)) {
                                    layer.openPopup();
                                }
                            }
                        });
                    }
                }
            });
        });
        
        // Update map if visible
        if (this.mapVisible) {
            this.updateMapMarkers(data);
        }
    }

    render24HourForecast(data) {
        if (!data) return;

        const generalInfo = document.getElementById('general-info');
        const generalParts = [];
        
        // Handle general forecast text
        let generalForecast = '';
        if (typeof data.general?.forecast === 'string') {
            generalForecast = data.general.forecast;
        } else if (data.general?.forecast && typeof data.general.forecast === 'object') {
            generalForecast = data.general.forecast.text || '';
        }
        
        // Add valid period and update time
        const validPeriod = data.general?.validPeriod?.text || '';
        const updateTime = data.updatedTimestamp ? 
            `<div class="last-updated">Last updated: ${new Date(data.updatedTimestamp).toLocaleTimeString('en-SG', CLOCK)}</div>` : '';
        
        if (generalForecast) generalParts.push(`<p><strong>🌍 Forecast:</strong> ${this.getWeatherEmoji(generalForecast)} ${generalForecast}</p>`);
        if (validPeriod) generalParts.push(`<p><strong>📅 Valid Period:</strong> ${validPeriod}</p>`);
        if (data.general?.temperature?.low || data.general?.temperature?.high) {
            generalParts.push(`<p><strong>🌡️ Temperature:</strong> ${data.general.temperature?.low || '?'}°C - ${data.general.temperature?.high || '?'}°C</p>`);
        }
        const humidity = data.general?.relativeHumidity || data.general?.relative_humidity;
        if (humidity?.low || humidity?.high) {
            generalParts.push(`<p><strong>💧 Humidity:</strong> ${humidity.low || '?'}% - ${humidity.high || '?'}%</p>`);
        }
        if (data.general?.wind?.direction || data.general?.wind?.speed) {
            generalParts.push(`<p><strong>💨 Wind:</strong> ${data.general.wind?.direction || '?'} ${data.general.wind?.speed?.low || '?'}-${data.general.wind?.speed?.high || '?'} km/h</p>`);
        }
        
        generalInfo.innerHTML = `<h3>🌍 General Forecast</h3>${generalParts.join('')}${updateTime}`;

        const regionsGrid = document.getElementById('regions-grid');
        
        // Group forecasts by time period
        const timePeriodsMap = new Map();
        Object.entries(data.regions).forEach(([region, regionData]) => {
            regionData.forecasts.forEach(forecast => {
                const timeText = forecast.timePeriod?.text || 'Time not available';
                if (!timePeriodsMap.has(timeText)) {
                    timePeriodsMap.set(timeText, {});
                }
                
                // Handle forecast text
                let forecastText = '';
                if (typeof forecast.forecast === 'string') {
                    forecastText = forecast.forecast;
                } else if (forecast.forecast && typeof forecast.forecast === 'object') {
                    forecastText = forecast.forecast.text || '';
                }
                
                timePeriodsMap.get(timeText)[region] = forecastText;
            });
        });
        
        // Render by time periods
        regionsGrid.innerHTML = Array.from(timePeriodsMap.entries()).map(([timePeriod, regions]) => `
            <div class="time-period-section">
                <h4 class="time-period-header">${timePeriod}</h4>
                <div class="regions-row">
                    ${Object.entries(regions).map(([region, forecast]) => `
                        <div class="region-item">
                            <div class="region-name">${region}</div>
                            <div class="region-forecast">${forecast ? `${this.getWeatherEmoji(forecast)} ${forecast}` : 'N/A'}</div>
                        </div>
                    `).join('')}
                </div>
            </div>
        `).join('');
    }

    render4DayOutlook(data) {
        const grid = document.getElementById('outlook-grid');
        console.log('4-day data:', data); // Debug log
        
        // Handle different possible data structures
        let forecasts = [];
        let updateTimestamp = null;
        
        if (data?.data?.records?.[0]?.forecasts) {
            forecasts = data.data.records[0].forecasts;
            updateTimestamp = data.data.records[0].updatedTimestamp;
        } else if (data?.data?.forecasts) {
            forecasts = data.data.forecasts;
            updateTimestamp = data.data.updatedTimestamp;
        } else if (data?.forecasts) {
            forecasts = data.forecasts;
        }
        
        if (!forecasts || forecasts.length === 0) {
            grid.innerHTML = '<div class="day-card">No 4-day forecast data available</div>';
            return;
        }
        
        // Add update timestamp to dedicated div
        const updateDiv = document.getElementById('outlook-update');
        if (updateTimestamp) {
            updateDiv.textContent = `Last updated: ${new Date(updateTimestamp).toLocaleString('en-SG', {weekday: 'short', month: 'short', day: 'numeric', ...CLOCK})}`;
        } else {
            updateDiv.textContent = '';
        }
        
        grid.innerHTML = forecasts.map(forecast => {
            console.log('Individual forecast:', forecast); // Debug log
            
            // Handle forecast text - it might be a string or object
            let forecastText = '';
            let forecastSummary = '';
            if (typeof forecast.forecast === 'string') {
                forecastText = forecast.forecast;
            } else if (forecast.forecast && typeof forecast.forecast === 'object') {
                forecastText = forecast.forecast.text || '';
                forecastSummary = forecast.forecast.summary || '';
            }
            
            // Handle date - format to human readable
            let formattedDate = 'Date not available';
            const dayOfWeek = forecast.day || '';
            if (forecast.date || forecast.timestamp || forecast.forecastDate) {
                const dateStr = forecast.date || forecast.timestamp || forecast.forecastDate;
                const dateObj = new Date(dateStr);
                const dateText = dateObj.toLocaleDateString('en-SG', { 
                    month: 'short', 
                    day: 'numeric',
                    timeZone: SINGAPORE
                });
                formattedDate = dayOfWeek ? `${dayOfWeek}, ${dateText}` : dateText;
            } else if (dayOfWeek) {
                formattedDate = dayOfWeek;
            }
            
            // Handle humidity - check different possible structures
            const humidityLow = forecast.relative_humidity?.low || forecast.humidity?.low || forecast.relativeHumidity?.low;
            const humidityHigh = forecast.relative_humidity?.high || forecast.humidity?.high || forecast.relativeHumidity?.high;
            
            return `
                <div class="day-card">
                    <div class="day-date">${formattedDate}</div>
                    ${forecastSummary ? `<div class="day-forecast">${this.getWeatherEmoji(forecastSummary)} ${forecastSummary}</div>` : 
                      (forecastText ? `<div class="day-forecast">${this.getWeatherEmoji(forecastText)} ${forecastText}</div>` : '<div class="day-forecast">Forecast not available</div>')}
                    <div class="day-temp">🌡️ ${forecast.temperature?.low || '?'}°C - ${forecast.temperature?.high || '?'}°C</div>
                    <div>💧 Humidity: ${humidityLow || '?'}% - ${humidityHigh || '?'}%</div>
                    <div>💨 Wind: ${forecast.wind?.direction || '?'} ${forecast.wind?.speed?.low || '?'}-${forecast.wind?.speed?.high || '?'} km/h</div>
                </div>
            `;
        }).join('');
    }

    showLoading(message) {
        document.getElementById('loading').textContent = message;
        document.getElementById('loading').classList.remove('hidden');
    }

    hideLoading() {
        document.getElementById('loading').classList.add('hidden');
    }

    showError(message) {
        const errorDiv = document.getElementById('error');
        errorDiv.textContent = message;
        errorDiv.classList.remove('hidden');
    }

    hideError() {
        document.getElementById('error').classList.add('hidden');
    }
}

// Initialize the app when DOM is loaded
let weatherApp = null;
document.addEventListener('DOMContentLoaded', () => {
    weatherApp = new WeatherApp();
});
