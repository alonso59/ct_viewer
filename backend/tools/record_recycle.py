"""Record the item recycle exchanges against a disposable dataset; leave the existing demo intact.

cd backend && PYTHONPATH=.. .venv/bin/python -m tools.record_recycle
"""

from __future__ import annotations

import json

from tools.make_fixtures import generate
from tools.recording import API, Recorder, app_client, dump, merge, redact, scratch, wait_jobs


def main() -> None:
    with scratch("rw-recycle-record-") as s:
        generate(s.data)
        with app_client(s) as client:
            pid = client.post(
                f"{API}/projects", json={"name": "Recycle demo", "packs": ["ccrcc"]}
            ).json()["project_id"]
            base = f"{API}/projects/{pid}"
            pv = client.post(
                f"{base}/imports/preview", json={"root": str(s.data / "Dataset900")}
            ).json()
            client.post(f"{base}/imports", json={"preview_id": pv["preview_id"]})
            wait_jobs(client)
            rec = Recorder(client)
            url = f"{base}/items/case_00001.01.complete.-/recycle"
            plan = rec.get(url)
            first = rec.call(
                "POST", url, {"confirmed": True, "token": plan["token"]}, {"X-Reviewer": "Dr. AP"}
            )["recycle_id"]
            wait_jobs(client)  # a recycle re-indexes, which starts the hash pass
            # A second recycled scan, so the bin lists one to restore and one to delete
            other = next(
                i["item_id"]
                for i in client.get(f"{base}/items", params={"scope": "complete"}).json()["items"]
                if i["case_id"] != "case_00001"
            )
            url = f"{base}/items/{other}/recycle"
            plan = client.get(url).json()
            second = client.post(
                url,
                json={"confirmed": True, "token": plan["token"]},
                headers={"X-Reviewer": "Dr. AP"},
            ).json()["recycle_id"]
            wait_jobs(client)
            rec.get(f"{base}/recycle-bin")
            url = f"{base}/recycle-bin/{first}/restore"
            plan = rec.get(url)
            rec.call(
                "POST", url, {"confirmed": True, "token": plan["token"]}, {"X-Reviewer": "Dr. AP"}
            )
            wait_jobs(client)
            rec.call("POST", f"{base}/recycle-bin/{second}/delete", {"confirmed": True})
        merge(json.loads(redact(dump(list(rec.log.values())), pid, *s)))
        print(f"Recorded {len(rec.log)} recycle exchanges")


if __name__ == "__main__":
    main()
