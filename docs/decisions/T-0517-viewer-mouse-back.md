# T-0517: Mouse Back closes the file viewer

1. **Back (mouse button, OS app command, shortcut) closes the sidebar's file viewer before it steps the screen history.**
   - In `navStep`, after the dialogs on top and before history: the viewer on screen closes as its back button does
     (same code path, so the list is left as that button leaves it). Forward is unchanged.
   - Not only the mouse button: the app already treats the button, the OS app command and Alt+← / ⌘[ as one Back, and
     the OS command echoes the button on Windows. A viewer hidden in a closed drawer does not take Back.
2. **The page bridge posts a mouse side button from the HTML page's frame as `{ omaNav: 'back' | 'forward' }`.**
   - Events in the sandboxed frame never reach the window, so the bridge (follows T-0506) blocks the page's own
     history on the button and posts the direction; the window reads it only from that frame and only in that exact
     shape (`navIntent`), and handles it as a mouse Back/Forward.
   - Both directions are posted, so Forward over a page behaves as it does elsewhere in the window.
