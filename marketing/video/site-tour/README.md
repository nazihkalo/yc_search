# Site tour: the What Companies Use launch video

A 74-second walkthrough of whatcompaniesuse.com, built with HyperFrames (HTML and GSAP, 1920x1080, 30 fps). The final cut is on YouTube: https://youtu.be/AvSvhwASROk

- `SPEC.md`, `STORYLINES.md`, `REVIEW.md`: the plan, the options considered and the review notes.
- `capture.mjs`: saves the live site's pages to `capture/p-*.html`. Name pages after the path to refresh only those.
- `build.mjs`: turns the captures into `index.html` and `compositions/`. Edit this, not its output.
- `hf.sh`: runs the HyperFrames CLI installed by npx. The path in it is one machine's npx cache; `npx hyperframes` does the same.

## Not in this repository

This repository is public, so other people's files and large output are left out:

- `assets/audio/`: music (HeyGen catalog track 1c3cdea949e74e65a0436613a440edee) and Pixabay sound effects. `build.mjs` lists each file it expects.
- `assets/logos/`: run `./logos.sh`.
- `assets/source-databricks.png`: a screenshot of Databricks' OpenAI customer story, taken by `capture.mjs`.
- `renders/` and the HyperFrames caches.

## Rebuild

Both scripts take the path of an installed `playwright-core`:

    node capture.mjs <playwright-core>
    ./logos.sh
    node build.mjs <playwright-core> && rm -f measure.tmp.html
    ./hf.sh check --json
    ./hf.sh render -q delivery -o renders/what-companies-use-tour.mp4

The numbers on screen come from the capture. Timing and selections are fixed, so look at the frames again after a refresh.
