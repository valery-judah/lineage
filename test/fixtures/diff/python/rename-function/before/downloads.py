def fetch(url, retries=3):
    for attempt in range(retries):
        response = get(url)
        if response.ok:
            return response
    raise RuntimeError(url)


def fetch_all(urls):
    return [fetch(url) for url in urls]


def main():
    page = fetch("https://example.com")
    print(page.status)
