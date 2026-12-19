import unittest
from unittest import mock

import fetch
from fetch import build, member, series


def resp(ts, closes, **meta):
    return {"chart": {"result": [{"meta": meta, "timestamp": ts, "indicators": {"quote": [{"close": closes}]}}]}}


class BuildTest(unittest.TestCase):
    def test_drops_null_closes_and_reads_meta(self):
        day = resp([1, 2, 3], [10.0, None, 11.0], currency="USD", regularMarketPrice=11.5, chartPreviousClose=10.5)
        year = resp([100, 200], [9.0, 10.5])
        q = build({"s": "AAPL", "n": "APPLE"}, "stock", day, year)
        self.assertEqual(q["d1"], {"t": [1, 3], "c": [10.0, 11.0]})
        self.assertEqual((q["price"], q["prev"], q["currency"], q["n"], q["kind"]), (11.5, 10.5, "USD", "APPLE", "stock"))
        self.assertNotIn("s", q)

    def test_falls_back_to_series_when_meta_missing(self):
        q = build({"s": "X"}, "fx", resp([], []), resp([1, 2, 3], [1.0, 2.0, 3.0]))
        self.assertEqual((q["price"], q["prev"]), (3.0, 2.0))

    def test_empty_raises(self):
        with self.assertRaises(ValueError):
            build({"s": "X"}, "fx", resp([], []), resp([], []))

    def test_member_reads_meta(self):
        m = member(resp([1], [5.0], shortName="Apple Inc.", currency="USD", regularMarketPrice=6.0, chartPreviousClose=5.5))
        self.assertEqual(m, {"n": "Apple Inc.", "currency": "USD", "price": 6.0, "prev": 5.5})

    def test_nasdaq_year_in_chart_shape(self):
        cp = {"data": {"CP": [{"x": 100, "y": 1731.45}, {"x": 200, "y": None}, {"x": 300, "y": 1741.77}]}}
        with mock.patch.object(fetch, "get_json", return_value=cp):
            _, t, c = series(fetch.nasdaq_year("IX14340"))
        self.assertEqual((t, c), ([100, 300], [1731.45, 1741.77]))


if __name__ == "__main__":
    unittest.main()
