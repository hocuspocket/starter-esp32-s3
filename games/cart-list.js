/* Written by tools/carts.js from hocus.json. Do not edit: change hocus.json, then npm run carts. */
(function () {
  var files = [
    "games/scarf-trick/assets.js",
    "games/scarf-trick/game.js",
    "games/curtain-call/assets.js",
    "games/curtain-call/game.js",
    "games/encore/assets.js",
    "games/encore/game.js"
  ];
  for (var i = 0; i < files.length; i++) document.write('<script src="' + files[i] + '"><\/script>');
})();
