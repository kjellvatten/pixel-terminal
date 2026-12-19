import unittest

from fetch_el import net_flows


def row(a, b, mw, t="2026-12-13T00:00:00"):
    return {"from_bidding_zone": a, "to_bidding_zone": b, "power": mw, "start_time_sweden": t}


class NetFlowsTest(unittest.TestCase):
    def test_swedish_zone_first_and_directions_net_out(self):
        f = net_flows([row("SE3", "NO1", 500), row("NO1", "SE3", 200), row("FI", "SE1", 300), row("SE4", "SE3", 100)])
        self.assertEqual(f, {"SE3-NO1": {"2026-12-13T00:00:00": 300.0}, "SE1-FI": {"2026-12-13T00:00:00": -300.0},
                             "SE3-SE4": {"2026-12-13T00:00:00": -100.0}})

    def test_null_power_counts_as_zero(self):
        self.assertEqual(net_flows([row("SE4", "DE-LU", None)]), {"SE4-DE-LU": {"2026-12-13T00:00:00": 0.0}})


if __name__ == "__main__":
    unittest.main()
