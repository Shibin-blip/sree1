# ASCII Eyes

A full-page ASCII animation with no on-page copy: a letter-art rose appears, scatters, and reforms as the first frame of `background.mp4`; the clip then plays muted in a loop as ASCII.

## Run it

Open `index.html` in a modern browser, or serve this folder with a static web server:

```sh
python -m http.server 8000
```

Then visit `http://localhost:8000`. A current browser with H.264 MP4 support is recommended.

Pushes to `main` deploy the site to GitHub Pages through the `Deploy static site to GitHub Pages` workflow.