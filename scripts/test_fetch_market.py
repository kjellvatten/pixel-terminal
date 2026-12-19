import unittest

from fetch_market import build, rows_of, spark, yahoo_symbol


class MarketTest(unittest.TestCase):
    def test_rows_found_anywhere(self):
        resp = {"data": {"instrumentListing": {"rows": [{"symbol": "VOLV B", "fullName": "AB Volvo ser. B"}]}}}
        self.assertEqual(rows_of(resp)[0]["symbol"], "VOLV B")
        self.assertEqual(rows_of({"data": None}), [])

    def test_yahoo_symbol(self):
        self.assertEqual(yahoo_symbol("VOLV B", ".ST"), "VOLV-B.ST")
        self.assertEqual(yahoo_symbol("NDA SE", ".ST"), "NDA-SE.ST")

    def test_spark_flat_and_nested(self):
        flat = {"A.ST": {"timestamp": [1, 2, 3], "close": [1.0, None, 2.0], "chartPreviousClose": 0.5}}
        self.assertEqual(spark(flat), {"A.ST": ([1, 3], [1.0, 2.0], 0.5)})
        nested = {"spark": {"result": [{"symbol": "A.ST", "response": [
            {"meta": {"chartPreviousClose": 0.5}, "timestamp": [1, 3], "indicators": {"quote": [{"close": [1.0, 2.0]}]}}]}]}}
        self.assertEqual(spark(nested), {"A.ST": ([1, 3], [1.0, 2.0], 0.5)})

    def test_build(self):
        info = {"n": "VOLVO", "currency": "SEK"}
        q = build(info, ([1, 2], [10.0, 11.0], 9.0), ([5, 6], [8.0, 9.0], None))
        self.assertEqual((q["price"], q["prev"], q["kind"], q["n"]), (11.0, 9.0, "stock", "VOLVO"))
        self.assertEqual(build(info, None, ([5, 6], [8.0, 9.0], None))["prev"], 8.0)
        self.assertIsNone(build(info, None, None))


if __name__ == "__main__":
    unittest.main()
