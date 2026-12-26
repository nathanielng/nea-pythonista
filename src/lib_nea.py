#!/usr/bin/env python

import argparse
import datetime
import json
import logging
import math
import os
import requests
import re
import time
import urllib.parse

from pytz import timezone

try:
    # Optional: Pythonista may not have python-dotenv
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass


try:
    import ui
    import console
    console.clear()
    ios_pythonista = True
except:
    ios_pythonista = False


# Response formats: see docs/NEA-APIs.md
base_url = 'https://api-open.data.gov.sg/v2/real-time/api/'
urls = {
    '2hr': base_url + 'two-hr-forecast',
    '24hr': base_url + 'twenty-four-hr-forecast',
    '4d': base_url + 'four-day-outlook',
    'temp': base_url + 'air-temperature',
    'psi': base_url + 'psi',
    'pm25': base_url + 'pm25',
    'uv': base_url + 'uv'
}

TIMEOUT = 30            # seconds
RATE_LIMIT_WAIT = 10    # data.gov.sg resets its rate limits every 10 seconds
RATE_LIMIT_RETRIES = 3
LOCATION_TRIES = 10     # 0.2 seconds apart
DATA_NOT_FOUND = 17     # 'code' in the reply when a date has no data

SGT = datetime.timezone(datetime.timedelta(hours=8))

DEFAULT_LATITUDE = 1.290270
DEFAULT_LONGITUDE = 103.851959
LATITUDE = None
LONGITUDE = None


# ----- API Query Library -----
def parse_quote(url):
    return urllib.parse.quote(url)


class NEAError(Exception):
    """
    Raised when data.gov.sg does not return usable data.
    `status` is the HTTP status code, and `body` is the raw reply
    """
    def __init__(self, message, status=None, body=''):
        super().__init__(message)
        self.status = status
        self.body = body


def api_get(key, date='', page_token=''):
    """
    Sends one request to data.gov.sg. An API key is optional, and
    is read from the environment variable DATA_GOV_SG_API_KEY
    """
    params = {}
    if date:
        params['date'] = date
    if page_token:
        params['paginationToken'] = page_token

    headers = {}
    api_key = os.getenv('DATA_GOV_SG_API_KEY')
    if api_key:
        headers['x-api-key'] = api_key
    return requests.get(urls[key], params=params, headers=headers, timeout=TIMEOUT)


def t_query(key):
    """
    Returns the raw text from a query, in the v2 API's own format
    """
    return api_get(key).text


def get_page(key, date='', page_token=''):
    """
    Returns the 'data' part of one reply, or None if there is no data
    for that date. Requests for a date can need many pages, so those
    wait and try again when the rate limit is reached.
    """
    retries = RATE_LIMIT_RETRIES if date else 0
    resp = api_get(key, date, page_token)
    while resp.status_code == 429 and retries > 0:
        logging.info(f'Rate limit reached. Waiting {RATE_LIMIT_WAIT} seconds')
        time.sleep(RATE_LIMIT_WAIT)
        resp = api_get(key, date, page_token)
        retries -= 1

    try:
        reply = json.loads(resp.text)
    except ValueError:
        reply = None
    if not isinstance(reply, dict):
        reply = {}

    if resp.status_code == 404 and reply.get('code') == DATA_NOT_FOUND:
        return None
    if resp.status_code != 200 or not reply.get('data'):
        msg = reply.get('errorMsg') or 'no data in the reply'
        raise NEAError(f"'{key}' query failed. Status code: {resp.status_code} ({msg})",
                       status=resp.status_code, body=resp.text)
    return reply['data']


def d_query(key, date=''):
    """
    Returns a dictionary object from a query, in the layout of the older
    v1 API (see `to_v1`), which is what the parsers below expect.

    `date` is optional: YYYY-MM-DD returns every reading for that day,
    and YYYY-MM-DDTHH:MM:SS returns the latest reading at that time.
    """
    data = get_page(key, date)
    d = to_v1(key, data or {})
    seen = set()
    while data:
        token = data.get('paginationToken')
        if not date or not token or token in seen:
            break
        seen.add(token)
        data = get_page(key, date, token)
        if data:
            merge_v1(d, to_v1(key, data))
    return d


def d_pprint(d, verbose=True):
    """
    Pretty prints a dictionary
    """
    txt = json.dumps(d, indent=2, ensure_ascii=False)
    if verbose is True:
        print(txt)
    return txt


# ----- Conversion from the v2 API to the v1 layout -----
def to_sgt(timestamp):
    """
    Converts a timestamp to Singapore time, e.g.
    2024-07-16T16:30:00.000Z becomes 2024-07-17T00:30:00+08:00
    """
    if not timestamp:
        return timestamp
    t = datetime.datetime.fromisoformat(re.sub('Z$', '+00:00', timestamp))
    if t.tzinfo is None:
        t = t.replace(tzinfo=SGT)
    return t.astimezone(SGT).isoformat(timespec='seconds')


def convert_timestamps(x):
    return {
        'update_timestamp': to_sgt(x.get('update_timestamp') or x.get('updatedTimestamp')),
        'timestamp': to_sgt(x.get('timestamp'))
    }


def convert_period(period):
    return {
        'start': to_sgt(period['start']),
        'end': to_sgt(period['end'])
    }


def convert_2hr(data):
    items = []
    for x in data.get('items', []):
        item = convert_timestamps(x)
        if 'valid_period' in x:
            item['valid_period'] = convert_period(x['valid_period'])
        if 'forecasts' in x:
            item['forecasts'] = x['forecasts']
        items.append(item)
    return {'area_metadata': data.get('area_metadata', []), 'items': items}


def convert_24hr(data):
    items = []
    for x in data.get('records', []):
        general = x['general']
        item = convert_timestamps(x)
        item['valid_period'] = convert_period(general['validPeriod'])
        item['general'] = {
            'forecast': general['forecast']['text'],
            'relative_humidity': general['relativeHumidity'],
            'temperature': general['temperature'],
            'wind': general['wind']
        }
        item['periods'] = [{
            'time': convert_period(p['timePeriod']),
            'regions': {name: r['text'] for name, r in p['regions'].items()}
        } for p in x['periods']]
        items.append(item)
    return {'items': items}


def convert_4d(data):
    items = []
    for x in data.get('records', []):
        item = convert_timestamps(x)
        item['forecasts'] = []
        for f in x['forecasts']:
            timestamp = to_sgt(f['timestamp'])
            item['forecasts'].append({
                'temperature': f['temperature'],
                'date': timestamp[:10],
                'forecast': f['forecast']['summary'],
                'relative_humidity': f['relativeHumidity'],
                'wind': f['wind'],
                'timestamp': timestamp
            })
        items.append(item)
    return {'items': items}


def convert_temp(data):
    # The documentation names the coordinates 'labelLocation', but
    # live replies have been reported to name them 'location'
    stations = [{
        'id': s['id'],
        'device_id': s['deviceId'],
        'name': s['name'],
        'location': s.get('location') or s.get('labelLocation')
    } for s in data.get('stations', [])]
    items = [{
        'timestamp': to_sgt(r['timestamp']),
        'readings': [{'station_id': x['stationId'], 'value': x['value']} for x in r['data']]
    } for r in data.get('readings', [])]
    return {
        'metadata': {
            'stations': stations,
            'reading_type': data.get('readingType'),
            'reading_unit': data.get('readingUnit')
        },
        'items': items
    }


def convert_regions(data):
    """
    For PSI and PM2.5
    """
    region_metadata = [{
        'name': r['name'].lower(),
        'label_location': r['labelLocation']
    } for r in data.get('regionMetadata', [])]
    items = []
    for x in data.get('items', []):
        item = convert_timestamps(x)
        item['readings'] = x['readings']
        items.append(item)
    return {'region_metadata': region_metadata, 'items': items}


def convert_uv(data):
    items = []
    for x in data.get('records', []):
        item = convert_timestamps(x)
        item['index'] = [{'value': i['value'], 'timestamp': to_sgt(i['hour'])} for i in x['index']]
        items.append(item)
    return {'items': items}


converters = {
    '2hr': convert_2hr,
    '24hr': convert_24hr,
    '4d': convert_4d,
    'temp': convert_temp,
    'psi': convert_regions,
    'pm25': convert_regions,
    'uv': convert_uv
}


def to_v1(key, data):
    """
    Converts the 'data' part of a v2 reply to the layout of the v1 API.
    With no data, 'items' is [{}], as it was in the v1 API.
    """
    d = converters[key](data)
    d['items'] = d['items'] or [{}]
    d['api_info'] = {'status': 'healthy'}
    return d


def merge_v1(d, page):
    """
    Adds the items (and any new weather stations) in `page` to `d`
    """
    d['items'] += [item for item in page['items'] if item]
    if 'metadata' in d:
        stations = d['metadata']['stations']
        ids = {s['id'] for s in stations}
        stations += [s for s in page['metadata']['stations'] if s['id'] not in ids]


# ----- Utilities -----
def hours_to_timestr(h):
    if h == 0:
        return "12am"
    elif h < 12:
        return f"{h}am"
    elif h == 12:
        return f"{h}pm"
    else:
        return f"{h-12}pm"


def timediff_to_timestr(t_now, tt):
    h_now = t_now.hour
    hh = tt.hour
    if t_now.day == tt.day:
        # Today
        txt = f"{hours_to_timestr(hh)}"
    else:
        # Tomorrow
        txt = f"{hours_to_timestr(hh)}"
    return txt


# ----- Parsers -----
def parse_areametadata(area_metadata):
    d = {}
    for area in area_metadata: 
        name = area['name']
        x = area['label_location']
        d[name] = [x['latitude'], x['longitude']]
    return d


def parse_forecasts(forecasts):
    d = {}
    for forecast in forecasts:
        name = forecast['area']
        x = forecast['forecast']
        d[name] = x
    return d


def parse_2hr(d):
    area_metadata = d['area_metadata']
    area_metadata = parse_areametadata(area_metadata)

    items = d['items'][0]
    
    try:
        forecasts = items['forecasts']
        forecasts = parse_forecasts(forecasts)
        return area_metadata, forecasts
    except:
        print(f'Error: No "forecasts" key in items={items}')
        return area_metadata, 'no forecast'


def parse_readings(d):
    region_metadata = d['region_metadata']    
    items = d['items'][0]
    return region_metadata, items['readings']


def parse_pm25(d):
    region_metadata, readings = \
        parse_readings(d)
    return region_metadata, readings['pm25_one_hourly']


def parse_psi(d):
    region_metadata, readings = \
        parse_readings(d)
    return region_metadata, readings


def parse_general_forecast(g):
    forecast = emojify(g['forecast'])
    t = g['temperature']
    rh = g['relative_humidity']
    wind = g['wind']
    w_speed = wind['speed']

    txt = f"24hr Forecast: {forecast}"
    txt += f", {t['low']}-{t['high']}°C"
    txt += f", {rh['low']}-{rh['high']}%RH"
    txt += f", {w_speed['low']}-{w_speed['high']} {wind['direction']}"
    return txt


def remove_timezone_colon(d):
    if d[-3:-2] == ':':
        return d[:-3] + d[-2:]
    else:
        return d


def emojify(x):
    x = re.sub('Thundery Showers', '⛈', x)
    x = re.sub('Cloudy', '☁️', x)
    x = re.sub('Fair', '🌤', x)
    x = re.sub('Windy', '💨', x)
    return x


def parse_periods(periods, by_period=True):
    now = datetime.datetime.now(timezone('Singapore'))
    fmt = "%Y-%m-%dT%H:%M:%S%z"
    txt = ""
    central_txt, north_txt, south_txt, east_txt, west_txt = '[Central]', '[North]', '[South]', '[East]', '[West]'
    for i, p in enumerate(periods):
        tt = p['time']
        tts = remove_timezone_colon(tt['start'])
        tte = remove_timezone_colon(tt['end'])
        start = datetime.datetime.strptime(tts, fmt)
        end = datetime.datetime.strptime(tte, fmt)
        start_txt = timediff_to_timestr(now, start) + " - " + \
            timediff_to_timestr(now, end)

        regions = p['regions']
        west = emojify(regions['west'])
        east = emojify(regions['east'])
        central = emojify(regions['central'])
        south = emojify(regions['south'])
        north = emojify(regions['north'])
        if by_period:
            txt += f"{start_txt}: Central - {central}, North - {north}, South - {south}, East - {east}, West - {west}\n"
        else:
            central_txt += f' {central} ({start_txt})'
            north_txt += f' {north} ({start_txt})'
            south_txt += f' {south} ({start_txt})'
            east_txt += f' {east} ({start_txt})'
            west_txt += f' {west} ({start_txt})'
    if by_period:
        return txt.strip()
    else:
        return f'{central_txt}\n{north_txt}\n{south_txt}\n{east_txt}\n{west_txt}'


# ----- Location Library -----
def get_location():
    """
    Returns the latitude and longitude of the
    current location. Where there is none (such as on a
    computer), returns LATITUDE and LONGITUDE
    """
    try:
        import location
        # Pythonista gives no location until updates are started,
        # and it can take a moment to find the first one
        location.start_updates()
        try:
            my_location = location.get_location()
            for _ in range(LOCATION_TRIES):
                if my_location:
                    break
                time.sleep(0.2)
                my_location = location.get_location()
        finally:
            location.stop_updates()
        return [ my_location['latitude'],
                 my_location['longitude'] ]
    except:
        return [ LATITUDE, LONGITUDE ]


def get_nearest_location(x, places):
    """
    Given a location `x`, and a list of locations, `places`,
    returns the list index corresponding to the minimum distance,
    and the minimum distance.
    """
    min_dist, min_i = 1e10, 0
    for i, place in enumerate(places):
        name = place['name']
        label_location = place['label_location']
        latitude = float(label_location['latitude'])
        longitude = float(label_location['longitude'])
        r2 = (x[0] - latitude)**2 + (x[1] - longitude)**2
        if r2 < min_dist:
            min_dist = r2
            min_i = i
    return places[min_i], math.sqrt(min_dist)


# ----- Forecasts -----
def now_cast():
    d = d_query('2hr')
    # print(d['items'][0])
    if len(d['items'][0]) == 0:
        print(f'2 hour query returns: {d}')
        return 'Now: no forecast'
    
    area_metadata, forecasts = parse_2hr(d)
    x = [ float(LATITUDE),
          float(LONGITUDE) ]
    
    place, dist = get_nearest_location(x, d['area_metadata'])
    x = place['label_location']
    name = place['name']
    nowcast = emojify(forecasts[name])
    txt = f"Now: {nowcast} at {name}"
    return txt


def forecast_24hr():
    d = d_query('24hr')
    status = d['api_info']['status']
    items = d['items'][0]
    general = items['general']
    periods = items['periods']
    txt = parse_general_forecast(general)
    txt += "\n" + parse_periods(periods, by_period=False)
    return txt


def forecast_pm25():
    d = d_query('pm25')
    region_metadata, pm25 = parse_pm25(d)
    x = get_location()
    place, dist = get_nearest_location(x, region_metadata)
    name = place['name']
    x = place['label_location']
    txt = f"PM2.5: {pm25[name]} (location = {name})"
    return txt


def forecast_psi():
    d = d_query('psi')
    region_metadata, readings = parse_psi(d)
    x = get_location()
    place, dist = get_nearest_location(x, region_metadata)
    name = place['name']
    x = place['label_location']
    
    pm10_twenty_four_hourly = readings['pm10_twenty_four_hourly']
    pm25_twenty_four_hourly = readings['pm25_twenty_four_hourly']
    psi_twenty_four_hourly = readings['psi_twenty_four_hourly']
    txt = f"PSI 24hr: {psi_twenty_four_hourly[name]} (PSI)"
    txt += f", {pm25_twenty_four_hourly[name]} (PM2.5)"
    txt += f", {pm10_twenty_four_hourly[name]} (PM10)"
    return txt


def forecast_psi_all():
    d = d_query('psi')
    region_metadata, readings = parse_psi(d)
    x = get_location()
    place, dist = get_nearest_location(x, region_metadata)
    name = place['name']
    x = place['label_location'] 

    o3_sub_index = readings['o3_sub_index']
    pm10_twenty_four_hourly = readings['pm10_twenty_four_hourly']
    pm10_sub_index = readings['pm10_sub_index']
    co_sub_index = readings['co_sub_index']
    pm25_twenty_four_hourly = readings['pm25_twenty_four_hourly']
    so2_sub_index = readings['so2_sub_index']
    co_eight_hour_max = readings['co_eight_hour_max']
    no2_one_hour_max = readings['no2_one_hour_max']
    so2_twenty_four_hourly = readings['so2_twenty_four_hourly']
    pm25_sub_index = readings['pm25_sub_index']
    psi_twenty_four_hourly = readings['psi_twenty_four_hourly']
    o3_eight_hour_max = readings['o3_eight_hour_max']
    txt = f"PSI: {psi_twenty_four_hourly[name]} (24hr)"
    txt += f", PM2.5: {pm25_twenty_four_hourly[name]} (24hr) {pm25_sub_index[name]} (sub-index)"
    txt += f", PM10: {pm10_twenty_four_hourly[name]} (24hr) {pm10_sub_index[name]} (sub-index)"
    txt += f", SO2: {so2_twenty_four_hourly[name]} (24hr) {so2_sub_index[name]} (sub-index)"
    txt += f", O3: {o3_sub_index[name]} (sub-index) {o3_eight_hour_max[name]} (8hr max)"
    txt += f", NO2: {no2_one_hour_max[name]} (1 hr max)"
    txt += f", CO: {co_sub_index[name]} (sub-index) {co_eight_hour_max[name]} (8 hr max)"
    return txt


# ----- Main -----
def main(args):
    if args.key == '2hr':
        txt = now_cast()
    elif args.key == '24hr':
        txt = forecast_24hr()
    elif args.key == 'pm25':
        txt = forecast_pm25()
    elif args.key == 'psi':
        txt = forecast_psi()
    else:
        d = d_query(args.key)
        d_pprint(d)
    print(txt)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument('--key')
    parser.add_argument('--lat', type=float,
                        help=f"Latitude (default: the phone's location, or {DEFAULT_LATITUDE})")
    parser.add_argument('--lon', type=float,
                        help=f"Longitude (default: the phone's location, or {DEFAULT_LONGITUDE})")
    args = parser.parse_args()

    LATITUDE = DEFAULT_LATITUDE if args.lat is None else args.lat
    LONGITUDE = DEFAULT_LONGITUDE if args.lon is None else args.lon
    if args.lat is None and args.lon is None:
        LATITUDE, LONGITUDE = get_location()

    weather_txt = now_cast()
    weather_txt += '\n' + forecast_24hr()

    try:
        v = ui.load_view()
        v['label1'].text = weather_txt
        v.present('sheet')

        import appex
        appex.set_widget_view(v)
    except:
        print(weather_txt)
