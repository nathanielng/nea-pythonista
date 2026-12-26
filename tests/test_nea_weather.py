"""
Tests for src/nea_weather.py, without the network
"""
import contextlib
import datetime
import io
import os
import sys
import tempfile
import unittest

from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from test_lib_nea import LIMITED, NOT_FOUND, OfflineTest

try:
    import pandas as pd
except ImportError:
    pd = None


@unittest.skipIf(pd is None, 'pandas is not installed')
class TestNeaWeather(OfflineTest):
    def setUp(self):
        super().setUp()
        # nea_weather creates and uses a 'data' folder in the current folder
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(folder.name)
        os.mkdir('data')

        import nea_weather
        self.nw = nea_weather
        self.patch(mock.patch.object(nea_weather.time, 'sleep'))
        output = contextlib.redirect_stdout(io.StringIO())
        output.__enter__()
        self.addCleanup(output.__exit__, None, None, None)

    def test_date_and_date_time(self):
        self.nw.get_forecast_json(date='2024-07-16')
        self.assertEqual(self.get.call_args.kwargs['params'], {'date': '2024-07-16'})
        self.nw.get_forecast_json(date_time='2024-07-16T08:00:00')
        self.assertEqual(self.get.call_args.kwargs['params'], {'date': '2024-07-16T08:00:00'})
        self.nw.get_temperature_json()
        self.assertEqual(self.get.call_args.kwargs['params'], {})

    def test_failed_request(self):
        self.get.side_effect = None
        self.get.return_value = LIMITED
        self.assertIsNone(self.nw.get_forecast_json())
        self.assertEqual(self.nw.get_temperature_json(), LIMITED.text)

    def test_area_metadata_csv(self):
        self.nw.create_area_metadata_csv()
        df = pd.read_csv('area_metadata.csv', index_col=0)
        self.assertEqual(list(df['name']), ['Ang Mo Kio', 'Bedok'])

    def test_download_then_parse(self):
        dates = datetime.datetime(2024, 7, 16), datetime.datetime(2024, 7, 18)
        reply = self.get.side_effect

        def first_date_has_no_data(url, **kwargs):
            if kwargs['params']['date'] == '2024-07-16':
                return NOT_FOUND
            return reply(url, **kwargs)

        self.get.side_effect = first_date_has_no_data
        self.nw.get_forecasts(*dates)
        df = self.nw.parse_forecasts('forecasts.csv', *dates)
        self.assertEqual(list(df['Bedok']), ['Thundery Showers'])
        self.assertEqual(list(df['validity_start']), ['2024-07-17T00:30:00+08:00'])
        self.assertTrue(os.path.isfile('forecasts.csv'))


if __name__ == '__main__':
    unittest.main()
