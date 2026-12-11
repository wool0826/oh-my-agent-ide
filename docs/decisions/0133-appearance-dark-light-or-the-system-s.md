133. **Appearance: dark, light or the system's.**
    - **Why:** the design system has had a light theme since it was written, with every pair checked for contrast, but the app was fixed to dark and forced the native frame dark to match.
    - **Setting:** Settings → Display → Appearance, with Dark (the default, as before), Light and System. It applies at once, without a restart.
    - **The page:** `data-theme` on the root element; the tokens do the rest. Nothing in the app's styles is written for one theme only, apart from white on accent fills, which is the same in both.
    - **What the page cannot paint** (`applyTheme` in the main process, colours in `shared/theme.ts`): the native theme (frame, menus, dialogs), the window's backdrop before the page draws, and on Windows the caption buttons over the title bar. With System, these follow the OS when it changes.
    - **The quick message box** takes the same theme each time it opens.
    - **Checked by eye** in the light theme: the chat with a permission card and a result, the palette, and Settings → General. Other screens use the same components and tokens but were not all looked at.
