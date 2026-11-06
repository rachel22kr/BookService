# Google sign-in assets

- Branding reference: https://developers.google.com/identity/branding-guidelines
- `google-g.png`: unchanged official gradient G from https://developers.google.com/static/identity/images/g-logo.png
- `GoogleSans-Medium-latin.woff2`: unchanged Latin subset served by Google Fonts for Google Sans, weight 500. Requested with https://fonts.googleapis.com/css2?family=Google+Sans:wght@500&display=swap
- Font license: `frontend/public/licenses/google-sans-OFL.txt` (copied to the deployed `licenses/` directory by Vite).

The Korean label uses the existing Korean system font fallback because this Google Sans subset does not contain Hangul. Assets are served locally; no runtime Google Fonts request is added.
