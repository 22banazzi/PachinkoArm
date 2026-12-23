# Pachinko Arm website

Publish the contents of this folder as the root of the GitHub Pages publishing branch in `22banazzi/PachinkoArm`. For example, create a `gh-pages` branch, place these files at its root, and select that branch and `/(root)` in repository Settings → Pages.

The website uses the configured HTTPS controller URL and asks for the existing controller password. The password and login token are sent only to the controller API; neither is stored in the website files. The Python server and Cloudflare tunnel must remain running on the computer connected to the TinyBee.

`controller.json` and `config.js` contain the current Cloudflare Quick Tunnel address. Starting `app.py` reuses the existing tunnel or opens a new one and publishes a changed address to GitHub automatically. The public website checks the latest address when the controller is disconnected.
