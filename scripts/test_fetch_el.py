import unittest

from datetime import date, datetime, timezone

from fetch_el import last_full_day, net_flows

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


if __name__ == "__main__":
    unittest.main()
