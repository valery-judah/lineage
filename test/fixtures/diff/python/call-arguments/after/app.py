def build(config):
    server = Server(config.host, config.port, config.debug, config.tls)
    cache = Cache(config.cache_size, config.cache_dir)
    queue = Queue(config.workers, config.queue_name)
    return App(server, cache, queue)
