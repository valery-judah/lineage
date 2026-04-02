def build(config):
    server = Server(config.host, config.port, config.debug)
    cache = Cache(config.cache_size, config.cache_ttl, config.cache_dir)
    queue = Queue(config.queue_name, config.workers)
    return App(server, cache, queue)
