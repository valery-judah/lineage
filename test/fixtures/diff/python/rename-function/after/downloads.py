def download(url, attempts=3):
    for attempt in range(attempts):
        response = get(url)
        if response.ok:
            return response
    raise RuntimeError(url)


def fetch_all(urls):
    return [download(url) for url in urls]


def main():
    page = download("https://example.com")
    print(page.status)
