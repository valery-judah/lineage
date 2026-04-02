import logging
import time

log = logging.getLogger(__name__)


def fetch_with_retry(fetch, attempts=3, delay=1.0):
    last_error = None
    for attempt in range(1, attempts + 1):
        try:
            return fetch()
        except ConnectionError as error:
            last_error = error
            if attempt < attempts:
                time.sleep(delay)
                log.warning("attempt %d failed: %s", attempt, error)
                delay *= 2
    raise RuntimeError("all attempts failed") from last_error
