/* Taz Trading — Mainnet build.
   env only selects the network label and the localStorage namespace. It makes no
   claim about registration. The page loads the Pi SDK, and the sign-in button
   calls Pi.init and Pi.authenticate inside Pi Browser. */
window.TAZ_PI = { env: "mainnet", sandbox: false };
