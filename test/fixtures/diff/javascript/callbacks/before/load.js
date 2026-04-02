function loadAll(ids, done) {
  let results = [];
  let pending = ids.length;
  ids.forEach(function (id) {
    load(id, function (error, item) {
      if (error) {
        return done(error);
      }
      results.push(item);
      pending -= 1;
      if (pending === 0) {
        done(null, results);
      }
    });
  });
}
