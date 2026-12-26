"""
Tests for src/lib_nea.py. No test uses the network: every request is
answered from tests/fixtures, whose layouts follow the API
specifications published on data.gov.sg.

Run from the top folder of the repository with: python -m unittest discover tests
"""
import contextlib
import copy
import io
import json
import os
import runpy
import sys
import types
import unittest

from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

import lib_nea


def load(key):
    with open(os.path.join(HERE, 'fixtures', f'{key}.json'), encoding='utf-8') as f:
        return json.load(f)


class Reply:
    def __init__(self, body, status_code=200):
        self.text = body if isinstance(body, str) else json.dumps(body)
        self.status_code = status_code


def fake_get(url, **kwargs):
    for key, value in lib_nea.urls.items():
        if value == url:
            return Reply(load(key))
    raise AssertionError(f'Unexpected address: {url}')


NOT_FOUND = Reply({'code': 17, 'name': 'REAL_TIME_API_DATA_NOT_FOUND',
                   'data': None, 'errorMsg': 'Data not found'}, 404)
LIMITED = Reply({'code': 24, 'data': None, 'errorMsg': 'Rate limit exceeded'}, 429)


class OfflineTest(unittest.TestCase):
    def setUp(self):
        self.get = self.patch(mock.patch.object(lib_nea.requests, 'get', side_effect=fake_get))
        self.sleep = self.patch(mock.patch.object(lib_nea.time, 'sleep'))
        self.patch(mock.patch.object(lib_nea, 'LATITUDE', 1.38))
        self.patch(mock.patch.object(lib_nea, 'LONGITUDE', 103.84))
        self.patch(mock.patch.dict(os.environ))
        os.environ.pop('DATA_GOV_SG_API_KEY', None)

    def patch(self, patcher):
        started = patcher.start()
        self.addCleanup(patcher.stop)
        return started


class TestTimestamps(unittest.TestCase):
    def test_utc_becomes_singapore_time(self):
        self.assertEqual(lib_nea.to_sgt('2024-07-16T16:30:00.000Z'), '2024-07-17T00:30:00+08:00')

    def test_singapore_time_is_unchanged(self):
        self.assertEqual(lib_nea.to_sgt('2024-07-17T00:30:00+08:00'), '2024-07-17T00:30:00+08:00')

    def test_missing_timestamp(self):
        self.assertIsNone(lib_nea.to_sgt(None))


class TestLayouts(OfflineTest):
    """d_query() still returns the layout of the older v1 API"""

    def test_all_feeds_use_the_newer_address(self):
        for key in ['2hr', '24hr', '4d', 'temp', 'psi', 'pm25', 'uv']:
            with self.subTest(key=key):
                d = lib_nea.d_query(key)
                self.assertEqual(d['api_info']['status'], 'healthy')
                self.assertEqual(len(d['items']), 1)
                url = self.get.call_args.args[0]
                self.assertTrue(url.startswith('https://api-open.data.gov.sg/v2/real-time/api/'))

    def test_2hr(self):
        d = lib_nea.d_query('2hr')
        self.assertEqual(d['items'][0]['valid_period'],
                         {'start': '2024-07-17T00:30:00+08:00', 'end': '2024-07-17T02:30:00+08:00'})
        areas, forecasts = lib_nea.parse_2hr(d)
        self.assertEqual(areas['Bedok'], [1.321, 103.924])
        self.assertEqual(forecasts, {'Ang Mo Kio': 'Fair', 'Bedok': 'Thundery Showers'})

    def test_24hr(self):
        item = lib_nea.d_query('24hr')['items'][0]
        self.assertEqual(item['general']['forecast'], 'Fair')
        self.assertEqual(item['general']['relative_humidity']['high'], 90)
        self.assertEqual(item['periods'][0]['regions']['east'], 'Thundery Showers')
        self.assertEqual(item['periods'][0]['time'],
                         {'start': '2024-07-16T00:00:00+08:00', 'end': '2024-07-16T06:00:00+08:00'})

    def test_4d(self):
        forecast = lib_nea.d_query('4d')['items'][0]['forecasts'][0]
        self.assertEqual(forecast['date'], '2024-07-18')
        self.assertEqual(forecast['forecast'], 'Fair and occasionally windy')
        self.assertEqual(forecast['relative_humidity']['low'], 50)

    def test_temp(self):
        d = lib_nea.d_query('temp')
        self.assertEqual(d['metadata']['stations'][0], {
            'id': 'S108', 'device_id': 'S108', 'name': 'Marina Gardens Drive',
            'location': {'latitude': 1.2799, 'longitude': 103.8703}})
        self.assertEqual(d['items'][0]['readings'], [{'station_id': 'S108', 'value': 29}])

    def test_temp_accepts_either_name_for_coordinates(self):
        data = load('temp')['data']
        expected = lib_nea.to_v1('temp', copy.deepcopy(data))
        for station in data['stations']:
            station['location'] = station.pop('labelLocation')
        self.assertEqual(lib_nea.to_v1('temp', data), expected)

    def test_region_names_match_the_readings(self):
        data = load('psi')['data']
        for region in data['regionMetadata']:
            region['name'] = region['name'].capitalize()
        d = lib_nea.to_v1('psi', data)
        names = {region['name'] for region in d['region_metadata']}
        self.assertEqual(names, set(d['items'][0]['readings']['psi_twenty_four_hourly']))

    def test_uv(self):
        index = lib_nea.d_query('uv')['items'][0]['index']
        self.assertEqual(index[0], {'value': 1, 'timestamp': '2024-07-17T19:00:00+08:00'})


class TestForecastText(OfflineTest):
    def test_now_cast(self):
        self.assertEqual(lib_nea.now_cast(), 'Now: 🌤 at Ang Mo Kio')

    def test_now_cast_without_a_forecast(self):
        reply = load('2hr')
        reply['data']['items'] = []
        self.get.side_effect = [Reply(reply)]
        self.assertEqual(lib_nea.now_cast(), 'Now: no forecast')

    def test_forecast_24hr(self):
        self.assertEqual(lib_nea.forecast_24hr(), '\n'.join([
            '24hr Forecast: 🌤, 26-36°C, 55-90%RH, 15-30 SSE',
            '[Central] 🌤 (12am - 6am)',
            '[North] 🌤 (12am - 6am)',
            '[South] ☁️ (12am - 6am)',
            '[East] ⛈ (12am - 6am)',
            '[West] 🌤 (12am - 6am)']))

    def test_forecast_pm25(self):
        self.assertEqual(lib_nea.forecast_pm25(), 'PM2.5: 13 (location = central)')

    def test_forecast_psi(self):
        self.assertEqual(lib_nea.forecast_psi(), 'PSI 24hr: 92 (PSI), 112 (PM2.5), 122 (PM10)')

    def test_forecast_psi_all(self):
        self.assertTrue(lib_nea.forecast_psi_all().startswith('PSI: 92 (24hr), PM2.5: 112 (24hr)'))


class TestRequests(OfflineTest):
    def test_no_api_key(self):
        lib_nea.d_query('uv')
        self.assertEqual(self.get.call_args.kwargs['headers'], {})

    def test_api_key_from_environment(self):
        os.environ['DATA_GOV_SG_API_KEY'] = 'test-key'
        lib_nea.d_query('uv')
        self.assertEqual(self.get.call_args.kwargs['headers'], {'x-api-key': 'test-key'})

    def test_t_query_returns_the_raw_reply(self):
        self.assertEqual(json.loads(lib_nea.t_query('uv')), load('uv'))

    def test_error_reply(self):
        self.get.side_effect = [LIMITED]
        with self.assertRaises(lib_nea.NEAError) as caught:
            lib_nea.d_query('uv')
        self.assertEqual(caught.exception.status, 429)
        self.sleep.assert_not_called()

    def test_reply_that_is_not_json(self):
        self.get.side_effect = [Reply('<html>Bad gateway</html>', 502)]
        with self.assertRaises(lib_nea.NEAError):
            lib_nea.d_query('uv')

    def test_date_without_data(self):
        self.get.side_effect = [NOT_FOUND]
        self.assertEqual(lib_nea.d_query('2hr', date='2014-01-01')['items'], [{}])

    def test_unknown_address_is_an_error(self):
        self.get.side_effect = [Reply({'code': 28, 'data': None, 'errorMsg': 'Route not found'}, 404)]
        with self.assertRaises(lib_nea.NEAError):
            lib_nea.d_query('2hr')

    def test_date_with_several_pages_and_a_rate_limit(self):
        first, second = load('temp'), load('temp')
        first['data']['paginationToken'] = 'page-2'
        second['data']['stations'][0]['id'] = 'S109'
        second['data']['readings'][0]['data'][0] = {'stationId': 'S109', 'value': 31}
        self.get.side_effect = [Reply(first), LIMITED, Reply(second)]

        d = lib_nea.d_query('temp', date='2024-07-16')

        self.assertEqual([x['readings'][0]['value'] for x in d['items']], [29, 31])
        self.assertEqual([s['id'] for s in d['metadata']['stations']], ['S108', 'S109'])
        self.assertEqual(self.get.call_args.kwargs['params'],
                         {'date': '2024-07-16', 'paginationToken': 'page-2'})
        self.sleep.assert_called_once_with(lib_nea.RATE_LIMIT_WAIT)


class TestLocation(OfflineTest):
    ANG_MO_KIO = {'latitude': 1.375, 'longitude': 103.839}
    BEDOK = {'latitude': 1.321, 'longitude': 103.924}

    # Bedok is the nearest area in the fixture to the default location
    AT_DEFAULT = 'Now: ⛈ at Bedok'
    AT_ANG_MO_KIO = 'Now: 🌤 at Ang Mo Kio'

    def phone(self, *replies):
        """Stands in for Pythonista's location module"""
        location = types.ModuleType('location')
        location.start_updates = mock.Mock()
        location.stop_updates = mock.Mock()
        location.get_location = mock.Mock(side_effect=replies)
        self.patch(mock.patch.dict(sys.modules, {'location': location}))
        return location

    def run_script(self, *args):
        """Runs lib_nea.py as a script, and returns the first line that it prints"""
        output = io.StringIO()
        with mock.patch.object(sys, 'argv', ['lib_nea.py', *args]), contextlib.redirect_stdout(output):
            runpy.run_path(lib_nea.__file__, run_name='__main__')
        return output.getvalue().splitlines()[0]

    def test_script_uses_the_phone_location(self):
        location = self.phone(self.ANG_MO_KIO)
        self.assertEqual(self.run_script(), self.AT_ANG_MO_KIO)
        location.start_updates.assert_called_once()
        location.stop_updates.assert_called_once()

    def test_script_waits_for_the_first_location(self):
        self.phone(None, None, self.ANG_MO_KIO)
        self.assertEqual(self.run_script(), self.AT_ANG_MO_KIO)

    def test_script_uses_the_default_if_the_phone_gives_no_location(self):
        location = self.phone(*[None] * 50)
        self.assertEqual(self.run_script(), self.AT_DEFAULT)
        location.stop_updates.assert_called_once()

    def test_script_uses_the_default_on_a_computer(self):
        self.assertEqual(self.run_script(), self.AT_DEFAULT)

    def test_lat_and_lon_win_over_the_phone_location(self):
        location = self.phone(self.BEDOK)
        self.assertEqual(self.run_script('--lat', '1.38', '--lon', '103.84'), self.AT_ANG_MO_KIO)
        location.get_location.assert_not_called()

    def test_lat_and_lon_without_a_phone(self):
        self.assertEqual(self.run_script('--lat', '1.38', '--lon', '103.84'), self.AT_ANG_MO_KIO)


if __name__ == '__main__':
    unittest.main()
