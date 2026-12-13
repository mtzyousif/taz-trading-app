/* Taz Trading — venue registry.
   Each venue file calls TAZ_REGISTER_VENUE({...}) with the adapter contract
   documented in README.md. The engine and UI in app.js only ever see
   normalized candles ({t,o,h,l,c,v}) and a venue-neutral symbol label, so a
   new platform is one file, not a rewrite. */
(function () {
  "use strict";
  window.TAZ_VENUES = window.TAZ_VENUES || {};
  window.TAZ_REGISTER_VENUE = function (adapter) {
    if (!adapter || !adapter.id) throw new Error("venue adapter needs an id");
    window.TAZ_VENUES[adapter.id] = adapter;
  };
})();
