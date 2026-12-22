# Spec: site tour ("One question deep"), 1920x1080, 30 fps, 34 bars at 110 bpm = 74.18 s
One continuous take through the live site. Each on-screen question is answered by the interface; the answer prompts the next one.
Colours: ink #151a16, text on ink #eef1ee, paper #fff, one accent #ffe14a (chart colours are the site's own). Type: Archivo variable, titles weight 800 width 78%.
Frame: site window 1920x890, ink question band 190 px below. The band is the full-frame ink of shot 1, and grows back to full frame for the end.
UI: the site's captured DOM (capture/p-*.html, 22 Dec 2026), never redrawn. Establish at 1.333x, isolate at 1.7-2.2x, return.
Motion: camera power2.inOut 0.8-1.1 s; arrivals expo.out 0.4-0.7 s; list stagger 40-60 ms; cursor 68 px, every page change caused by its click.
Transitions (4): ink field to band; clicked logo or name flies into the next page's heading; source page slides over; dark theme opens as a circle from the toggle.
Banned: glow, particles, gradients, glass, tilted UI, docked logo, title over a dimmed screenshot, invented controls or numbers.

| Bars | Seconds | Scene | Question | What answers it |
| 0-3 | 0-6.5 | search | What does OpenAI run on? | Command search, OpenAI, its tool count |
| 3-9 | 6.5-19.6 | company | N tools. Says who? (N from the captured page) / Who builds like OpenAI? | Evidence link opens Databricks' own customer story; stack overlap |
| 9-16 | 19.6-34.9 | category | What do most companies pick? / And the new ones? / Just AI companies? | Ranking; founding-year chart; sector filter |
| 16-20 | 34.9-43.6 | tool | Who's on Supabase? / What do they pair it with? | Pairing chart, most common |
| 20-23 | 43.6-50.2 | history | How fast did Anthropic spread? | Subprocessor lists 1% to 40% (payoff) |
| 23-27 | 50.2-58.9 | compare | What do Linear and Ramp share? | Picker, shared tools, dark theme |
| 27-30 | 58.9-65.5 | home | What splits the generations? | Generation gap, categories |
| 30-34 | 65.5-74.2 | end | Look up any company. Check every source. | Mark, name, URL, counts |
