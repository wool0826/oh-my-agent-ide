# T-0878: faster thumbnails and file viewer

1. **Which tiles are watched comes from what the feed still lacks, not from a mark on the tile.**
   - The mark was taken off by hand when a preview came. A redraw that changed the order gave that element to another file, whose tile then said "loading" until the user's next press. With many files this was so at the first opening.
2. **Pictures and HTML pages wait in lines of their own: two pictures and three pages at once** (changes 353, T-0689).
   - A page takes about 0.45 s, 0.35 s of it a wait for its scripts, and up to 6 s; every picture stood behind it.
   - A tile that is scrolled away before its turn leaves the line, as a result card's already did.
   - Rejected: a shorter wait for a page's scripts, which could show it half drawn; keeping one hidden window for the pages, as making one is only about a sixth of the time and a new one leaves nothing behind.
3. **Each page drawn at once has a session of its own, with its own folder to read.**
   - The rules in it are as before. Rejected: one session that tells the pages apart by the request's window, as a request without one would have no owner.
4. **PNG and JPEG files are made small in a hidden page, not on the main process.**
   - A large picture held the app up for about 0.1 s each. The page is sandboxed, reaches nothing but the picture handed to it, has no window, and is closed 30 s after the last picture.
   - A photo with a rotation mark now stands upright on its tile, as it does in the viewer.
   - Rejected: a native image package (not needed), and `createThumbnailFromPath`, which is not on Linux and leaves the look to the system.
5. **A long list in a JSON tree is in groups of 25, laid out only near the screen.**
   - A 180 KB file took over a second, nearly all of it layout. Same as the groups of a long Markdown file (follows T-0558).
6. **Left as they are: Markdown, text, YAML, diffs, large JSON, GIF and WebP.**
   - Text kinds show within about 0.07 s; only Markdown of 1 MB or more is slower (0.2 to 0.7 s). GIF and WebP showed as fast as text.
