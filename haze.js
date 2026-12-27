/*
What to do in the haze. Every piece of advice is the Ministry of Health's, from its advisory for the
general public (https://www.moh.gov.sg/others/haze/, as last updated on 11 Nov 2026), so check that
page before changing a word here. It has two parts:
- For now: the 1-hour PM2.5 reading.
- For the next day: NEA's PSI forecast. data.gov.sg has no feed of that. The PSI on this page is the
  past 24 hours, so it can only say what to do if the forecast is in the same band.
*/
const Haze = (() => {
    const PAGE = 'https://www.moh.gov.sg/others/haze/';
    const NORMAL = 'continue with normal activities';

    // The highest reading of each band, in µg/m³
    const NOW = [
        { max: 55, name: 'Normal', range: '0 to 55', icon: 'ok', healthy: NORMAL, vulnerable: NORMAL },
        {
            max: 150, name: 'Elevated', range: '56 to 150', icon: 'care',
            healthy: 'reduce strenuous outdoor activity for the next hour',
            vulnerable: 'avoid strenuous outdoor activity for the next hour'
        },
        {
            max: 250, name: 'High', range: '151 to 250', icon: 'alert', mask: true,
            healthy: 'avoid strenuous outdoor activity for the next hour',
            vulnerable: 'avoid all outdoor activity for the next hour; may wear a mask to reduce exposure'
        },
        {
            max: Infinity, name: 'Very high', range: '251 or more', icon: 'stop', mask: true,
            healthy: 'minimise all outdoor activity for the next hour; may wear a mask to reduce exposure',
            vulnerable: 'avoid all outdoor activity for the next hour; may wear a mask to reduce exposure'
        }
    ];

    const NEXT_DAY = [
        { max: 50, name: 'Good', range: '0 to 50', healthy: NORMAL, sensitive: NORMAL, ill: NORMAL },
        { max: 100, name: 'Moderate', range: '51 to 100', healthy: NORMAL, sensitive: NORMAL, ill: NORMAL },
        {
            max: 200, name: 'Unhealthy', range: '101 to 200',
            healthy: 'reduce prolonged or strenuous outdoor physical exertion',
            sensitive: 'minimise prolonged or strenuous outdoor physical exertion',
            ill: 'avoid prolonged or strenuous outdoor physical exertion'
        },
        {
            max: 300, name: 'Very unhealthy', range: '201 to 300',
            healthy: 'avoid prolonged or strenuous outdoor physical exertion',
            sensitive: 'minimise outdoor activity', ill: 'avoid outdoor activity'
        },
        {
            max: Infinity, name: 'Hazardous', range: 'above 300',
            healthy: 'minimise outdoor activity', sensitive: 'avoid outdoor activity', ill: 'avoid outdoor activity'
        }
    ];

    // MOH's page doesn't list children here, but the government's PM2.5 guide for student care centres
    // and MOH's own haze FAQ do
    const VULNERABLE = 'elderly, pregnant women, children, and people with chronic lung or heart disease';

    const find = (bands, value) => bands.find(({ max }) => value <= max);
    let open = false;

    // Shows that the words come from the ministry, and leads to the note that says so
    function mark() {
        const link = make('a', 'mark', '†');
        link.href = '#haze-note';
        link.setAttribute('aria-label', 'Based on MOH’s advisory');
        return link;
    }

    const line = (who, what) => make('li', '', [make('strong', '', `${who}: `), what, mark()]);

    function link(text, address) {
        const node = make('a', '', text);
        node.href = address;
        return node;
    }

    // Nothing is shown without a current PM2.5 reading, because no line at all is safer than one
    // that may be wrong.
    function advice(pm25, psi) {
        if (!pm25 || pm25.old) return [];
        const now = find(NOW, pm25.value);
        const next = psi && !psi.old && find(NEXT_DAY, psi.value);
        const same = now.healthy === now.vulnerable;

        const more = make('details', 'help', [
            make('summary', '', 'Haze advice for each group'),
            make('h3', '', `Now, with PM2.5 ${now.name.toLowerCase()} (${now.range})`),
            make('ul', '', [
                line('Healthy people', now.healthy),
                line(`Vulnerable people, such as the ${VULNERABLE}`, now.vulnerable)
            ]),
            now.mask && make('p', '', ['A mask means an N95 or equivalent. The elderly, pregnant women, and people with severe lung or heart problems who have difficulty breathing should ask their doctor before using one. Women in the 2nd and 3rd trimesters of pregnancy should not use one for long. Anyone who feels discomfort should take a break from it.', mark()]),
            next && make('h3', '', 'Tomorrow'),
            next && make('p', '', [
                'Go by the PSI forecast, on ', link('NEA’s haze page', 'https://www.haze.gov.sg/'),
                `. The PSI here is for the past 24 hours. If the forecast is ${next.name.toLowerCase()} too (${next.range}):`
            ]),
            next && make('ul', '', next.healthy === next.ill ? [line('Everyone', next.healthy)] : [
                line('Healthy people', next.healthy),
                line('Elderly, pregnant women and children', next.sensitive),
                line('People with chronic lung or heart disease', next.ill)
            ]),
            make('p', '', ['If you don’t feel well, get medical advice, especially the elderly, children, and people with chronic heart or lung conditions.', mark()]),
            !same && make('p', 'small', 'Strenuous: takes a lot of energy or effort. Prolonged: several hours without a break. Reduce: do less. Minimise: do as little as possible. Avoid: do not do.')
        ]);
        more.open = open;
        more.addEventListener('toggle', () => { open = more.open; });

        return [
            make('div', `haze ${now.icon}`, [
                Icons.draw(now.icon),
                make('div', '', [
                    make('p', 'group-title', [`Haze: ${now.healthy}`, mark()]),
                    !same && make('p', '', [`The ${VULNERABLE}: ${now.vulnerable}`, mark()]),
                    make('p', 'small', `From PM2.5 in the ${pm25.name.toLowerCase()} at ${Time.clock(pm25.time)}`)
                ])
            ]),
            more
        ];
    }

    // The note is there only while there is advice
    function render() {
        const shown = Boolean(document.querySelector('.haze'));
        put('haze-note', shown ? [make('p', '', [
            '† Based on the Ministry of Health (MOH) ', link('haze advisory for the general public', PAGE),
            '. It is general advice, and people can react differently. This page is not run or endorsed by MOH.'
        ])] : []);
    }

    return { advice, render, psiName: value => find(NEXT_DAY, value).name, pm25Name: value => find(NOW, value).name };
})();
