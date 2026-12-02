def connect(config):
    port = int(config["port"])
    host = config["host"]
    timeout = config.get("timeout", 10)
    retries = config.get("retries", 3)
    client = Client(host, port)
    client.retries = retries
    client.timeout = timeout
    return client
