208. **The look-back time line uses its own class, `.tline` / `.tline-k`, not the sidebar tabs' `.tl`** (T-0113, follows 206).
   - 206 added a bare `.tl` rule for the time line, which turned the sidebar tab labels (`.ins-tabs .tl`) into 6px grey bars. The time line was renamed; the labels keep `.tl`.
   - Renaming beat scoping the rule to `#ws-sum`: the same bar may be reused outside the Summary tab, and no other class 206 added is used anywhere else.
   - `test/e2e/layout.e2e.mjs` now checks that the chosen tab's label is text: no track colour behind it, as high as its font, not clipped.
