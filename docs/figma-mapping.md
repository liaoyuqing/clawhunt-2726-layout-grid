# Mapping the JSON grids to Figma Layout Grid styles

The brief asks for eight Figma Layout Grid styles. This repository delivers the
same definitions as machine-readable source plus editable SVG demo layouts,
because no Figma workspace or team access was part of the assignment. Nothing
below claims that a Figma file exists.

## Field mapping

| styles/layout-grids.json | Figma Layout Grid style | Notes |
| --- | --- | --- |
| name | style name | every name contains its size, for example D-Desktop-1440px-12col |
| columns | Count | 12, 8, 4 for digital; 4 to 8 for print |
| gutter | Gutter | px for digital, mm for print |
| margins.left / margins.right | Margin | one symmetric value per axis; asymmetric print margins are documented in docs/grid-spec.md |
| margins.top / margins.bottom | Margin (vertical) | print only; digital frames use the same value on both sides |
| baseline | Grid row height | every demo block starts on a multiple of this value |
| canvas.width / canvas.height | Frame size | digital artboards |
| trim.width / trim.height + bleed | Frame size | print artboards: frame = trim + 2 x bleed |
| safe | (no native field) | drawn as a guide/rectangle inset from the trim |
| logo_rule | (documentation) | placement rule quoted in docs/grid-spec.md |

## Steps

1. Create a page named 08 Layout Grid.
2. For each entry in styles/layout-grids.json create a Layout Grid style with the
   name from the JSON, set Count, Gutter and Margin, and for print artboards set
   the frame size to trim + 2 x bleed.
3. Import layouts/*.svg as frames on the same page; each SVG already carries the
   column bands, baseline rules, content frame and the print trim/bleed/safe
   lines, so the style can be compared against the drawing.
4. Keep the JSON as the review copy: the checker in tools/check_all.py asserts
   count, gutter, margin, closure and millimetre annotations, so a Figma style
   that drifts from the JSON is visible as a mismatch rather than a surprise.

## Why the source form

- The eight styles are reviewable as text in a pull request.
- The demo layouts are real vector text, not flattened images.
- The same file drives the PDF, the SVG demos and the checks, so the three can
  never disagree.
