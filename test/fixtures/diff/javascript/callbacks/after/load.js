function loadAll(ids, options, done) {
  const results = new Array(ids.length);
  let pending = ids.length;
  ids.forEach(function (id, index) {
    load(id, options, function (error, item) {
      if (error) {
        return done(error);
      }
      results[index] = item;
      pending -= 1;
      if (pending === 0) {
        done(null, results);
      }
    });
  });
}
