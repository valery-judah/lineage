def connect(config):
    host = config["host"]
    port = int(config["port"])
    timeout = config.get("timeout", 10)
    retries = config.get("retries", 3)
    client = Client(host, port)
    client.timeout = timeout
    client.retries = retries
    return client
