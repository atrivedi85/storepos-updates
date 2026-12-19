# Extra sections (copy the CSS and HTML you need into the page; they use the same CSS variables as the templates)
Each piece uses --ink, --bg, --card, --line, --muted and --brand. If the page has other variable names, change them.
Put the HTML where it belongs between other <section> blocks and add the CSS inside <style>. Keep light text on dark backgrounds.

## Pricing table
CSS: `.plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:22px}.plan{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:28px}.plan.pop{border:2px solid var(--brand)}.plan .price{font-size:2.2rem;font-weight:800}`
```html
<section id="pricing"><div class="wrap"><h2>Pricing</h2><div class="plans">
<div class="plan"><h3>[Plan one]</h3><div class="price">[$ price]</div><ul><li>[What is included]</li><li>[What is included]</li></ul><a class="btn" href="#contact">Choose</a></div>
<div class="plan pop"><h3>[Plan two]</h3><div class="price">[$ price]</div><ul><li>[What is included]</li><li>[What is included]</li></ul><a class="btn" href="#contact">Choose</a></div>
<div class="plan"><h3>[Plan three]</h3><div class="price">[$ price]</div><ul><li>[What is included]</li></ul><a class="btn" href="#contact">Choose</a></div>
</div></div></section>
```

## FAQ accordion (no script needed)
CSS: `details{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 20px;margin-bottom:12px}summary{cursor:pointer;font-weight:700}summary:focus-visible{outline:3px solid var(--brand);outline-offset:3px}details p{margin:10px 0 0;color:var(--muted)}`
```html
<section id="faq"><div class="wrap"><h2>Questions</h2>
<details><summary>[Question one]?</summary><p>[Answer]</p></details>
<details><summary>[Question two]?</summary><p>[Answer]</p></details>
<details><summary>[Question three]?</summary><p>[Answer]</p></details>
</div></section>
```

## Testimonials (placeholders only: never invent real reviews)
CSS: `.reviews{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:22px}.review{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:24px}`
```html
<section id="reviews"><div class="wrap"><h2>What people say</h2><div class="reviews">
<blockquote class="review"><p>"[Customer review]"</p><b>[Name], [City]</b></blockquote>
<blockquote class="review"><p>"[Customer review]"</p><b>[Name], [City]</b></blockquote>
<blockquote class="review"><p>"[Customer review]"</p><b>[Name], [City]</b></blockquote>
</div></div></section>
```

## Gallery grid (placeholder tiles; swap for real pictures later)
CSS: `.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px}.gallery div{aspect-ratio:4/3;border-radius:12px;background:linear-gradient(135deg,var(--brand),var(--ink));color:#fff;display:flex;align-items:center;justify-content:center;font-size:.85rem;letter-spacing:.08em}`
```html
<section id="gallery"><div class="wrap"><h2>Gallery</h2><div class="gallery">
<div>[PHOTO 1]</div><div>[PHOTO 2]</div><div>[PHOTO 3]</div><div>[PHOTO 4]</div><div>[PHOTO 5]</div><div>[PHOTO 6]</div>
</div></div></section>
```

## Opening hours table
CSS: `.hours{width:100%;max-width:460px;border-collapse:collapse}.hours td{padding:10px 0;border-bottom:1px solid var(--line)}.hours td:last-child{text-align:right;font-weight:600}`
```html
<table class="hours" aria-label="Opening hours">
<tr><td>Monday - Friday</td><td>[hours]</td></tr><tr><td>Saturday</td><td>[hours]</td></tr><tr><td>Sunday</td><td>[hours or Closed]</td></tr></table>
```

## Map placeholder
CSS: `.map{min-height:260px;border-radius:14px;border:1px solid var(--line);background:repeating-linear-gradient(0deg,var(--line) 0 1px,transparent 1px 30px),repeating-linear-gradient(90deg,var(--line) 0 1px,transparent 1px 30px),var(--card);display:flex;align-items:center;justify-content:center;color:var(--muted)}`
```html
<div class="map" role="img" aria-label="Map placeholder">[MAP: put your map here]</div>
```

## Booking / contact form (for show; the owner connects it to e-mail later)
CSS: `.form{display:grid;gap:14px;max-width:520px}.form label{font-size:.8rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em}.form input,.form textarea,.form select{width:100%;padding:12px;border:1px solid var(--line);border-radius:10px;font:inherit;background:#fff;color:var(--ink)}`
```html
<form class="form" onsubmit="event.preventDefault();this.querySelector('button').textContent='Thank you, we will reply soon'">
<div><label for="f1">Your name</label><input id="f1" required></div>
<div><label for="f2">Email or phone</label><input id="f2" required></div>
<div><label for="f3">Date</label><input id="f3" type="date"></div>
<div><label for="f4">Message</label><textarea id="f4" rows="4"></textarea></div>
<button class="btn" type="submit">Send</button></form>
```
