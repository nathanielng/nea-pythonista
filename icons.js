/*
The page's icons, all drawn here so that they look the same on every device.
Weather icons take their colours from style.css (.i-cloud, .i-sun and so on). The same ones are
used on the maps, where they are about 20 pixels wide, so they are few, bold shapes. How strong
the rain is shows in the number of drops as well as in the colour.
*/
const Icons = (() => {
    const cloud = (kind = '', move = '') =>
        `<path class="i-cloud ${kind}" ${move && `transform="${move}"`} d="M6.4 15a4.4 4.4 0 0 1-.7-8.74A6.3 6.3 0 0 1 17.9 7.3 3.9 3.9 0 0 1 17.6 15z"/>`;
    const drops = (kind, ...at) => `<path class="i-rain ${kind}" d="${at.map(x => `M${x} 18l-1.4 4`).join('')}"/>`;
    const bolt = '<path class="i-bolt" d="M13.6 9.6 8.4 17h3.4l-1.6 6.4 6.8-8.6h-3.6l2-5.2z"/>';
    const behind = 'translate(-1.4 6.2) scale(.92)';
    const shapes = {
        'storm-heavy': cloud('heavy') + drops('heavy', 6.4, 20) + bolt,
        storm: cloud('medium') + bolt,
        'rain-heavy': cloud('heavy') + drops('heavy', 7.4, 12.9, 18.4),
        rain: cloud('medium') + drops('medium', 9.8, 15.6),
        'rain-light': cloud() + drops('', 12.7),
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
        refresh: '<path class="i-line" d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.8 3.4v4h-4"/>',
        dark: '<path class="i-line" d="M19.5 14.6A8 8 0 1 1 10 4.5a6.4 6.4 0 0 0 9.5 10.1z"/>',
        light: '<circle class="i-line" cx="12" cy="12" r="4.2"/><path class="i-line" d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>'
    };

    function draw(name) {
        const node = document.createElement('span');
        node.className = 'icon';
        node.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${shapes[name]}</svg>`;
        return node;
    }

    return { draw, shapes };
})();
