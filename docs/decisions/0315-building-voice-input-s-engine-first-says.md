315. **Building voice input's engine first says which build tool is missing and how to get it** (T-0218, follows 310).
   - Cause: `npm run dist:mac` on a Mac without cmake ended in `Error: spawnSync cmake ENOENT`, after the source was downloaded. `scripts/build-whisper.mjs` started `cmake` without looking for it; Xcode's command line tools have clang but no cmake, and GitHub's runners have both, so only a developer's Mac showed it.
   - Fix: before it downloads anything, the script looks for tar, cmake and (macOS: `xcode-select -p`; Linux: `c++`) a compiler, and ends with one message naming each missing tool and the command that installs it (`brew install cmake`, `xcode-select --install`, `winget install Kitware.CMake`). The rule is `buildToolProblems()` in `scripts/whisper-files.mjs`.
   - Windows' compiler is not looked for: cmake finds Visual Studio itself and names what it wants.
   - Rejected: cmake as an npm or pip dependency (a compiler is still needed, and one more thing to keep current).
   - Not checked: on a Mac. This PC is Windows; there the script was run with cmake off the PATH.
