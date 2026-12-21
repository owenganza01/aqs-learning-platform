# AQS certificate template (owner approved, 22 December 2026, D44)

- `AQS-certificate-template-A4-landscape.png`: the static background, A4 landscape at 300 dpi
  (3508 × 2480 px, 108,476 bytes, SHA-256 `f9acaa4a455dde56f97df0530a30314832c21b212fb663d0e876d7d73e06b814`).
  This exact file is the active template of ZZ Test Org B on staging ("AQS standard certificate").
  The platform draws the learner's name, course, organization, date and certificate ID on top.
- `make-certificate-template.py`: how the design is drawn. It needs only this repository:
  the fonts in `public/fonts` and `mark.png` (the logo mark used for the approved design).
- `mark.png`: the logo mark, 260 × 260 px.

## Rebuild and check

```
pip install pillow fonttools brotli
python3 docs/assets/certificate/make-certificate-template.py --check
```

`--check` draws the template again and compares it with the approved file pixel by pixel; it prints
`MATCH` when every pixel is the same. It compares pixels, not file bytes: the approved file also carries
an embedded content-credentials block, so a rebuilt file has the same picture but a different hash.

`--out <folder>` writes a rebuilt template; add `--preview` to also write a review image with sample text.
The review image must never be uploaded as a template.

## Field positions used on staging

Fractions of the page from the top left; sizes in points on the 842 × 595 pt page.

| Field | Across | Down | Size | Font and alignment |
| --- | --- | --- | --- | --- |
| Learner name | 0.50 | 0.40 | 34 | serif bold, centred, `#111827` |
| Course title | 0.50 | 0.55 | 22 | serif bold, centred, `#111827` |
| Organization name | 0.485 | 0.63 | 13 | sans, right-aligned, `#646E7D` |
| Completion date | 0.515 | 0.63 | 13 | sans, left-aligned, `#646E7D` |
| Certificate ID | 0.50 | 0.78 | 13 | sans, centred, `#111827` |

No signatory is set: a name and title need a separate owner decision (D44).
