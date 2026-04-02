var express = require('express');
var app = express();

app.get('/health', function (req, res) {
  res.send('ok');
});

app.listen(3000, function () {
  console.log('listening on 3000');
});
