# Person's machine

Work needing the person's computer (local tools) runs there in a Remote Control session
(`start_remote_control`). `list_devices` shows which of their computers can be reached now: use any
that can do the work.

To put `main` on the person's phone, send the APK link in the repository's README: it needs no
computer or cable. Install over USB only a build of unmerged code.

What a thread learns about one computer (its system, what is installed, a trap) goes below, under
that computer's name.

## GLADOS (Windows PC)

Build Android from Windows, not WSL (no Android SDK or Java there).

Android checks run a development build on GLADOS's one emulator: ask the other threads in your
project before using it. `expo prebuild --clean` drops `cmake.dir` from `android/local.properties`; put
`cmake.dir=C:/Program Files/CMake` back (forward slashes: the file drops single backslashes), or Gradle fails on Windows' path-length limit.

The development build (a debug build with no dev-client launcher) loads its JavaScript and its DOM web views from `10.0.2.2:8081` (the PC's port 8081), whatever deep link opens it, so with another thread's Metro on 8081 a check tests that thread's code. To use another port, write `<string name="debug_http_host">10.0.2.2:<port></string>` into `shared_prefs/io.github.ntucker.openingnight_preferences.xml` (`adb push` it to `/sdcard`, then `run-as io.github.ntucker.openingnight cp`; the file may not exist yet), force-stop the app and start it again. Either way, confirm with `netstat -ano | findstr :<port>` that the app holds an established connection to your Metro and that the UI shown matches your branch. Delete the file when you are done.

A release build (`gradlew assembleRelease` or `bundleRelease`) runs out of memory with the
defaults. Cap Metro's workers in `android/app/build.gradle` (`extraPackagerArgs = ["--max-workers",
"2"]` in the `react` block) and run Gradle with `--max-workers=1 -Dorg.gradle.parallel=false`.
`android/` is generated, so `expo prebuild --clean` drops the cap too: put it back, and never commit
`android/`.

Git on Windows has no GitHub sign-in; WSL's `gh` does. To push, run
`git -c credential.helper='!gh auth git-credential' push` in WSL.
