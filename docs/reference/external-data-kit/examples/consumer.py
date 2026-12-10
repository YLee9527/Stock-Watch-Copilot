"""Minimal snapshot and SSE consumer using the Python standard library."""
import json
import os
import time
import urllib.error
import urllib.request

BASE = os.getenv("GUANYAN_URL", "http://127.0.0.1:17680")
TOKEN = os.environ["GUANYAN_TOKEN"]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


opener = urllib.request.build_opener(NoRedirect())


def request(path, **headers):
    request_headers = {"Authorization": f"Bearer {TOKEN}", **headers}
    return opener.open(urllib.request.Request(BASE + "/api/v1" + path, headers=request_headers), timeout=25)


def snapshot():
    records, page = {}, ""
    while True:
        with request("/snapshot" + page) as response:
            result = json.load(response)
        for record in result["records"]:
            records[record["key"]] = record
        if not result["nextPage"]:
            return records, result["cursor"]
        page = "?page=" + result["nextPage"]


def follow(response):
    event, data = "", []
    for raw in response:
        line = raw.decode("utf-8").rstrip("\r\n")
        if not line:
            if data:
                yield event, json.loads("\n".join(data))
            event, data = "", []
        elif line.startswith("event: "):
            event = line[7:]
        elif line.startswith("data: "):
            data.append(line[6:])


def main():
    records, cursor = snapshot()
    delay = 1
    while True:
        needs_snapshot = False
        try:
            with request("/events", **{"Last-Event-ID": cursor}) as response:
                delay = 1
                for event, delta in follow(response):
                    if event == "reset":
                        needs_snapshot = True
                        break
                    if event != "change":
                        continue
                    change = delta["change"]
                    if change["op"] == "upsert":
                        item = change["record"]
                        records[item["key"]] = item
                    elif change["op"] == "delete":
                        records.pop(change["key"], None)
                    cursor = delta["cursor"]
                    print("Authorized record count:", len(records), flush=True)
        except urllib.error.HTTPError as error:
            if error.code == 409:
                needs_snapshot = True
            elif error.code not in (429, 503):
                raise
        except (OSError, urllib.error.URLError):
            pass
        if needs_snapshot:
            records, cursor = snapshot()
        else:
            time.sleep(delay)
            delay = min(delay * 2, 20)


if __name__ == "__main__":
    main()
