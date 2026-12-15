# T-0369: The Worker tab goes back to the list, and a list pick opens a folded right sidebar

1. **The Worker tab pressed in a Worker's conversation shows the Worker list.**
   - Only when the Worker view is already on screen. From another view the tab shows the Worker view as it was left,
     so a conversation the user went away from is still there (`viewTabTarget` in `shared/viewTabs.ts`).
   - The arrow keys on the view tabs are unchanged: they only move between views.
2. **A list row whose item shows in the right sidebar opens that sidebar when it is folded; an open one stays.**
   - The rows: a repository and the add-repository button (Repositories), a memory file or search hit (Memory), and a
     waiting task in the queue (Worker view and the left sidebar), whose card shows in the right sidebar.
   - In a narrow window the sidebar is a drawer; the same pick opens the drawer, as the first-run `setup-repo` step does.
   - The opened state is kept as a press on the sidebar's own button keeps it.
   - Not included: a Worker row opens the conversation in the main area, so the right sidebar is not where its item
     shows; the chat's rail tabs already open their panel (T-0229).
