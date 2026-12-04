# Directions for Awais — Dispensary Listing Enrichment

Build a script that, for each row in the 50K dispensary import, appends a per-listing synthesis paragraph so each page has genuinely unique content for SEO. The paragraph is then included in the same import batch that lands in `source-data/verified.txt` → gets picked up by the build automatically.

---

## 1. Input per listing

For each dispensary row you'll have (same columns as our existing `source-data/verified.txt`):

- State code (`CO`)
- License category (`R` rec, `M` medical, `H` hemp)
- Name (`The Green Solution`)
- Street address (`1995 Wewatta Street`)
- City (`Denver`)
- ZIP (`80202`)
- Lat/lon (if geocoded)

**Enhancement:** pull 3–5 additional data points per listing to make the paragraph non-templated:
- **Nearest 3 licensed dispensaries** in the same state (compute via haversine from lat/lon of all other listings in state)
- **How many stores in a 5-mile radius**
- **Local neighborhood/corridor name** (optional — reverse-geocode the lat/lon)
- **State legal status** (adult-use / medical / hemp) and possession limit
- **Local cannabis tax rate** for that state (lookup table below)

---

## 2. Output

Append **one new column** to each row: `synthesis` — a 120–180 word paragraph of unique prose about this specific store.

Final row format:

```
ST|cat|name|street|city|zip|synthesis
```

Example:

```
CO|R|The Green Solution|1995 Wewatta Street|Denver|80202|The Green Solution's Wewatta Street store anchors the LoDo corridor between Union Station and Coors Field, placing it within walking distance of three other licensed Denver dispensaries (Herbs 4 You on 9th & Lincoln, Good Chemistry on East Colfax, and Simply Pure in Highland). As one of 47 licensed adult-use retailers within a 5-mile radius of this ZIP, the location benefits from downtown Denver's dense convention and hospitality traffic. Colorado's combined cannabis tax rate of 26.4% means a $40 eighth will ring up at approximately $50.56 at the register. Adult-use access requires a valid government-issued ID showing age 21+; Colorado residency is not required. The store is one of eight TGS locations statewide and the brand's downtown flagship, operating under a Colorado Marijuana Enforcement Division retail license.
```

---

## 3. LLM prompt template

Use whichever LLM is cheapest (Claude Haiku 4.5, GPT-4o-mini, or Gemini Flash). Send one request per listing with:

```
You are a cannabis retail directory editor writing a single-paragraph factual synthesis about a licensed dispensary. Write 120–180 words. No marketing language. No medical claims. No promises about product quality or price. Use ONLY the data provided. If a data point is missing, omit it — do not invent.

LISTING DATA:
Name: {name}
Address: {street}, {city}, {state_name} {zip}
License category: {category — adult-use retail / medical / hemp}

LOCAL CONTEXT:
- Nearest dispensaries in {state_name}: {list of 3 names + distances in miles}
- Licensed dispensaries within 5 miles: {count}
- {State_name} cannabis legal status: {adult-use / medical only / hemp only}
- {State_name} combined cannabis tax rate: {rate}%
- $40 eighth at the register: ${40 * (1 + rate/100)}

Write the paragraph now. Open with the brand name and specific neighborhood/street. Reference at least one nearby store by name. Reference the state tax math. End with the license-category rule (21+ ID for adult-use, medical card for medical, federal/state hemp rules for hemp).
```

---

## 4. State tax rates table (combined state excise + sales, rounded)

```
AL 9.0  (hemp only — no cannabis market)
AK 0    (no sales tax; cultivators pay $50/oz excise)
AZ 21.6 CA 29.0 CO 26.4 CT 23.0 DE 15.0 DC 6.0
FL 7.0  GA 7.0  HI 4.5  ID 6.0  IL 35.0 IN 7.0
IA 6.0  KS 6.5  KY 6.0  LA 7.0  ME 15.5 MD 9.0
MA 20.0 MI 16.0 MN 19.9 MS 5.0  MO 10.0 MT 20.0
NE 5.5  NV 25.0 NH 0    NJ 9.6  NM 20.4 NY 13.0
NC 4.75 ND 5.0  OH 17.5 OK 12.0 OR 20.0 PA 6.0
RI 20.0 SC 6.0  SD 4.5  TN 7.0  TX 8.25 UT 0
VT 20.0 VA 5.3  WA 45.9 WV 6.0  WI 5.0  WY 4.0
```

---

## 5. Pipeline order

1. Finish scraping/compiling the 50K licensed listings as normal
2. For each row, run the LLM enrichment to append the `synthesis` column
3. Cache each generation to a local file keyed by `state|name|zip` so re-runs don't re-charge
4. Export the final file as `verified.txt` with the 7-column format and ship it to Dispensary.Reviews

---

## 6. What happens on the Dispensary.Reviews end (nothing manual)

Once the updated `verified.txt` drops into `source-data/`, our build script picks up the new `synthesis` column automatically, writes it onto each listing's static page in the "About this dispensary" section, and the SEO index-gate flips the page to `index, follow` because it now has >200 words of unique content.

Zero code changes needed on our end as long as the column name stays **`synthesis`** and the format is consistent.

---

## 7. Cost estimate for planning

- Claude Haiku 4.5: ~$0.80/M input tokens + $4/M output tokens
- Per listing: ~400 input + ~180 output tokens
- 50K × 580 tokens avg = ~29M tokens
- **Total: ~$50–100 one-time** (Claude Haiku or GPT-4o-mini)
- Gemini Flash is roughly half that

---

## 8. Sanity checks before handover

- Spot-check 10 random paragraphs: do they use the actual brand name + actual nearest stores + actual state tax math?
- Any paragraphs over 220 words? Trim them.
- Any paragraphs with obvious hallucinations (invented awards, invented strain names, invented hours)? The prompt should prevent this but worth a sample review.
- UTF-8 encoded, no HTML tags, no Markdown, no newlines inside a single row's synthesis field.
