# Specimen artwork

Source files for the homepage field-notebook drawings. Nothing in this
folder is published. The website uses the copies in
`public/images/specimens/`, which are made from these files by

    node scripts/prepare-specimens.mjs

## What is here

| File | Contents | Size |
| --- | --- | --- |
| `masters/plasma-cell-field-notebook.screen-capture.png` | Fig 1 plate with its handwritten note | 900 x 440 |
| `masters/research-studies.screen-capture.png` | Five clean studies on one sheet | 912 x 604 |

Both files are screen captures of the approved artwork, supplied on
December 25, 2026. The originals were 1774 x 887 and 1536 x 1024 and have
not been recovered. The captures are sharp at the sizes the homepage uses
today (plate 450 px wide, studies 152 px wide, both at 2x density). They
are not large enough to show the artwork any bigger than that.

## Replacing a file with its original

1. Put the original in `masters/` and point `SHEETS` in
   `scripts/prepare-specimens.mjs` at the new filename.
2. Remove the `erase` box for that sheet (it hides a viewer button that
   exists only in the screen capture).
3. Run the script and look at every output image. Crop boxes are
   fractions of the sheet, so confirm no drawing is clipped.
4. Update `width`, `height` and `center` for the plate in
   `src/data/specimens.yaml`, and the `width`, `height` and file sizes in
   `src/components/Specimen.astro` if the study tile size changed.

## Rules for this artwork

- The plate's lettering is part of the drawing. Do not add captions,
  leader lines or handwriting fonts in HTML or CSS.
- The studies carry no lettering. Their labels are page text.
- Do not enlarge, sharpen or redraw these files.
