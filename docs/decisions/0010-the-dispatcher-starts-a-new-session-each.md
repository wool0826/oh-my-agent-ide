10. **The Dispatcher starts a new session each day.**
    - Its system prompt carries a memory digest and the repository list.
    - Worker news does not wake the Dispatcher; it is prefixed to the next user message. This avoids extra turns and cost. Now news worth a turn starts one (decision 87); the rest still waits for the next message.
