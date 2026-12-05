"""Farm profile, history ownership, admin filtering, coordinate privacy and dashboard scope. Seed-free."""
import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.core.config import settings
from app.data_access import farm_repository
from app.data_access.database import POOL_MAX_SIZE, database, psycopg
from app.main import app


class FarmRecordFlow:
    def database_url(self) -> str:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        return f"sqlite:///{Path(directory.name) / 'farm.db'}"

    def setUp(self):
        config = replace(settings, env="test", load_demo_seed=False, openai_api_key=None, database_url=self.database_url())
        self.enterContext(patch("app.data_access.database.settings", config))
        self.enterContext(patch("app.api.v1.user_plans.settings", replace(config, frontend_url="http://localhost:3000")))
        self.enterContext(TestClient(app))
        self.farmer, self.farmer_id = self.account("Wanjiku", "wanjiku@example.invalid")
        self.other, self.other_id = self.account("Otieno", "otieno@example.invalid")
        self.admin, _ = self.account("Officer", "officer@example.invalid", admin=True)

    def account(self, name, email, admin=False):
        client = TestClient(app)
        self.addCleanup(client.close)
        response = client.post("/api/v1/auth/register", json={"name": name, "email": email,
            "password": "farm-records-123", "password_confirmation": "farm-records-123"})
        self.assertEqual(response.status_code, 201, response.text)
        if admin:
            with database() as connection:
                connection.execute("UPDATE users SET role='admin' WHERE id=?", (response.json()["id"],))
        return client, response.json()["id"]

    def ok(self, response, code=200):
        self.assertEqual(response.status_code, code, response.text)
        return response.json() if code != 204 else None

    def test_location_gps_is_rounded_and_private_unless_shared(self):
        self.assertEqual(TestClient(app).get("/api/v1/farm/profile").status_code, 401)
        profile = self.ok(self.farmer.put("/api/v1/farm/location", json={
            "county": " Nakuru ", "area": "Njoro", "location_source": "gps",
            "latitude": -0.3712345, "longitude": 35.9398765, "accuracy_m": 23.6}))
        self.assertEqual((profile["county"], profile["latitude"], profile["longitude"], profile["accuracy_m"]),
                         ("Nakuru", -0.3712, 35.9399, 24))
        self.assertFalse(profile["share_coordinates"])
        farmers = {row["user_id"]: row for row in self.ok(self.admin.get("/api/v1/admin/farm-records/farmers"))}
        self.assertIsNone(farmers[self.farmer_id]["coordinates"])
        self.assertEqual(farmers[self.farmer_id]["location_source"], "gps")
        self.ok(self.farmer.put("/api/v1/farm/location", json={"county": "Nakuru", "area": "Njoro", "location_source": "gps",
                                                               "latitude": -0.37, "longitude": 35.94, "share_coordinates": True}))
        farmers = {row["user_id"]: row for row in self.ok(self.admin.get("/api/v1/admin/farm-records/farmers"))}
        self.assertEqual(farmers[self.farmer_id]["coordinates"], [-0.37, 35.94])
        self.assertEqual(self.farmer.put("/api/v1/farm/location", json={"latitude": 1}).status_code, 422)
        self.assertEqual(self.farmer.get("/api/v1/admin/farm-records/farmers").status_code, 403)

    def test_history_is_owned_filtered_sorted_and_aggregated(self):
        plot = self.ok(self.farmer.post("/api/v1/farm/plots", json={"name": "River plot", "size": 1, "unit": "hectares"}), 201)
        self.assertAlmostEqual(plot["size_acres"], 2.471, places=3)
        self.assertEqual(self.other.post("/api/v1/farm/crops", json={"crop": "Beans", "season_label": "Short rains",
            "season_year": 2025, "plot_id": plot["id"]}).status_code, 422)
        for crop, label, year, area in [("maize", "long rains", 2025, 2), ("Beans", "Short rains", 2025, 1), ("Maize", "Long rains", 2026, 1)]:
            record = self.ok(self.farmer.post("/api/v1/farm/crops", json={"crop": crop, "season_label": label, "season_year": year,
                "plot_id": plot["id"], "area_planted": area, "area_unit": "acres", "harvest_quantity": 10, "harvest_unit": "90 kg bags"}), 201)
        self.assertEqual((record["crop"], record["season_label"], record["plot_name"]), ("Maize", "Long rains", "River plot"))
        self.ok(self.other.post("/api/v1/farm/crops", json={"crop": "Sorghum", "season_label": "Long rains", "season_year": 2025}), 201)
        self.assertEqual(self.farmer.post("/api/v1/farm/crops", json={"crop": "Maize", "season_label": "Long rains", "season_year": 2025,
            "area_planted": 1}).status_code, 422)
        for year, count in [(2025, 3), (2026, 5)]:
            self.ok(self.farmer.post("/api/v1/farm/livestock", json={"species": "cattle", "head_count": count,
                "season_label": "Long rains", "season_year": year}), 201)
        self.ok(self.other.post("/api/v1/farm/livestock", json={"species": "Goats", "head_count": 4, "season_label": "Dry season",
                                                                 "season_year": 2025}), 201)

        mine = self.ok(self.farmer.get("/api/v1/farm/crops", params={"season_label": "LONG RAINS", "sort": "season", "order": "asc"}))
        self.assertEqual([(row["season_year"], row["crop"]) for row in mine["items"]], [(2025, "Maize"), (2026, "Maize")])
        self.assertEqual(self.ok(self.other.get("/api/v1/farm/crops"))["total"], 1)
        self.assertEqual(self.other.delete(f"/api/v1/farm/crops/{record['id']}").status_code, 404)
        self.assertEqual(self.farmer.get("/api/v1/farm/crops", params={"sort": "u.name; DROP TABLE users"}).status_code, 422)
        self.assertEqual(self.farmer.get("/api/v1/admin/farm-records/crops").status_code, 403)

        everyone = self.ok(self.admin.get("/api/v1/admin/farm-records/crops", params={"season_year": 2025, "sort": "crop", "order": "asc"}))
        self.assertEqual([row["crop"] for row in everyone["items"]], ["Beans", "Maize", "Sorghum"])
        self.assertEqual({row["farmer"] for row in everyone["items"]}, {"Wanjiku", "Otieno"})
        herds = self.ok(self.admin.get("/api/v1/admin/farm-records/livestock", params={"species": "CATTLE", "sort": "count"}))
        self.assertEqual([row["head_count"] for row in herds["items"]], [5, 3])

        admin_view = self.ok(self.admin.get("/api/v1/dashboard/overview"))
        self.assertEqual(admin_view["scope"], "admin")
        self.assertEqual(admin_view["totals"]["users"], 3)
        self.assertEqual(admin_view["totals"]["farmers_reporting"], 2)
        # The latest cattle record (5), not the sum of both seasons (8), plus the other farmer's goats.
        self.assertEqual(admin_view["totals"]["livestock_head"], 9)
        self.assertEqual(admin_view["crops"][0]["label"], "Maize")
        self.assertIsNotNone(admin_view["counties"])
        seasonal = self.ok(self.admin.get("/api/v1/dashboard/overview", params={"season_label": "short rains", "season_year": 2025}))
        self.assertEqual((seasonal["totals"]["crop_records"], seasonal["totals"]["livestock_head"]), (1, 0))

        farmer_view = self.ok(self.farmer.get("/api/v1/dashboard/overview"))
        self.assertEqual(farmer_view["scope"], "user")
        self.assertIsNone(farmer_view["totals"]["users"])
        self.assertIsNone(farmer_view["counties"])
        self.assertEqual((farmer_view["mine"]["crop_records"], farmer_view["mine"]["livestock_head"]), (3, 5))
        self.assertEqual(TestClient(app).get("/api/v1/dashboard/overview").status_code, 401)

        self.ok(self.farmer.delete(f"/api/v1/farm/plots/{plot['id']}"), 204)
        self.assertIsNone(self.ok(self.farmer.get(f"/api/v1/farm/crops"))["items"][0]["plot_name"])
        options = self.ok(self.farmer.get("/api/v1/farm/options"))
        self.assertIn("Long rains", options["labels"])
        self.assertEqual(options["years"], [2026, 2025])


    def test_dashboard_uses_one_connection(self):
        self.ok(self.farmer.post("/api/v1/farm/livestock", json={"species": "Goats", "head_count": 2,
                                                                 "season_label": "Dry season", "season_year": 2025}), 201)
        opened = []
        real = farm_repository.database

        @contextmanager
        def counting():
            opened.append(1)
            with real() as connection:
                yield connection

        with patch("app.data_access.farm_repository.database", counting):
            self.ok(self.admin.get("/api/v1/dashboard/overview"))
            self.assertEqual(len(opened), 1)
            self.ok(self.admin.get("/api/v1/admin/farm-records/farmers"))
            self.assertEqual(len(opened), 2)


class FarmRecordTests(FarmRecordFlow, unittest.TestCase):
    pass


@unittest.skipUnless(os.getenv("TEST_POSTGRES_DATABASE_URL") and psycopg, "Set TEST_POSTGRES_DATABASE_URL for PostgreSQL farm record coverage.")
class PostgresFarmRecordTests(FarmRecordFlow, unittest.TestCase):
    """Runs the same flow on a disposable PostgreSQL database; tables are dropped before each test."""
    def database_url(self) -> str:
        url = os.environ["TEST_POSTGRES_DATABASE_URL"]
        with psycopg.connect(url, autocommit=True) as connection:
            connection.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public")
        return url

    def test_concurrent_requests_stay_within_pool(self):
        url = os.environ["TEST_POSTGRES_DATABASE_URL"]
        with ThreadPoolExecutor(max_workers=20) as executor:
            codes = list(executor.map(lambda _: self.admin.get("/api/v1/dashboard/overview").status_code, range(20)))
        self.assertEqual(set(codes), {200})
        with psycopg.connect(url, autocommit=True) as watcher:
            open_connections = watcher.execute(
                "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()").fetchone()[0]
        self.assertLessEqual(open_connections, POOL_MAX_SIZE)


if __name__ == "__main__":
    unittest.main()
