/* Taz Trading — Testnet build.
   env only selects the network label and the localStorage namespace. It makes no
   claim about registration. The page loads the Pi SDK, and the sign-in button
   calls Pi.init and Pi.authenticate inside Pi Browser.
   Set sandbox: true only when running this copy through the Pi Sandbox
   (sandbox.minepi.com) against your Development URL. */
window.TAZ_PI = { env: "testnet", sandbox: false };
