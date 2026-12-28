/*
The phone's compass. Heading reads it, and needs nothing else from the page, so any page can use it.
Compass is what the weather page shows with it: a dial, and a fan on the maps from the user's place.
*/
const Heading = (() => {
    const RAD = Math.PI / 180;
    const PATIENCE = 3000;  // how long to wait for the first reading before giving up
    const ROUGH = 20;       // an iPhone says how far off it may be: beyond this, ask for a wave
    const EVENTS = ['deviceorientationabsolute', 'deviceorientation'];

    let listener = null;
    let smooth = null;      // the heading as a point on a circle, so that 359° and 1° are neighbours

    // A computer has the event too, but no compass to go with it
    const supported = () => 'DeviceOrientationEvent' in window && navigator.maxTouchPoints > 0;

    // How far the page has been turned to stay upright: 0, or 90 with the phone on its left side
    const pageTurn = () => screen.orientation?.angle ?? window.orientation ?? 0;

    // Android gives three angles, and "360 - alpha" is right only while the phone lies flat. The right
    // edge of the page stays level however the phone is tipped towards the user, so the way they
    // face is a quarter turn left of that. The angles turn about z, then x, then y, with x to the
    // east, y to the north and z up: https://www.w3.org/TR/orientation-event/
    function fromAngles({ alpha, beta, gamma }, turn) {
        const [a, b, c, t] = [alpha, beta, gamma, turn].map(angle => angle * RAD);
        const right = [Math.cos(t), -Math.sin(t)]; // along the phone's own x and y
        const east = right[0] * (Math.cos(a) * Math.cos(c) - Math.sin(a) * Math.sin(b) * Math.sin(c)) - right[1] * Math.sin(a) * Math.cos(b);
        const north = right[0] * (Math.sin(a) * Math.cos(c) + Math.cos(a) * Math.sin(b) * Math.sin(c)) + right[1] * Math.cos(a) * Math.cos(b);
        // With that edge pointing at the sky or the ground, there is no telling
        if (Math.hypot(east, north) < 0.3) return null;
        return Math.atan2(east, north) / RAD - 90;
    }

    // Degrees clockwise from north, or null if the event doesn't say. North is the magnetic one, on
    // iPhones and on Android. In Singapore that is within half a degree of true north.
    function read(event) {
        if (typeof event.webkitCompassHeading === 'number') {
            // An iPhone gives the heading itself, for the top of the phone. Below 0 means "don't trust it".
            return event.webkitCompassAccuracy < 0 ? null : event.webkitCompassHeading + pageTurn();
        }
        // Without "absolute", the angles start from wherever the phone was, and not from north
        if (!event.absolute || typeof event.alpha !== 'number') return null;
        return fromAngles(event, pageTurn());
    }

    function stop() {
        EVENTS.forEach(name => window.removeEventListener(name, listener));
        listener = null;
        smooth = null;
    }

    // Has to be called from a tap, or the browser won't ask the user. onTurn gets { degrees, rough }
    // with every reading, and degrees is null while the phone can't tell.
    // Answers "on", "blocked" if the user or the browser said no, or "none" if no reading came.
    async function start(onTurn) {
        stop();
        if (!supported()) return 'none';
        // iPhones, and Chrome from version 151. Chrome needs "true" to include the compass. Only a
        // plain no is final: Chrome can answer "prompt" and still share the readings.
        if (DeviceOrientationEvent.requestPermission) {
            const allowed = await DeviceOrientationEvent.requestPermission(true).catch(() => 'prompt');
            if (allowed === 'denied') return 'blocked';
        }
        return new Promise(resolve => {
            const timer = setTimeout(() => {
                stop();
                resolve('none');
            }, PATIENCE);
            const answer = () => {
                clearTimeout(timer);
                resolve('on');
            };
            listener = event => {
                const degrees = read(event);
                if (degrees === null) {
                    if (!(event.webkitCompassAccuracy < 0)) return;
                    onTurn({ degrees: null, rough: true });
                } else {
                    const [x, y] = [Math.sin(degrees * RAD), Math.cos(degrees * RAD)];
                    // Takes the shake out of it
                    smooth = smooth ? [smooth[0] + (x - smooth[0]) * 0.2, smooth[1] + (y - smooth[1]) * 0.2] : [x, y];
                    onTurn({ degrees: (Math.atan2(...smooth) / RAD + 360) % 360, rough: event.webkitCompassAccuracy > ROUGH });
                }
                answer();
            };
            EVENTS.forEach(name => window.addEventListener(name, listener));
        });
    }

    return { supported, start, stop };
})();

const Compass = {
    on: false,
    reading: { degrees: null, rough: false },
    frame: 0,
    asking: false,  // while the browser's question, or the first reading, is awaited

    svg(tag, attributes, children = []) {
        const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
        Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
        node.append(...[children].flat());
        return node;
    },

    // The card turns so that north stays north, and the mark at the top is the way the user faces
    dial() {
        const { svg } = this;
        const ticks = [...Array(24).keys()].map(i => svg('path', { class: i % 6 ? 'tick' : 'tick main', d: `M0-54V${i % 3 ? -50 : -47}`, transform: `rotate(${i * 15})` }));
        // Each point of the star has a lit side and a shaded one
        const point = (turn, long, wide, kind = '') => svg('g', { class: `point ${kind}`, transform: `rotate(${turn})` }, [
            svg('path', { class: 'lit', d: `M0 0L-${wide}-${wide}L0-${long}z` }),
            svg('path', { d: `M0 0L${wide}-${wide}L0-${long}z` })
        ]);
        const letters = ['N', 'E', 'S', 'W'].map((letter, i) => svg('text', { y: -34, transform: `rotate(${i * 90})`, class: i ? '' : 'north' }, letter));
        return svg('svg', { viewBox: '-64 -64 128 128', 'aria-hidden': 'true' }, [
            svg('circle', { r: 57, class: 'card' }),
            svg('g', { class: 'turning' }, [
                ...ticks, ...letters,
                ...[45, 135, 225, 315].map(turn => point(turn, 20, 4)),
                ...[90, 180, 270].map(turn => point(turn, 30, 5)), point(0, 30, 5, 'north'),
                svg('circle', { r: 2.5, class: 'pin' })
            ]),
            svg('path', { class: 'ahead', d: 'M0-49L-7-63H7z' })
        ]);
    },

    // What the user has in front of them, for the maps. It starts clear of the symbol at their place.
    fan(inner, outer) {
        const at = (away, side) => `${(side * away * 0.42).toFixed(1)} ${(-away * 0.907).toFixed(1)}`;
        return this.svg('g', { class: 'facing' }, this.svg('path', {
            d: `M${at(inner, -1)}L${at(outer, -1)}A${outer} ${outer} 0 0 1 ${at(outer, 1)}L${at(inner, 1)}A${inner} ${inner} 0 0 0 ${at(inner, -1)}z`
        }));
    },

    // The same, as something to put on the street map or the 3D one
    fanMarker() {
        const node = make('div', 'fan');
        node.append(this.svg('svg', { viewBox: '-60 -60 120 120', 'aria-hidden': 'true' }, this.fan(22, 58)));
        return node;
    },

    // Turns what is on the page already, so that the maps aren't drawn again with every reading
    paint() {
        const { degrees, rough } = this.reading;
        document.querySelectorAll('.facing').forEach(fan => {
            fan.classList.toggle('hidden', degrees === null);
            if (degrees !== null) fan.setAttribute('transform', `rotate(${degrees.toFixed(1)})`);
        });
        if (!this.on) return;
        if (degrees !== null) $('compass-dial').querySelector('.turning').setAttribute('transform', `rotate(${(-degrees).toFixed(1)})`);
        const towards = degrees === null ? '' : Sky.direction(degrees);
        const say = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
        say('compass-way', towards ? towards[0].toUpperCase() + towards.slice(1) : 'Not sure yet');
        say('compass-degrees', degrees === null ? '' : Sky.degrees(degrees));
        say('compass-hint', rough ? 'To make it more exact, move your phone in a figure of eight.'
            : `Hold your phone flat. ${NearMe.place() ? 'The blue fan on the map points the same way.' : 'Pick your place to see it on the map too.'}`);
    },

    render() {
        $('compass').classList.toggle('hidden', !this.on);
        $('compass-toggle').classList.toggle('on', this.on);
        $('compass-toggle').setAttribute('aria-pressed', this.on);
        TwoHour.render();
        this.paint();
    },

    async toggle() {
        if (this.asking) return;
        $('compass-note').textContent = '';
        if (this.on) {
            Heading.stop();
            this.on = false;
            this.reading = { degrees: null, rough: false };
            this.render();
            return;
        }
        this.asking = true;
        const answer = await Heading.start(reading => {
            this.reading = reading;
            // Readings come faster than the screen is drawn
            this.frame ||= requestAnimationFrame(() => {
                this.frame = 0;
                this.paint();
            });
        });
        this.asking = false;
        this.on = answer === 'on';
        $('compass-note').textContent = answer === 'none' ? 'No compass reading came from this device.'
            : answer === 'blocked' ? 'The compass wasn’t allowed. If your browser doesn’t ask again, quit it and open this page once more.' : '';
        this.render();
    },

    start() {
        if (!Heading.supported()) return;
        $('compass-toggle').classList.remove('hidden');
        $('compass-toggle').append(Icons.draw('compass'));
        $('compass-dial').append(this.dial());
        $('compass-toggle').addEventListener('click', () => this.toggle());
    }
};
