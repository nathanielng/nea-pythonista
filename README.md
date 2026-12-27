# nea-pythonista

This is a library for access to weather information from the NEA (National Environment Agency of Singapore).
While it will work as a standalone library, the intention of this library is primarily aimed towards
use in the [Pythonista](http://www.omz-software.com/pythonista/) iOS app.

## Files

- `src/lib_nea.py` - the library. It can be copied to Pythonista on its own.
- `src/nea_weather.py` - downloads past 2-hour forecasts and saves them to a CSV file. Needs `lib_nea.py` in the same folder.
- `docs/NEA-APIs.md` - the data feeds, and how their format differs from the older ones.

## Setup

The code runs on Python 3.10 (the version in Pythonista 3.4) and later.
In Pythonista, copy `lib_nea.py` to the app. On a computer:

```bash
uv venv ~/.venv
source ~/.venv/bin/activate
uv pip install requests pytz pandas python-dotenv
```

`pandas` is only needed by `nea_weather.py`. `python-dotenv` is optional.

### API key (optional)

The feeds work without a key. A key from [data.gov.sg](https://data.gov.sg) allows
[more requests](https://guide.data.gov.sg/developer-guide/api-overview/api-rate-limits).
To use one, set the environment variable `DATA_GOV_SG_API_KEY`, or add it to a `.env` file
(this needs `python-dotenv`):

```
DATA_GOV_SG_API_KEY=your-key
```

## Usage

```bash
python src/lib_nea.py
python src/lib_nea.py --lat 1.290270 --lon 103.851959
python src/nea_weather.py --start 2024-01-01 --end 2024-01-07 --get_forecasts
python src/nea_weather.py --start 2024-01-01 --end 2024-01-07 --parse_forecasts
```

In Pythonista, `lib_nea.py` uses the phone's location. `--lat` and `--lon` take priority over it.
If there is neither, it uses 1.290270, 103.851959.

```python
import lib_nea

lib_nea.LATITUDE, lib_nea.LONGITUDE = 1.290270, 103.851959

print(lib_nea.now_cast())        # 2-hour forecast for the nearest area
print(lib_nea.forecast_24hr())
print(lib_nea.forecast_psi())
print(lib_nea.forecast_pm25())

d = lib_nea.d_query('uv')                       # latest readings
d = lib_nea.d_query('temp', date='2024-07-16')  # every reading for one day
```

The keys for `d_query()` are `2hr`, `24hr`, `4d`, `temp`, `psi`, `pm25` and `uv`.
It raises `lib_nea.NEAError` if data.gov.sg returns an error.

## NEA API

The raw data returned from the NEA API can be viewed as follows:

```bash
curl -s https://api-open.data.gov.sg/v2/real-time/api/two-hr-forecast | jq "."
curl -s https://api-open.data.gov.sg/v2/real-time/api/twenty-four-hr-forecast | jq "."
curl -s https://api-open.data.gov.sg/v2/real-time/api/four-day-outlook | jq "."
curl -s https://api-open.data.gov.sg/v2/real-time/api/air-temperature | jq "."
curl -s https://api-open.data.gov.sg/v2/real-time/api/psi | jq "."
curl -s https://api-open.data.gov.sg/v2/real-time/api/pm25 | jq "."
curl -s https://api-open.data.gov.sg/v2/real-time/api/uv | jq "."
```

`d_query()` returns this data in the layout of the older v1 API, so code written for the older feeds
keeps working. `t_query()` returns the raw text shown by the commands above.

## Tests

The tests do not use the network:

```bash
python -m unittest discover tests
```

## History

- The project was initially coded by hand, mostly the Python CLI part.
- A UI layer was then added using Kiro CLI, completed on 28 Dec 2025.
- In Dec 2026, an end-to-end review was carried out with Claude Opus 5.6.
