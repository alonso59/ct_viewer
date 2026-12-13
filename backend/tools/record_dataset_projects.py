"""Record dataset project create/open against a disposable dataset, preserving the demo."""

from __future__ import annotations

import json

from tools.make_fixtures import generate
from tools.recording import API, Recorder, app_client, dump, merge, redact, scratch


def main() -> None:
    with scratch("rw-project-record-") as s:
        generate(s.data)
        with app_client(s) as client:
            rec = Recorder(client)
            root = str(s.data / "Dataset900")
            result = rec.call(
                "POST",
                f"{API}/projects",
                {
                    "name": "Dataset project",
                    "description": "",
                    "default_modality": "CT",
                    "dataset_root": root,
                },
            )
            rec.call("POST", f"{API}/projects/open", {"dataset_root": root})
            pid = result["project_id"]
        merge(json.loads(redact(dump(list(rec.log.values())), pid, *s)))
        print("Recorded dataset project create/open")


if __name__ == "__main__":
    main()
