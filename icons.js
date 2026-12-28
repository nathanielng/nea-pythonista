/*
The page's icons, all drawn here so that they look the same on every device.
Weather icons take their colours from style.css (.i-cloud, .i-sun and so on). The same ones are
used on the maps, where they are about 20 pixels wide, so they are few, bold shapes. How strong
the rain is shows in the number of drops as well as in the colour. Dry clouds are white, rain clouds
grey and thunderclouds the darkest.
There are two sets of weather icons, and the user picks one: detailed, with light and shade, and
simple. In the detailed set, the finest parts (.i-fine) are left out where an icon is small.
*/
const Icons = (() => {
    const cloud = (kind = '', move = '') =>
        `<path class="i-cloud ${kind}" ${move && `transform="${move}"`} d="M6.4 15a4.4 4.4 0 0 1-.7-8.74A6.3 6.3 0 0 1 17.9 7.3 3.9 3.9 0 0 1 17.6 15z"/>`;
    const drops = (kind, ...at) => `<path class="i-rain ${kind}" d="${at.map(x => `M${x} 18l-1.4 4`).join('')}"/>`;
    const bolt = '<path class="i-bolt" d="M13.6 9.6 8.4 17h3.4l-1.6 6.4 6.8-8.6h-3.6l2-5.2z"/>';
    // The moon next to the sun, with an edge that keeps the two apart
    const crescent = '<path class="i-moon i-edge" d="M22.6 17.9A6.7 6.7 0 1 1 15 9.4a5.4 5.4 0 0 0 7.6 8.5z"/>';
    const behind = 'translate(-1.4 6.2) scale(.92)';
    const shapes = {
        'storm-heavy': cloud('heavy storm') + drops('heavy', 6.4, 20) + bolt,
        storm: cloud('storm') + bolt,
        'rain-heavy': cloud('heavy') + drops('heavy', 7.4, 12.9, 18.4),
        rain: cloud('medium') + drops('medium', 9.8, 15.6),
        'rain-light': cloud('light') + drops('', 12.7),
        haze: '<path class="i-haze" d="M4 7h11M8 11.5h13M3 16h13M9 20.5h9"/>',
        wind: '<path class="i-wind" d="M3 9h11a2.8 2.8 0 1 0-2.6-3.9M3 13.5h15a2.6 2.6 0 1 1-2.4 3.7M3 18h7a2 2 0 1 1-1.9 2.7"/>',
        cloudy: cloud('', 'translate(0 3.5)'),
        partly: '<circle class="i-sun" cx="16" cy="8" r="3.9"/><path class="i-ray" d="M16 1v1.4M23 8h-1.4M11.1 3.1l1 1M20.9 3.1l-1 1"/>' + cloud('', behind),
        partlyNight: '<path class="i-moon" d="M22.4 10.2a6 6 0 1 1-7-8.2 4.9 4.9 0 0 0 7 8.2z"/>' + cloud('', behind),
        fair: '<circle class="i-sun" cx="12" cy="12" r="5"/><path class="i-ray" d="M12 1.8v2.4M12 19.8v2.4M1.8 12h2.4M19.8 12h2.4M4.8 4.8l1.7 1.7M17.5 17.5l1.7 1.7M4.8 19.2l1.7-1.7M17.5 6.5l1.7-1.7"/>',
        night: '<path class="i-moon" d="M20 14.8A8.4 8.4 0 1 1 10 4.2a6.8 6.8 0 0 0 10 10.6z"/>',
        ok: '<circle class="i-line" cx="12" cy="12" r="9"/><path class="i-line" d="m7.8 12.4 2.9 2.9 5.6-6"/>',
        care: '<path class="i-line" d="M12 3.4 2.6 20h18.8zM12 9.6v4.6M12 17v.2"/>',
        alert: '<path fill="currentColor" class="i-line" d="M12 3.4 2.6 20h18.8z"/><path class="i-cut" d="M12 9.6v4.6M12 17v.2"/>',
        stop: '<path fill="currentColor" class="i-line" d="M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3z"/><path class="i-cut" d="m8.7 8.7 6.6 6.6M15.3 8.7l-6.6 6.6"/>',
        locate: '<circle class="i-line" cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2.4" fill="currentColor"/><path class="i-line" d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5"/>',
        compass: '<circle class="i-line" cx="12" cy="12" r="9.6"/><path class="i-line i-thin" d="M12 2.6v1.6M12 19.8v1.6M2.6 12h1.6M19.8 12h1.6"/><path class="i-north" d="M16.8 7.2 13.9 13.9 10.1 10.1z"/><path fill="currentColor" d="M7.2 16.8 10.1 10.1l3.8 3.8z"/>',
        sky: '<circle class="i-sun" cx="9" cy="9" r="4"/><path class="i-ray" d="M9 1.4v1.4M1.4 9h1.4M3.6 3.6l1 1M14.4 3.6l-1 1M3.6 14.4l1-1"/>' + crescent,
        umbrella: '<path class="i-line" d="M2.800 12.600a9.200 9.200 0 0 1 18.400 0c-1.500-1.500-3.200-1.500-4.600 0-1.400-1.500-3.200-1.500-4.600 0-1.400-1.500-3.200-1.500-4.600 0-1.400-1.500-3.100-1.500-4.600 0zM12 12.600v6.600a2.200 2.200 0 0 1-4.400 0M12 3.400V2"/>',
        car: '<path class="i-line" d="M3 16.500v-3.600l2-1.100 1.800-4.300A2 2 0 0 1 8.600 6.300h6.800a2 2 0 0 1 1.800 1.200l1.800 4.300 2 1.100v3.600zM5 11.800h14"/><circle fill="currentColor" cx="7.200" cy="17" r="2.100"/><circle fill="currentColor" cx="16.800" cy="17" r="2.100"/>',
        refresh: '<path class="i-line" d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.8 3.4v4h-4"/>',
        dark: '<path class="i-line" d="M19.5 14.6A8 8 0 1 1 10 4.5a6.4 6.4 0 0 0 9.5 10.1z"/>',
        light: '<circle class="i-line" cx="12" cy="12" r="4.2"/><path class="i-line" d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>'
    };

    // ---- The detailed weather icons ----

    // A cloud lit from the upper left: its body, the light on top and the shade below
    const CLOUD = 'M6.2 15a4.3 4.3 0 0 1-.9-8.5 3.7 3.7 0 0 1 3.6-2.6 5.2 5.2 0 0 1 9.3 2.9A4.15 4.15 0 0 1 17.7 15z';
    const lit = (kind = '', move = '') => `<g class="i-puff ${kind}" ${move && `transform="${move}"`}><path class="i-body" d="${CLOUD}"/>` +
        '<path class="i-shade" d="M2 10.9A4.3 4.3 0 0 0 6.2 15h11.5a4.15 4.15 0 0 0 4-3.3c-1.5 1.5-3.6 1.6-5.2.5-1.7 1.4-4.3 1.4-5.9.1-2.4 1.6-6.3 1.2-8.6-1.4z"/>' +
        '<path class="i-light" d="M10.2 5.9a3.7 3.7 0 0 1 3.4-2"/><path class="i-light i-fine" d="M4 9.4a2.6 2.6 0 0 1 1.9-1.5"/></g>';
    // A second cloud, partly hidden by the first
    const far = (kind, move) => `<path class="i-far ${kind}" transform="${move}" d="${CLOUD}"/>`;
    const drop = (kind, ...at) => at.map(([x, y]) => `<g class="i-drop ${kind}" transform="translate(${x} ${y}) rotate(14) scale(1.15)"><path d="M0-3.2C1 -1.7 1.75-.7 1.75.5a1.75 1.75 0 0 1-3.5 0C-1.75-.7-1-1.7 0-3.2z"/><path class="i-glint i-fine" d="M-.75.6a.8.8 0 0 0 .6.75"/></g>`).join('');
    const flash = '<path class="i-bolt" d="M13.8 9.4 8.2 17.2h3.5l-1.7 6.5 7-9h-3.7l2.2-5.3z"/><path class="i-spark i-fine" d="M13.5 10.6 10 16h2.6l-1 4z"/>';
    const star = (x, y, size) => `<path class="i-star" transform="translate(${x} ${y}) scale(${size})" d="M0-1l.3.7.7.3-.7.3L0 1l-.3-.7L-1 0l.7-.3z"/>`;
    // Long and short rays in turn
    const sun = (x, y, size) => {
        const rays = [0, 45, 90, 135, 180, 225, 270, 315].map(turn =>
            `<path transform="rotate(${turn})" d="M-1.6-6.3h3.2L0-${turn % 90 ? 9.4 : 10.2}z"/>`);
        return `<g transform="translate(${x} ${y}) scale(${size})"><g class="i-rays">${rays.join('')}</g>` +
            '<circle class="i-sun" r="4.9"/><path class="i-glow" d="M-3 0a3 3 0 0 1 3-3"/></g>';
    };
    const small = 'translate(-1.6 6.6) scale(.9)';
    const detailed = {
        'storm-heavy': far('heavy storm', 'translate(8.2 -.6) scale(.7)') + lit('heavy storm', 'translate(-.4 .4)') + drop('heavy', [5, 19.4], [19.6, 19.4]) + flash,
        storm: far('storm', 'translate(8.2 -.6) scale(.7)') + lit('storm', 'translate(-.4 .4)') + flash,
        'rain-heavy': lit('heavy') + drop('heavy', [6.2, 19.4], [12.2, 20.6], [18.2, 19.4]),
        rain: lit('medium') + drop('medium', [8.8, 19.8], [15.6, 19.8]),
        'rain-light': lit('light') + drop('', [12.2, 20]),
        haze: '<path class="i-haze i-wave" d="M4 5.8q2.8-1.8 5.6 0t5.6 0M8.4 10.6q2.8-1.8 5.6 0t5.6 0M3 15.4q2.8-1.8 5.6 0t5.6 0M9.4 20.2q2.4-1.6 4.8 0t4.8 0"/><path class="i-haze i-wave i-fine" d="M19.4 5.8h.8M3.4 10.6h.8M18.6 15.4h.8M4.4 20.2h.8"/>',
        wind: '<path class="i-wind" d="M2.5 9h11.7a3 3 0 1 0-2.8-4.1M2.5 13.6h15.6a2.9 2.9 0 1 1-2.7 4M2.5 18.2h7.3a2.2 2.2 0 1 1-2.1 2.9"/><path class="i-wind i-fine i-thin" d="M3.6 5h3.6M14 21.4h3"/>',
        cloudy: far('', 'translate(7.4 .8) scale(.74)') + lit('', 'translate(-.9 5.6) scale(.95)'),
        partly: sun(16, 8, .78) + lit('', small),
        partlyNight: '<path class="i-moon" d="M22.4 10.2a6 6 0 1 1-7-8.2 4.9 4.9 0 0 0 7 8.2z"/>' + star(20.6, 3.8, 1.9) + lit('', small),
        fair: sun(12, 12, 1),
        sky: sun(8.8, 8.8, .8) + crescent + star(20.4, 5.2, 2.6) + star(21.6, 11, 1.4),
        night: '<path class="i-moon" d="M20 14.8A8.4 8.4 0 1 1 10 4.2a6.8 6.8 0 0 0 10 10.6z"/><g class="i-crater i-fine"><circle cx="6.8" cy="12.6" r="1.2"/><circle cx="11.2" cy="18.4" r="1"/><circle cx="7.6" cy="16.6" r=".6"/></g>' + star(17.2, 6.6, 2.8) + star(21.3, 11, 1.5)
    };

    // The set in use
    const sets = {
        detailed: Store.read('simpleIcons') !== true,
        toggle() {
            this.detailed = !this.detailed;
            Store.write('simpleIcons', !this.detailed);
        }
    };
    const shape = name => (sets.detailed && detailed[name]) || shapes[name];

    function draw(name) {
        const node = document.createElement('span');
        node.className = 'icon';
        node.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${shape(name)}</svg>`;
        return node;
    }

    return { draw, shape, sets };
})();
