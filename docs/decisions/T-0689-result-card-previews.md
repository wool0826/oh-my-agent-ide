# T-0689: file previews in the result card of the chat

1. **A link is the page of the file its Worker published, as the Worker's own Artifact call said.**
   - The app notes the file and the address of each publish and keeps them with the task (50 at most). Nothing is read from the page itself.
   - No call noted (an older task, another agent): one HTML file and one artifact link in a card are taken as the pair; with more of either, nothing is joined.
   - Rejected: matching by title or name, which joins the wrong ones.
2. **A box has its height before its preview is there, from the kind of the file alone.**
   - Text alone has 8 lines, a picture alone the mock-up's 960:340, and among several files each box has 5 lines. A short file leaves room below it.
   - No spinner: a box waiting for its preview is empty.
   - A file with no preview after all (deleted, too large, not text) becomes the chip it was before, so its card gets shorter. The reader's place stays when that is above them.
   - Rejected: a height that follows the content, which moves what is read.
3. **At most four boxes in a card, two in a row; the rest are chips.**
   - Files with an artifact link come first. Screenshots keep their own strip, and patches their change counts.
   - The "Files N" line is left out when the one file of a card is a box, as in the mock-up.
4. **A file that keeps secrets has no preview, in the Files tab either.**
   - Told by its name (`.env`, keys, certificates, credentials, the folders of keys), and a text with a private key or a known kind of token in it by that text. A page that is drawn cannot load such a file beside it.
   - Its chip stays, and opening it works as before.
   - Telegram keeps its own, stricter rule: it sends files out, and also holds back a document about secrets, which a preview may show.
5. **The card uses the Files tab's maker and store, with pictures of 960 px.**
   - One file at a time, under the same limit of space. A tile's picture is too coarse for the width of a card.
   - A card asks when it is on screen or 160 px from it, each time it comes there; the app looks at the file's time and size and makes a picture again only when they changed. A picture still waiting when its card leaves is not made.
6. **Only the card in the chat changes.**
   - The inbox row, a Worker's view, summaries and Telegram keep the chip and the link.
   - The mock-up's copy button copies the path of the file, as the one in the Files tab does; it stands where a file has no artifact link.
