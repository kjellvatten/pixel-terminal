import unittest
from unittest import mock

from datetime import date, datetime, timezone

from fetch_el import cbpf_borders, europe, hourly, last_full_day, net_flows

T = datetime(2026, 12, 12, 23, tzinfo=timezone.utc)


def row(a, b, mw, t="2026-12-12T23:00:00"):
    return {"from_bidding_zone": a, "to_bidding_zone": b, "power": mw, "start_time_utc": t}


class NetFlowsTest(unittest.TestCase):
    def test_swedish_zone_first_and_directions_net_out(self):
        f = net_flows([row("SE3", "NO1", 500), row("NO1", "SE3", 200), row("FI", "SE1", 300), row("SE4", "SE3", 100)])
        self.assertEqual(f, {"SE3-NO1": {T: 300.0}, "SE1-FI": {T: -300.0}, "SE3-SE4": {T: -100.0}})

    def test_null_power_counts_as_zero(self):
        self.assertEqual(net_flows([row("SE4", "DE-LU", None)]), {"SE4-DE-LU": {T: 0.0}})

    def test_repeated_autumn_hour_stays_two_slots(self):
        # 25 Oct 2026: 02:00 Swedish time happens twice, at 00:00 and 01:00 UTC
        f = net_flows([row("SE3", "NO1", 100, "2026-10-25T00:00:00Z"), row("SE3", "NO1", 100, "2026-10-25T01:00:00+00:00")])
        self.assertEqual(len(f["SE3-NO1"]), 2)

    def test_partial_newest_day_is_skipped(self):
        self.assertEqual(last_full_day("2026-12-19T13:45:00"), date(2026, 12, 18))
        self.assertEqual(last_full_day("2026-12-18T23:45:00"), date(2026, 12, 18))


class EuropeTest(unittest.TestCase):
    def test_hourly_averages_quarters_and_skips_nulls(self):
        self.assertEqual(hourly([1, 3, None, 4] + [0] * 92)[:2], [8 / 3, 0])
        self.assertEqual(len(hourly([1] * 100)), 25)  # autumn day: 25 hours

    def test_cbpf_sign_and_one_side_per_border(self):
        b = cbpf_borders("de", {"countries": [{"name": "France", "data": [0.5] * 24}, {"name": "Atlantis", "data": [1] * 24}]}, {})
        self.assertEqual(b, {"DE-FR": [-500.0] * 24})  # positive cbpf = import into Germany = flow FR -> DE
        cbpf_borders("fr", {"countries": [{"name": "Germany", "data": [-0.5] * 24}]}, b)
        self.assertEqual(list(b), ["DE-FR"])

    def test_live_copy_of_same_day_is_reused(self):
        prev = {"date": "2026-12-18", "borders": {"DE-FR": [1]}}
        self.assertIs(europe(date(2026, 12, 18), prev), prev)

    def test_partial_day_is_marked_and_fetched_again(self):
        def get(url):
            if "country=fr" in url:
                raise OSError("429")
            return {"countries": [{"name": "Sweden", "data": [0.1] * 24}]}
        prev = {"date": "2026-12-18", "borders": {"DE-SE": [1]}, "partial": True}
        with mock.patch("fetch_el.get", get), mock.patch("fetch_el.time.sleep"):
            got = europe(date(2026, 12, 18), prev)
        self.assertIsNot(got, prev)
        self.assertTrue(got["partial"])
        self.assertIn("DE-SE", got["borders"])


if __name__ == "__main__":
    unittest.main()
