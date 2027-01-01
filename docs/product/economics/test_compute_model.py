import subprocess
import sys
import tempfile
import unittest
from decimal import Decimal as D
from pathlib import Path

from compute_model import (
    HERE,
    b2_transfer,
    break_even_rows,
    channels,
    email_bill,
    family_usage,
    load_inputs,
    monthly_financials,
    offer_rows,
    r2_cost,
    scenario_settings,
    transcode_bill,
    validate_inputs,
    vendor_bill,
    weighted_usage,
)


class CostModelTests(unittest.TestCase):
    def setUp(self):
        self.config = load_inputs(HERE / "unit-economics-inputs.json")

    def case(self, name, cohort, count):
        settings = scenario_settings(self.config, name)
        usage = weighted_usage(self.config, settings, cohort)
        pooled = {key: value * count for key, value in usage.items()}
        return pooled, vendor_bill(self.config, settings, pooled, count)

    def test_r2_rounds_at_account_level_before_free_allowance(self):
        rates = self.config["hot_cloudflare_r2"]
        self.assertEqual(r2_cost(rates, D("10"), 1_000_000, 10_000_000, D("45")), (0, 0, 0))
        self.assertEqual(
            r2_cost(rates, D("10.000001"), 1_000_001, 10_000_001, D("45")),
            (D("0.0185"), D("4.86"), 0),
        )

    def test_b2_egress_is_based_on_average_stored_data(self):
        rates = self.config["backup_backblaze_b2"]
        self.assertEqual(b2_transfer(rates, 50, 500), D("3.50"))
        self.assertEqual(b2_transfer(rates, 100, 299), 0)

    def test_email_daily_capacity_and_whole_overage_blocks(self):
        rates = self.config["resend"]
        self.assertEqual(email_bill(rates, "auto", 3_000, 100), (0, "free"))
        self.assertEqual(email_bill(rates, "auto", 2_000, 101), (20, "pro"))
        self.assertEqual(email_bill(rates, "free", 2_000, 101), (0, "free_capacity_exceeded"))
        self.assertEqual(email_bill(rates, "pro", 50_001, 200), (D("20.90"), "pro"))
        self.assertEqual(email_bill(rates, "pro", 51_001, 200), (D("21.80"), "pro"))

    def test_actual_invoice_meters_and_contribution(self):
        usage, bill = self.case("base", "mixed", 1000)
        self.assertEqual(usage["approved_gb"], D("6336"))
        self.assertEqual(usage["delivery_gb"], D("17724.375"))
        self.assertEqual(round(bill["vendor_total_usd"], 4), D("186.1530"))
        price = self.config["family_monthly_price_hypothesis"]
        fees = channels(self.config, recurring=True)
        hourly = self.config["usage_assumptions"]["support_loaded_hourly_usd"]
        result = monthly_financials(price, 1000, usage, bill["vendor_total_usd"], *fees["web"], hourly)
        self.assertEqual(result["payment_usd"], D("659.64"))
        self.assertEqual(round(result["contribution_usd"], 2), D("8427.96"))
        self.assertEqual(round(result["additional_support_minutes_per_family_at_zero_contribution"], 2), D("16.86"))
        self.config["app_store_commission_sensitivities"]["app_15pct"] = D("0.25")
        fee = channels(self.config, recurring=True)["app_15pct"]
        result = monthly_financials(price, 1000, usage, bill["vendor_total_usd"], *fee, hourly)
        self.assertEqual(result["payment_usd"], D("2497.50"))

    def test_origin_changes_recovery_placement_and_metered_media(self):
        _, b2 = self.case("b2_origin", "light", 1_000)
        self.assertEqual(b2["recovery_provider"], "r2")
        self.assertGreater(b2["media_delivery_usd"], 0)
        self.assertEqual(b2["b2_replication_egress_gb"], D("247.5"))
        self.assertEqual(b2["b2_marginal_replication_egress_usd"], D("2.475"))
        self.config["scenarios"]["b2_origin"]["b2_recovery_copy_transfer_fraction"] = D(0)
        _, dual_upload = self.case("b2_origin", "light", 1_000)
        self.assertEqual(dual_upload["b2_replication_egress_gb"], 0)
        self.assertEqual(b2["media_delivery_usd"] - dual_upload["media_delivery_usd"], D("2.475"))
        _, stream = self.case("stream", "typical", 1_000)
        self.assertEqual(stream["recovery_provider"], "b2")
        self.assertEqual(stream["stream_minutes_bought"], 183_000)
        self.assertEqual(stream["media_storage_usd"] + stream["media_delivery_usd"], 1467)
        self.assertEqual(stream["aws_transcode_usd"], 0)
        self.config["scenarios"]["stream"]["hosted_transcode_fraction"] = D("0.25")
        with self.assertRaisesRegex(ValueError, "Stream includes encoding"):
            validate_inputs(self.config)

    def test_transcode_tiers_use_outputs_and_adoption(self):
        rates = self.config["aws_mediaconvert_basic_ohio"]
        self.assertEqual(transcode_bill(rates, 100_001), D("750.0053"))
        self.assertEqual(transcode_bill(rates, 1_000_001), D("5520.0038"))
        self.assertEqual(transcode_bill(rates, 20_000_001), D("77720.0075"))
        self.config["scenarios"]["hosted_one_hd"]["hosted_transcode_fraction"] = D("0.25")
        usage, bill = self.case("hosted_one_hd", "typical", 1000)
        self.assertEqual(usage["transcode_normalized_minutes"], 30_000)
        self.assertEqual(bill["aws_transcode_usd"], 225)

    def test_age_recovery_and_caps(self):
        aged, _ = self.case("age_24_months", "typical", 1_000)
        self.assertEqual(aged["approved_minutes"], 1_440_000)
        self.assertEqual(aged["approved_gb"], 35_640)
        pilot_settings = scenario_settings(self.config, "pilot_caps")
        pilot = family_usage(self.config, pilot_settings, "heavy")
        self.assertEqual(round(pilot["approved_gb"], 3), D("8.000"))
        self.assertLess(pilot["approved_minutes"], 240)
        self.assertEqual(pilot["billed_watch_minutes"], 1000)
        self.assertEqual(pilot["origin_writes"], 770)
        self.assertEqual(pilot["origin_reads"], 10_500)
        self.assertEqual(pilot["restore_gb"], D("0.16"))
        _, bill = self.case("pilot_caps", "heavy", 100)
        self.assertEqual(round(bill["vendor_total_usd"], 2), D("45.58"))
        self.assertEqual(round(bill["vendor_budget_headroom_usd"], 2), D("4.42"))
        _, large = self.case("base", "heavy", 100_000)
        self.assertTrue(large["r2_peak_exceeds_published_default"])
        self.assertEqual(large["d1_min_databases_by_capacity"], 200)

    def test_limit_each_household_before_combining_library_ages(self):
        settings = scenario_settings(self.config, "base")
        settings["library_age_months"] = {"6": D(".5"), "60": D(".5")}
        settings["caps"] = {"retained_minutes": D(240)}
        capped = family_usage(self.config, settings, "light")
        self.assertEqual(capped["approved_minutes"], 165)
        self.assertEqual(capped["approved_gb"], D("2.7225"))
        # At 2 Mbps with overhead, 3.30 GB fits 200 minutes per family.
        settings["caps"]["retained_gb"] = D("3.30")
        limited = family_usage(self.config, settings, "light")
        self.assertEqual(limited["approved_minutes"], 145)
        self.assertEqual(limited["approved_gb"], D("2.3925"))
        settings["retained_versions_per_film"] = D(2)
        doubled = family_usage(self.config, settings, "light")
        self.assertEqual(doubled["approved_minutes"], 190)
        self.assertEqual(doubled["approved_gb"], D("3.135"))

    def test_break_even_reports_exact_crossing(self):
        row = next(row for row in break_even_rows(self.config)
                   if row["scenario"] == "base" and row["fixed_scope"] == "lean" and row["channel"] == "web")
        self.assertEqual(row["first_break_even_families"], 595)
        for count in (594, 595):
            usage, bill = self.case("base", "mixed", count)
            price = self.config["family_monthly_price_hypothesis"]
            rate, fixed = channels(self.config, recurring=True)["web"]
            hourly = self.config["usage_assumptions"]["support_loaded_hourly_usd"]
            contribution = monthly_financials(price, count, usage, bill["vendor_total_usd"], rate, fixed, hourly)
            self.assertEqual(contribution["contribution_usd"] >= 5000, count == 595)

    def test_offers_keep_fee_and_storage_boundaries(self):
        offers = list(offer_rows(self.config))
        studio = next(r for r in offers if r["offer"] == "studio" and r["scenario"] == "web")
        restore = next(r for r in offers if r["scenario"] == "b2_example_restore")
        gift = next(r for r in offers if r["offer"] == "gift")
        self.assertEqual(studio["net_receipt"], D("56.989"))
        self.assertEqual(studio["support_minutes_at_zero_contribution"], D("97.978"))
        self.assertEqual(restore["other_cost"], D("3.50"))
        self.assertEqual(restore["support"], D("15"))
        self.assertEqual(gift["net_receipt"], D("27.30237"))
        self.assertGreater(gift["other_cost"], 0)

    def test_archive_pricing_reserves_restores_and_charges_incremental_fees(self):
        def two_copy_archive():
            return {r["billing"]: r for r in offer_rows(self.config) if r["offer"] == "archive"
                    and r["scenario"] == "b2+r2" and r["originals_or_restore_gb"] == 500}

        rows = two_copy_archive()
        separate = rows["standalone_web"]
        bundled = rows["bundled_family_web"]
        self.assertEqual(separate["gross"], D("18.49"))
        self.assertEqual(separate["monthly_storage_cost"], D("12.725"))
        self.assertEqual(separate["cost_per_restore_including_support"], D("18.50"))
        self.assertEqual(separate["monthly_restore_cost_including_support"], D("18.50") / 12)
        self.assertEqual(separate["payment"] - bundled["payment"], D("0.30"))
        self.assertEqual(round(separate["break_even_price"], 2), D("15.11"))
        self.assertEqual(round(bundled["break_even_price"], 2), D("14.80"))
        self.assertEqual(round(separate["price_for_target_margin"], 2), D("20.40"))
        self.assertLess(rows["app_30pct"]["contribution"], 0)

        self.config["offers"]["archive"]["average_b2_stored_fraction_in_restore_month"] = D(1)
        steady = two_copy_archive()["standalone_web"]
        self.assertEqual(steady["cost_per_restore_including_support"], 15)
        self.assertEqual(round(steady["break_even_price"], 2), D("14.81"))

        self.config["offers"]["archive"]["restores_per_family_year"] = D(2)
        self.config["offers"]["archive"]["monthly_plan_prices_per_gb_usd"]["b2+r2"] = D("0.035")
        changed = two_copy_archive()["standalone_web"]
        self.assertEqual(changed["gross"], D("19.49"))
        self.assertEqual(changed["monthly_restore_cost_including_support"], D("2.50"))

    def test_gift_activation_changes_fulfillment_but_keeps_service_reserved(self):
        gift = {r["scenario"]: r for r in offer_rows(self.config) if r["offer"] == "gift"}
        low = gift["low_activation"]
        baseline = gift["prepaid_web"]
        high = gift["high_activation"]
        self.assertLess(low["expected_fulfillment_cost"], baseline["expected_fulfillment_cost"])
        self.assertLess(baseline["expected_fulfillment_cost"], high["expected_fulfillment_cost"])
        self.assertEqual(high["remaining_unredeemed_service_reserve"], 0)
        self.assertEqual(low["remaining_unredeemed_service_reserve"] + low["expected_fulfillment_cost"], low["other_cost"])
        self.assertEqual(low["contribution"], high["contribution"])
        self.assertGreater(low["expected_contribution_before_unredeemed_reserve"], high["contribution"])

    def test_input_rejects_nonfinite_json_constants(self):
        with tempfile.TemporaryDirectory() as folder:
            bad = Path(folder) / "invalid.json"
            for literal in ("NaN", "Infinity", "-Infinity"):
                bad.write_text('{"test": ' + literal + '}')
                with self.subTest(literal=literal), self.assertRaisesRegex(ValueError, "finite"):
                    load_inputs(bad)

    def test_checked_in_csvs_reproduce_from_another_working_directory(self):
        with tempfile.TemporaryDirectory() as folder:
            destination = Path(folder)
            subprocess.run([sys.executable, "-B", str(HERE / "compute_model.py"), "--out", folder],
                           cwd=folder, check=True, capture_output=True)
            for name in ("unit-economics-results.csv", "break-even.csv", "offers.csv"):
                self.assertEqual((destination / name).read_bytes(), (HERE / name).read_bytes(), name)


if __name__ == "__main__":
    unittest.main()
