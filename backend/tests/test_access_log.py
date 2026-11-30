"""Access log lines keep the path and drop the query, which may name folders or cases."""

from __future__ import annotations

import logging

from app.core.logs import configure


def test_the_access_log_drops_query_strings() -> None:
    configure("info")
    configure("info")  # idempotent: one filter
    access = logging.getLogger("uvicorn.access")
    assert len(access.filters) == 1
    record = logging.LogRecord(
        "uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d', None, None
    )
    record.args = ("127.0.0.1:5", "GET", "/api/v1/x?path=/data/patient-1&q=2", "1.1", 200)
    assert all(f.filter(record) for f in access.filters)
    assert record.getMessage() == '127.0.0.1:5 - "GET /api/v1/x HTTP/1.1" 200'
