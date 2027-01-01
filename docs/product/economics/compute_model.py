"""Reproduce Heirloom's USD planning scenarios using Python 3.10+ and no dependencies."""

import argparse
import csv
import json
from decimal import Decimal as D
from math import ceil
from pathlib import Path


HERE = Path(__file__).resolve().parent
MILLION = 1_000_000


def overage(usage, allowance):
    return max(D(usage - allowance), D(0))


def load_inputs(path):
    def reject_nonfinite(literal):
        raise ValueError(f"Use finite JSON numbers, received {literal}")

    with path.open(encoding="utf-8") as source:
        config = json.load(source, parse_float=D, parse_int=D, parse_constant=reject_nonfinite)
    validate_inputs(config)
    return config


def scenario_settings(config, scenario):
    return config["usage_assumptions"] | config["scenarios"][scenario]


def validate_inputs(config):
    def check_numbers(value):
        if isinstance(value, D) and (not value.is_finite() or value < 0):
            raise ValueError("Numeric inputs must be finite and nonnegative")
        if isinstance(value, dict):
            for item in value.values():
                check_numbers(item)
        if isinstance(value, list):
            for item in value:
                check_numbers(item)

    check_numbers(config)
    if config["schema_version"] != 1 or config["currency"] != "USD":
        raise ValueError("Use schema version 1 and USD")
    if config["family_monthly_price_hypothesis"] <= 0:
        raise ValueError("Family price must be positive")
    commissions = config["app_store_commission_sensitivities"]
    web_rate = config["stripe_domestic_card_rate"] + config["stripe_billing_rate"]
    if "web" in commissions or not 0 <= web_rate < 1 or any(rate >= 1 for rate in commissions.values()):
        raise ValueError("Fees must be below 100%, with 'web' reserved for the web fee")
    personas = config["personas"]
    if "mixed" in personas or sum(p["mix"] for p in personas.values()) != 1:
        raise ValueError("Persona weights must sum to 1, and 'mixed' is reserved")
    if any(min(p["average_approved_film_minutes"], p["stored_mbps"], p["watched_mbps"]) <= 0
           for p in personas.values()):
        raise ValueError("Film lengths and bitrates must be positive")

    tiers = config["aws_mediaconvert_basic_ohio"]["included_normalized_tiers"]
    bounds = [tier["up_to"] for tier in tiers]
    if not bounds or bounds != sorted(set(bounds)) or bounds[0] == 0:
        raise ValueError("Transcode tier ceilings must be positive and strictly increasing")
    if min(config["stream"]["video_storage_minute_block"], config["d1_paid"]["max_gb_per_database"]) <= 0:
        raise ValueError("Storage block size and database capacity must be positive")

    if "base" not in config["scenarios"]:
        raise ValueError("A base scenario is required for the gift calculation")
    allowed = {*config["usage_assumptions"], "cohort_families", "cohorts"}
    for name, overrides in config["scenarios"].items():
        unknown = set(overrides) - allowed
        if unknown:
            raise ValueError(f"Unknown setting in {name}: {', '.join(sorted(unknown))}")
        settings = scenario_settings(config, name)
        if settings["origin"] not in {"r2", "b2", "stream"}:
            raise ValueError(f"Unknown origin in {name}")
        if settings["email_plan"] not in {"auto", "free", "pro"}:
            raise ValueError(f"Unknown email plan in {name}")
        if settings["hosted_transcode_outputs"] not in {"hd", "sd_two_hd"}:
            raise ValueError(f"Unknown transcode output profile in {name}")
        if settings["origin"] == "stream" and settings["hosted_transcode_fraction"]:
            raise ValueError(f"Stream includes encoding. Set MediaConvert adoption to zero in {name}")
        for field in ("hosted_ai_fraction", "hosted_transcode_fraction", "email_peak_day_fraction",
                      "b2_recovery_copy_transfer_fraction"):
            if not 0 <= settings[field] <= 1:
                raise ValueError(f"{field} must be between 0 and 1 in {name}")
        for field in ("hot_storage_overhead_factor", "delivery_overhead_factor", "upload_attempt_multiplier",
                      "read_retry_multiplier", "retained_versions_per_film"):
            if settings[field] < 1:
                raise ValueError(f"{field} must be at least 1 in {name}")
        if min(settings["month_days"], settings["gb_per_minute_per_mbps"],
               settings["stored_mbps_multiplier"]) <= 0:
            raise ValueError(f"Month length, GB conversion and bitrate multiplier must be positive in {name}")
        if settings["replication_copies"] < 1 or settings["replication_copies"] % 1:
            raise ValueError(f"Supply at least one whole independent recovery copy in {name}")
        ages = settings["library_age_months"]
        if ages and (sum(ages.values()) != 1 or any(not age.isdecimal() for age in ages)):
            raise ValueError(f"Library age weights must sum to 1 and use whole months in {name}")
        if not set(settings.get("cohorts", [])) <= {"mixed", *personas}:
            raise ValueError(f"Unknown cohort in {name}")
        if any(n < 1 or n % 1 for n in settings.get("cohort_families", config["cohort_families"])):
            raise ValueError(f"Cohort counts must be positive integers in {name}")
        if not set(settings["caps"]) <= {"retained_minutes", "retained_gb", "billed_watch_minutes",
                                         "new_output_minutes", "monthly_ingress_gb", "emails_month"}:
            raise ValueError(f"Unknown cap in {name}")

    break_even = config["break_even"]
    if break_even["max_families"] < 1 or break_even["max_families"] % 1:
        raise ValueError("Break-even search bound must be a positive integer")
    if not set(break_even["scenarios"]) <= set(config["scenarios"]):
        raise ValueError("Unknown break-even scenario")
    if break_even["cohort"] not in {"mixed", *personas}:
        raise ValueError("Unknown break-even cohort")
    archive = config["offers"]["archive"]
    if archive["restore_link_mbps"] <= 0 or not set(archive["copies"]) <= {"b2", "r2", "b2+r2"}:
        raise ValueError("Archive requires a positive restore speed and a supported storage placement")
    if not all(archive["restore_provider_by_placement"][placement] in placement.split("+")
               for placement in archive["copies"]):
        raise ValueError("Archive restore provider must hold a selected copy")
    if not all(0 <= archive[field] <= 1 for field in
               ("restore_fraction_of_originals", "average_b2_stored_fraction_in_restore_month")):
        raise ValueError("Archive restore and average stored shares must be between 0 and 1")
    if not 0 <= archive["target_contribution_margin_fraction"] < 1:
        raise ValueError("Archive target margin must be below 100%")
    gift = config["offers"]["gift"]
    if "prepaid_web" in gift["activation_sensitivities"]:
        raise ValueError("'prepaid_web' is reserved for the gift baseline")
    activation = [gift["assume_activation_fraction"], *gift["activation_sensitivities"].values()]
    if any(share + gift["assume_refund_fraction"] > 1 for share in activation):
        raise ValueError("Gift refunds in this model apply only to unredeemed purchases")
    if gift["planning_families"] < 1 or gift["term_months"] <= 0:
        raise ValueError("Gift term and planning family count must be positive")


def r2_cost(rates, gb, writes, reads, delivery_gb):
    storage = overage(ceil(gb), rates["storage_free_gb_month"]) * rates["storage_per_gb_month"]
    operations = (
        overage(ceil(writes / MILLION), rates["class_a_free_millions"]) * rates["class_a_per_million"]
        + overage(ceil(reads / MILLION), rates["class_b_free_millions"]) * rates["class_b_per_million"]
    )
    egress = delivery_gb * rates["direct_internet_egress_per_gb"]
    return storage, operations, egress


def b2_transfer(rates, gb, delivered_gb):
    return overage(delivered_gb, gb * rates["direct_egress_multiple_free"]) * rates["direct_egress_overage_per_gb"]


def b2_cost(rates, gb, delivered_gb):
    return (
        overage(gb, rates["storage_free_gb"]) * rates["storage_per_gb_30d"],
        0,
        b2_transfer(rates, gb, delivered_gb),
    )


def email_bill(rates, plan, monthly, peak_day):
    monthly = ceil(monthly)
    peak_day = ceil(peak_day)
    fits_free = monthly <= rates["free_monthly_email"] and peak_day <= rates["free_daily_email"]
    if plan == "free" or (plan == "auto" and fits_free):
        return 0, "free" if fits_free else "free_capacity_exceeded"
    excess_blocks = ceil(overage(monthly, rates["pro_included_email"]) / D(1000))
    return rates["pro_price"] + excess_blocks * rates["pro_overage_per_thousand"], "pro"


def transcode_bill(rates, normalized_minutes):
    bill = D(0)
    previous_ceiling = 0
    for tier in rates["included_normalized_tiers"]:
        bill += overage(min(normalized_minutes, tier["up_to"]), previous_ceiling) * tier["per_minute"]
        previous_ceiling = tier["up_to"]
    bill += overage(normalized_minutes, previous_ceiling) * rates["unverified_above_published_tiers_per_minute"]
    return bill


def text_ai_cost(p, rates):
    return p["optional_llm_turns_month"] * (
        p["input_tokens_per_turn"] * rates["input_per_million"]
        + p["output_tokens_per_turn"] * rates["output_per_million"]
    ) / MILLION


def family_usage(config, settings, persona):
    p = config["personas"][persona]
    caps = settings["caps"]

    def capped(field, value):
        return min(value, caps.get(field, value))

    gb_per_minute = (
        p["stored_mbps"] * settings["stored_mbps_multiplier"]
        * settings["gb_per_minute_per_mbps"] * settings["hot_storage_overhead_factor"]
    )
    gb_per_ingest_minute = gb_per_minute * settings["upload_attempt_multiplier"]
    output = p["rendered_output_minutes_month"]
    new_minutes = capped("new_output_minutes", output)
    new_minutes = min(new_minutes, capped("monthly_ingress_gb", new_minutes * gb_per_ingest_minute)
                      / gb_per_ingest_minute)
    ingress_gb = new_minutes * gb_per_ingest_minute

    def retained_for_family(minutes):
        # Both limits belong to each household. Newer families cannot lend
        # their unused storage allowance to a household with a large archive.
        minutes = capped("retained_minutes", minutes * settings["retained_versions_per_film"])
        return min(minutes, capped("retained_gb", minutes * gb_per_minute) / gb_per_minute)

    ages = settings["library_age_months"]
    if ages:
        retained = sum(retained_for_family(new_minutes * D(age)) * share
                       for age, share in ages.items())
    else:
        retained = retained_for_family(p["retained_output_minutes"])
    approved_gb = retained * gb_per_minute
    billed_view = capped("billed_watch_minutes", p["aggregate_watch_minutes_month"]
                         * settings["delivery_overhead_factor"])
    raw_view = billed_view / settings["delivery_overhead_factor"]
    delivery_gb = billed_view * settings["gb_per_minute_per_mbps"] * p["watched_mbps"]
    reads = (
        billed_view * settings["origin_gets_per_billed_viewed_minute"] * settings["read_retry_multiplier"]
    )
    other_writes = settings["r2_other_writes_per_household_month"]
    writes = new_minutes * settings["r2_write_operations_per_new_output_minute"]
    db_gb = p["db_gb"]
    film_seconds = p["average_approved_film_minutes"] * 60
    r = config["aws_mediaconvert_basic_ohio"]
    normalization = r["single_avc_hd_normalization"]
    if settings["hosted_transcode_outputs"] == "sd_two_hd":
        normalization = r["two_hd_one_sd_normalization"]
    hosted_source = new_minutes * settings["hosted_transcode_fraction"]
    minimum_multiplier = max(film_seconds, r["minimum_seconds_per_output"]) / film_seconds
    contacts_cost = (
        p["support_contacts_month"] * settings["support_minutes_per_contact"] / 60
        * settings["support_loaded_hourly_usd"]
    )
    recovery_events = settings["recovery_events_per_family"]
    recovery_support = recovery_events * settings["support_minutes_per_recovery"] / 60 * settings["support_loaded_hourly_usd"]
    gemini = text_ai_cost(p, config["llm_gemini_35_flash_lite_paid_standard"])
    openai = text_ai_cost(p, config["llm_openai_61_terra_standard"])
    stt = p["optional_asr_minutes_month"] * config["asr_assemblyai_37"]["per_hour"] / 60

    return {
        "approved_minutes": retained,
        "approved_gb": approved_gb,
        "origin_staging_gb": (
            ingress_gb * settings["staging_days"] / settings["month_days"]
            + settings["additional_origin_gb_per_family"]
        ),
        "monthly_ingress_gb": ingress_gb,
        "new_approved_gb": new_minutes * gb_per_minute,
        "new_output_minutes": new_minutes,
        "recovery_gb": (approved_gb + db_gb) * settings["replication_copies"],
        "restore_gb": recovery_events * settings["recovery_gb_per_event"],
        "raw_watch_minutes": raw_view,
        "billed_watch_minutes": billed_view,
        "delivery_gb": delivery_gb,
        "origin_reads": reads,
        "origin_writes": writes * settings["upload_attempt_multiplier"] + other_writes,
        "recovery_writes": (writes + other_writes) * settings["replication_copies"],
        "stream_capacity_minutes": retained * ceil(film_seconds) / film_seconds
        + config["stream"]["pending_upload_minutes_per_family"],
        "app_requests": p["app_requests_month"],
        "db_read_rows": p["db_read_rows_month"],
        "db_write_rows": p["db_write_rows_month"],
        "db_gb": db_gb,
        "queue_ops": p["background_jobs_month"] * (settings["queue_operations_per_job"]
                                                   + settings["queue_retry_reads_per_job"]),
        "emails": capped("emails_month", p["emails_month"]),
        "support_usd": contacts_cost,
        "recovery_support_usd": recovery_support,
        "managed_ai_usd": (gemini + stt) * settings["hosted_ai_fraction"],
        "full_hosted_gemini_stt_usd": gemini + stt,
        "full_openai_byok_key_owner_usd": openai,
        "transcode_source_minutes": hosted_source,
        "transcode_normalized_minutes": hosted_source * minimum_multiplier * normalization,
    }


def weighted_usage(config, settings, cohort):
    if cohort != "mixed":
        return family_usage(config, settings, cohort)
    profiles = {
        name: family_usage(config, settings, name)
        for name in config["personas"]
    }
    return {
        field: sum(profile[field] * config["personas"][name]["mix"] for name, profile in profiles.items())
        for field in profiles[next(iter(profiles))]
    }


def vendor_bill(config, s, u, family_count):
    r2 = config["hot_cloudflare_r2"]
    b2 = config["backup_backblaze_b2"]
    origin = s["origin"]
    origin_gb = u["approved_gb"] + u["origin_staging_gb"]
    restore_reads = u["restore_gb"] * s["recovery_gets_per_gb"]
    b2_replication_gb = D(0)
    b2_replication_egress_usd = D(0)
    if origin == "r2":
        media = r2_cost(r2, origin_gb, u["origin_writes"], u["origin_reads"], u["delivery_gb"])
    elif origin == "b2":
        b2_replication_gb = u["new_approved_gb"] * s["replication_copies"] * s["b2_recovery_copy_transfer_fraction"]
        media = b2_cost(b2, origin_gb, u["delivery_gb"] + b2_replication_gb)
        b2_replication_egress_usd = media[2] - b2_transfer(b2, origin_gb, u["delivery_gb"])
    else:
        stream = config["stream"]
        media = (
            ceil(u["stream_capacity_minutes"] / stream["video_storage_minute_block"])
            * stream["storage_block_price"],
            0,
            u["billed_watch_minutes"] / 1000 * stream["delivery_per_thousand_video_minutes"],
        )
        if u["origin_staging_gb"]:
            # Stream's native upload reservation is counted in capacity. Optional external staging is in R2.
            staging = r2_cost(r2, u["origin_staging_gb"], u["origin_writes"], 0, 0)
            media = tuple(item + staged for item, staged in zip(media, staging))

    if origin == "b2":
        recovery_placement = "r2"
        recovery = r2_cost(r2, u["recovery_gb"], u["recovery_writes"], restore_reads, u["restore_gb"])
    else:
        recovery_placement = "b2"
        recovery = b2_cost(b2, u["recovery_gb"], u["restore_gb"])

    workers = config["workers_paid"]
    placement_reads = 0 if origin == "stream" else u["origin_reads"]
    requests = u["app_requests"] + placement_reads + restore_reads
    worker_cost = (
        workers["monthly_minimum"]
        + overage(requests, workers["requests_included"]) / MILLION * workers["requests_per_million"]
        + overage(requests * s["worker_cpu_ms_per_invocation"], workers["cpu_ms_included"])
        / MILLION * workers["cpu_ms_per_million"]
    )
    db = config["d1_paid"]
    db_cost = (
        overage(u["db_read_rows"], db["read_rows_included"]) / MILLION * db["read_rows_per_million"]
        + overage(u["db_write_rows"], db["write_rows_included"]) / MILLION * db["write_rows_per_million"]
        + overage(u["db_gb"], db["storage_gb_included"]) * db["storage_per_gb_month"]
    )
    queues = config["queues_paid"]
    queue_cost = overage(u["queue_ops"], queues["operations_included"]) / MILLION * queues["operations_per_million"]
    peak_emails = ceil(u["emails"] * s["email_peak_day_fraction"])
    email_cost, email_state = email_bill(config["resend"], s["email_plan"], u["emails"], peak_emails)
    extra_delivery = u["delivery_gb"] * s["additional_delivery_per_gb"]
    transcode = (
        transcode_bill(config["aws_mediaconvert_basic_ohio"], u["transcode_normalized_minutes"])
        + u["transcode_source_minutes"] * s["hosted_additional_usd_per_source_minute"]
    )
    misc = family_count * s["additional_vendor_usd_per_family"] + s["additional_vendor_fixed_usd"]
    vendors = (
        sum(media) + sum(recovery) + worker_cost + db_cost + queue_cost + email_cost
        + u["managed_ai_usd"] + transcode + misc + extra_delivery
    )
    r2_gb = (u["delivery_gb"] if origin == "r2" else 0) + (u["restore_gb"] if origin == "b2" else 0)
    r2_avg_gbps = r2_gb * 8 / (s["month_days"] * 86400)
    r2_peak_gbps = r2_avg_gbps * s["peak_to_average_network_ratio"]

    return {
        "media_origin": origin,
        "recovery_provider": recovery_placement,
        "media_storage_usd": media[0],
        "media_requests_usd": media[1],
        "media_delivery_usd": media[2],
        "b2_replication_egress_gb": b2_replication_gb,
        "b2_marginal_replication_egress_usd": b2_replication_egress_usd,
        "recovery_storage_usd": recovery[0],
        "recovery_requests_usd": recovery[1],
        "recovery_delivery_usd": recovery[2],
        "workers_usd": worker_cost,
        "database_usd": db_cost,
        "d1_min_databases_by_capacity": ceil(u["db_gb"] / db["max_gb_per_database"]),
        "queue_usd": queue_cost,
        "email_usd": email_cost,
        "peak_daily_emails": peak_emails,
        "email_state": email_state,
        "stream_minutes_bought": (
            ceil(u["stream_capacity_minutes"] / config["stream"]["video_storage_minute_block"])
            * config["stream"]["video_storage_minute_block"] if origin == "stream" else 0
        ),
        "aws_transcode_usd": transcode,
        "additional_delivery_usd": extra_delivery,
        "additional_vendor_usd": misc,
        "vendor_total_usd": vendors,
        "vendor_budget_headroom_usd": s["vendor_budget_usd"] - vendors if s["vendor_budget_usd"] else "",
        "r2_avg_download_gbps": r2_avg_gbps,
        "r2_estimated_peak_gbps": r2_peak_gbps,
        "r2_peak_exceeds_published_default": r2_peak_gbps > r2["default_download_limit_gbps"],
    }


def channels(config, recurring):
    rate = config["stripe_domestic_card_rate"]
    if recurring:
        rate += config["stripe_billing_rate"]
    return {"web": (rate, config["stripe_domestic_fixed_usd"])} | {
        channel: (rate, 0) for channel, rate in config["app_store_commission_sensitivities"].items()
    }


def monthly_financials(price, count, u, vendor, rate, fixed_fee, loaded_support_hourly):
    gross = count * price
    fee = gross * rate + count * fixed_fee
    service_cost = vendor + u["support_usd"] + u["recovery_support_usd"]
    all_variable = service_cost + fee
    contribution = gross - all_variable
    return {
        "gross_usd": gross,
        "payment_usd": fee,
        "all_variable_usd": all_variable,
        "all_variable_per_family_usd": all_variable / count,
        "contribution_usd": contribution,
        "contribution_margin_pct": contribution / gross * 100,
        "variable_break_even_price_usd": (service_cost / count + fixed_fee) / (1 - rate),
        "additional_support_minutes_per_family_at_zero_contribution": (
            contribution * 60 / count / loaded_support_hourly if loaded_support_hourly else ""
        ),
    }


def cohort_rows(config):
    price = config["family_monthly_price_hypothesis"]
    for scenario in config["scenarios"]:
        s = scenario_settings(config, scenario)
        for name in s.get("cohorts", [*config["personas"], "mixed"]):
            usage = weighted_usage(config, s, name)
            for count in s.get("cohort_families", config["cohort_families"]):
                u = {key: count * value for key, value in usage.items()}
                bill = vendor_bill(config, s, u, count)
                for channel, (rate, fixed_fee) in channels(config, recurring=True).items():
                    figures = monthly_financials(price, count, u, bill["vendor_total_usd"], rate, fixed_fee,
                                                 s["support_loaded_hourly_usd"])
                    yield {"scenario": scenario, "families": int(count), "cohort": name, "channel": channel,
                           **u, **bill, **figures}


def break_even_rows(config):
    assumptions = config["break_even"]
    count_limit = int(assumptions["max_families"])
    fixed = assumptions["fixed_overhead_usd_month"]
    cohort_name = assumptions["cohort"]
    price = config["family_monthly_price_hypothesis"]
    for scenario in assumptions["scenarios"]:
        s = scenario_settings(config, scenario)
        usage = weighted_usage(config, s, cohort_name)
        fees = channels(config, recurring=True)
        pending = {(scope, channel): cost for scope, cost in fixed.items() for channel in fees}
        results = {}
        search_state = "search_limit_reached"
        for count in range(1, count_limit + 1):
            u = {key: count * value for key, value in usage.items()}
            bill = vendor_bill(config, s, u, count)
            if bill["email_state"] == "free_capacity_exceeded":
                # Forced Free becomes infeasible as counts grow.
                search_state = "email_capacity_exceeded"
                break
            service_cost = bill["vendor_total_usd"] + u["support_usd"] + u["recovery_support_usd"]
            for key, cost in tuple(pending.items()):
                _, channel = key
                rate, fixed_fee = fees[channel]
                contribution = count * (price * (1 - rate) - fixed_fee) - service_cost
                if contribution >= cost:
                    results[key] = (count, contribution)
                    del pending[key]
            if not pending:
                break
        for scope, cost in fixed.items():
            for channel in fees:
                count, contribution = results.get((scope, channel), ("", ""))
                yield {
                    "scenario": scenario, "cohort": cohort_name, "channel": channel, "fixed_scope": scope,
                    "monthly_fixed_overhead_usd": cost, "search_limit_families": count_limit,
                    "result": "found" if count else search_state,
                    "first_break_even_families": count, "contribution_at_threshold_usd": contribution,
                }


def offer_rows(config):
    offers = config["offers"]
    hourly = config["usage_assumptions"]["support_loaded_hourly_usd"]
    studio = offers["studio"]
    studio_support = studio["lifetime_support_contacts"] * studio["support_minutes_per_contact"] / 60 * hourly
    for channel, (rate, fee) in channels(config, recurring=False).items():
        net = studio["price_usd"] * (1 - rate) - fee
        yield {"offer": "studio", "scenario": channel, "horizon": "one_time_usd",
               "gross": studio["price_usd"], "payment": studio["price_usd"] - net, "net_receipt": net,
               "support": studio_support, "other_cost": studio["signing_update_allocation_usd"],
               "contribution": net - studio_support - studio["signing_update_allocation_usd"],
               "support_minutes_at_zero_contribution": (net - studio["signing_update_allocation_usd"])
               * 60 / hourly if hourly else ""}

    yield from archive_rows(config, hourly)
    yield from gift_rows(config, hourly)


def archive_rows(config, hourly):
    a = config["offers"]["archive"]
    b2 = config["backup_backblaze_b2"]
    r2 = config["hot_cloudflare_r2"]
    rates = {"b2": b2["storage_per_gb_30d"], "r2": r2["storage_per_gb_month"]}
    support_per_restore = a["support_minutes_per_restore"] / 60 * hourly

    for gb in a["original_sizes_gb"]:
        restored_gb = gb * a["restore_fraction_of_originals"]
        for placement in a["copies"]:
            storage = gb * sum(rates[provider] for provider in placement.split("+"))
            price = a["monthly_plan_base_price_usd"] + gb * a["monthly_plan_prices_per_gb_usd"][placement]
            provider = a["restore_provider_by_placement"][placement]
            if provider == "b2":
                b2_average_gb = gb * a["average_b2_stored_fraction_in_restore_month"]
                transfer = b2_transfer(b2, b2_average_gb, restored_gb)
            else:
                transfer = restored_gb * r2["direct_internet_egress_per_gb"]
            cost_per_restore = transfer + support_per_restore
            restores_per_month = a["restores_per_family_year"] / 12
            monthly_restore_cost = cost_per_restore * restores_per_month
            monthly_support = support_per_restore * restores_per_month
            service_cost = storage + monthly_restore_cost + a["additional_monthly_cost_per_archive_usd"]

            for channel, (rate, fixed) in channels(config, recurring=True).items():
                # An existing Family invoice already incurs a per-transaction charge.
                billing_methods = (("standalone_web", fixed), ("bundled_family_web", 0))
                if channel != "web":
                    billing_methods = ((channel, fixed),)
                for billing, fixed_fee in billing_methods:
                    payment = price * rate + fixed_fee
                    target_margin = a["target_contribution_margin_fraction"]
                    retained_at_target = 1 - rate - target_margin
                    yield {
                        "offer": "archive", "scenario": placement, "horizon": "per_archive_month_usd",
                        "billing": billing, "gross": price, "payment": payment, "net_receipt": price - payment,
                        "support": monthly_support, "other_cost": service_cost - monthly_support,
                        "contribution": price - payment - service_cost,
                        "break_even_price": (service_cost + fixed_fee) / (1 - rate),
                        "target_margin_pct": target_margin * 100,
                        "price_for_target_margin": ((service_cost + fixed_fee) / retained_at_target
                                                    if retained_at_target > 0 else ""),
                        "contribution_margin_pct": (price - payment - service_cost) / price * 100 if price else "",
                        "originals_or_restore_gb": gb, "restore_provider": provider,
                        "monthly_storage_cost": storage, "monthly_restore_cost_including_support": monthly_restore_cost,
                        "cost_per_restore_including_support": cost_per_restore, "assumed_restores_per_year": a["restores_per_family_year"],
                        "minimum_restore_hours_at_link_speed": restored_gb * 8000 / a["restore_link_mbps"] / 3600,
                    }

    restore_gb = a["example_restore_gb"]
    transfer = b2_transfer(b2, a["example_b2_average_stored_gb"], restore_gb)
    yield {"offer": "archive", "scenario": "b2_example_restore", "horizon": "per_restore_usd",
           "originals_or_restore_gb": restore_gb, "other_cost": transfer,
           "support": support_per_restore, "restore_provider": "b2",
           "cost_per_restore_including_support": transfer + support_per_restore,
           "minimum_restore_hours_at_link_speed": restore_gb * 8000 / a["restore_link_mbps"] / 3600}


def gift_rows(config, hourly):
    gift = config["offers"]["gift"]
    term = gift["term_months"]
    paid = config["family_monthly_price_hypothesis"] * term
    count = gift["planning_families"]
    s = scenario_settings(config, "base")
    u = {key: count * value for key, value in weighted_usage(config, s, "mixed").items()}
    vendor = vendor_bill(config, s, u, count)["vendor_total_usd"]
    service_reserve = term * (vendor + u["support_usd"] + u["recovery_support_usd"]) / count
    fee = paid * config["stripe_domestic_card_rate"] + config["stripe_domestic_fixed_usd"]
    refunds = paid * gift["assume_refund_fraction"]
    gift_support = gift["support_contacts_per_purchase"] * gift["support_minutes_per_contact"] / 60 * hourly
    provisioning = service_reserve * (1 - gift["assume_refund_fraction"])
    gift_net = paid - refunds - fee
    adoption = {"prepaid_web": gift["assume_activation_fraction"]} | gift["activation_sensitivities"]
    for scenario, activated in adoption.items():
        fulfillment = activated * service_reserve
        yield {
            "offer": "gift", "scenario": scenario, "horizon": "per_purchase_usd",
            "gross": paid, "payment": fee, "net_receipt": gift_net, "support": gift_support,
            "other_cost": provisioning, "contribution": gift_net - gift_support - provisioning,
            "expected_refund": refunds, "expected_activated_share": activated,
            "expected_fulfillment_cost": fulfillment,
            "expected_contribution_before_unredeemed_reserve": gift_net - gift_support - fulfillment,
            "unredeemed_unrefunded_share": 1 - gift["assume_refund_fraction"] - activated,
            "remaining_unredeemed_service_reserve": provisioning - fulfillment,
            "mean_days_from_payment_to_consent": gift["mean_activation_days"],
            "mean_days_from_consent_to_first_play": gift["mean_days_from_activation_to_first_play"],
        }


def write_csv(path, rows):
    rows = list(rows)
    fields = list(dict.fromkeys(field for row in rows for field in row))
    with path.open("w", newline="", encoding="utf-8") as destination:
        writer = csv.DictWriter(destination, fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows({
            field: f"{value:.4f}" if isinstance(value, D) else value
            for field, value in row.items()
        } for row in rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inputs", type=Path, default=HERE / "unit-economics-inputs.json")
    parser.add_argument("--out", type=Path, default=HERE)
    args = parser.parse_args()
    try:
        config = load_inputs(args.inputs)
        args.out.mkdir(parents=True, exist_ok=True)
        write_csv(args.out / "unit-economics-results.csv", cohort_rows(config))
        write_csv(args.out / "break-even.csv", break_even_rows(config))
        write_csv(args.out / "offers.csv", offer_rows(config))
    except (KeyError, TypeError, ValueError, ArithmeticError, OSError) as error:
        parser.exit(2, f"Model input or output error: {error}\n")


if __name__ == "__main__":
    main()
