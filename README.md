# Pachinko Arm website

Publish the contents of this folder as the root of the GitHub Pages publishing branch in `22banazzi/PachinkoArm`. For example, create a `gh-pages` branch, place these files at its root, and select that branch and `/(root)` in repository Settings → Pages.

The website uses the configured HTTPS controller URL and asks for the existing controller password. The password and login token are sent only to the controller API; neither is stored in the website files. The Python server and Cloudflare tunnel must remain running on the computer connected to the TinyBee.

`config.js` contains the current temporary Cloudflare Quick Tunnel address. If the tunnel is restarted, it may receive a new address. Update `config.js` and the private `instance/remote.json` on the controller computer before republishing.
