def process(batches, dry_run):
    for batch in batches:
        if batch.ready:
            for item in batch.items:
                if item.size > 0 and not dry_run:
                    store(item)
                else:
                    skip(item)
        log(batch)
