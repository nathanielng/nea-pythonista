# NEA APIs from data.gov.sg

## 1. Requirements

- `curl` command (`sudo apt-get install curl` or `yum install curl`)
- `http` command (`pip install httpie`)

## 2. NEA API list

All of the feeds are under `https://api-open.data.gov.sg/v2/real-time/api/`.

Key in `lib_nea.py` | Feed | Older address (`https://api.data.gov.sg/v1/environment/`)
-------|---------------------------|---------------------------
`2hr`  | [`two-hr-forecast`](https://data.gov.sg/datasets/d_3f9e064e25005b0e42969944ccaf2e7a/view) | `2-hour-weather-forecast`
`24hr` | [`twenty-four-hr-forecast`](https://data.gov.sg/datasets/d_ce2eb1e307bda31993c533285834ef2b/view) | `24-hour-weather-forecast`
`4d`   | [`four-day-outlook`](https://data.gov.sg/datasets/d_f131f6e343bf8168e4057a04c4326a0a/view) | `4-day-weather-forecast`
`temp` | [`air-temperature`](https://data.gov.sg/datasets/d_66b77726bbae1b33f218db60ff5861f0/view) | `air-temperature`
`psi`  | [`psi`](https://data.gov.sg/datasets/d_fe37906a0182569d891506e815e819b7/view) | `psi`
`pm25` | [`pm25`](https://guide.data.gov.sg/developer-guide/real-time-apis) | `pm25`
`uv`   | [`uv`](https://data.gov.sg/datasets/d_1b676cd174a9af4704fdb3f9aa58ff5e/view) | `uv-index`

```bash
curl -X GET "https://api-open.data.gov.sg/v2/real-time/api/two-hr-forecast" -H "accept: application/json"
http https://api-open.data.gov.sg/v2/real-time/api/two-hr-forecast
```

## 3. Requests

- `date` (optional): `YYYY-MM-DD` for every reading on that day, or `YYYY-MM-DDTHH:MM:SS` for the latest reading
  at that time, both in Singapore time. The older feeds used `date_time` for the second form.
- `paginationToken` (optional): a day's readings can come in several pages. Each reply holds the token for the next page.
- `x-api-key` header (optional): an API key, for higher rate limits.

Rate limits without a key are 6 requests every 10 seconds. A request over the limit returns status code 429.

## 4. Replies

Replies have the form `{"code": ..., "errorMsg": ..., "data": {...}}`. These are the differences within `data`,
which `d_query()` converts back to the older names:

Feed | Newer format | Older format
-----|--------------|-------------
All  | `updatedTimestamp` (`update_timestamp` for the 2-hour forecast) | `update_timestamp`
All  | Timestamps may be in UTC, e.g. `2024-07-16T16:30:00.000Z` | Singapore time, e.g. `2024-07-17T00:30:00+08:00`
24-hour | `records`, `general.validPeriod`, `general.relativeHumidity`, `periods[].timePeriod` | `items`, `valid_period`, `general.relative_humidity`, `periods[].time`
24-hour | Forecasts are `{"code": "FA", "text": "Fair"}` | `"Fair"`
4-day | `records`, `relativeHumidity`, `forecast.summary` | `items`, `relative_humidity`, `forecast`
Air temperature | `stations`, `readings[].data[].stationId`, `readingType`, `readingUnit` | `metadata.stations`, `items[].readings[].station_id`, `metadata.reading_type`, `metadata.reading_unit`
PSI, PM2.5 | `regionMetadata`, `labelLocation` | `region_metadata`, `label_location`
UV | `records`, `index[].hour` | `items`, `index[].timestamp`
