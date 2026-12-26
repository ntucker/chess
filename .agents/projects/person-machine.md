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
`cmake.dir=C:/Program Files/CMake` back (forward slashes: the file drops single backslashes), or Gradle fails on Windows' path-length limit. Set the environment variable
`CMAKE_POLICY_VERSION_MINIMUM=3.5` for Gradle: this CMake is too new for `expo-updates` without it.

The development build (a debug build, no dev-client launcher) loads its JavaScript and DOM web views from `10.0.2.2:8081` whatever deep link opens it, so with another thread's Metro on 8081 you test its code. For another port, put `<string name="debug_http_host">10.0.2.2:<port></string>` in `shared_prefs/io.github.ntucker.openingnight_preferences.xml` (`adb push` to `/sdcard`, then `run-as io.github.ntucker.openingnight cp`; create the file if missing), force-stop and restart the app, and delete the file afterwards. Either way, `netstat -ano | findstr :<port>` must show the app connected to your Metro, and the UI must match your branch.

A release build (`gradlew assembleRelease` or `bundleRelease`) runs out of memory with the
defaults. Cap Metro's workers in `android/app/build.gradle` (`extraPackagerArgs = ["--max-workers",
"2"]` in the `react` block) and run Gradle with `--max-workers=1 -Dorg.gradle.parallel=false`.
`android/` is generated, so `expo prebuild --clean` drops the cap too: put it back, and never commit
`android/`.

Git on Windows has no GitHub sign-in; WSL's `gh` does. To push, run
`git -c credential.helper='!gh auth git-credential' push` in WSL.
