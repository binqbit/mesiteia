# Open the desktop assistant

Run this from the repository root using Node.js 24 LTS (24.11 or newer in the 24 series) and npm. The first launch downloads Electron and the locked dependencies.

```sh
npm run desktop
```

Mesiteia opens directly in Maya’s **Alder** workspace. There is no sign-up. Choose **Start a call** and speak when you see **Mic on**. You can type or attach a file in the message box at any time. Try “Remember that the staging test is still pending.” End the call and look under **Activity** for the private recap. Check **My notes → Shared details** to see what teammates can hear.

**Use fictional details.** Desktop runs the local demo with a separate notebook. Anyone with access to this profile can switch people and read their notes. To use real tasks, [open the Forge app in Jira](jira.md#for-judges). The two environments do not sync.

## Voice and cost

- The launcher reads OpenAI settings from the shell or the repository’s `.env`. A configured `OPENAI_API_KEY` enables paid calls and chat by default. They use a separate desktop spending ledger. Multiple installations using the same key can each spend their own allowance. See [allowances and data use](run.md#enable-openai).
- For a rehearsal without any provider requests, run `npm run desktop:offline`. This uses the same notebook with paid features paused. You can try notes, agent questions and standup. If you see **Voice setup**, live voice is unavailable. On-device speech depends on compatible runtime support and installed language packs.
- Opening the app does not activate the microphone. Allow microphone access in the operating system if prompted. **Mute mic** stops sending your voice. **Unmute mic** resumes it. Asking for a quieter reply brings up a volume control. See [call controls and troubleshooting](voice.md#during-a-call).

## Your profile

The notebook is kept in the `notebook` directory under Electron’s Mesiteia user data folder. In the Linux package that is normally `~/.config/Mesiteia/notebook`. Protect the OS account and its backups. The database is separate from the web demo’s `.mesiteia` folder. Resetting the demo in one does not erase the other.

The desktop service runs only while the app is open. End a call normally and let any important work finish before quitting. The app waits for active requests during a normal exit. A force quit can lose an unsaved summary. Reopening starts a fresh session in Alder with the saved notebook. Switch workspaces from the sidebar. Theme overrides last for the current desktop session.

## Verify and package

```sh
npm run test:desktop
npm run desktop:package
```

The test needs a graphical session, or Xvfb on Linux. It uses a disposable profile and simulated devices. It checks direct entry, denied camera access, microphone permission, blocked popups, browser isolation, private notes, shutdown and restart. No provider key is needed.

Packaging builds a directory for the current platform under `apps/desktop/dist/packages/`. On Linux x64, keep the whole `Mesiteia-linux-x64` directory together and run `./Mesiteia` inside it. The executable reads provider settings only from its launch environment. The package omits the project’s `.env`, local profiles and development tools.

Linux needs a graphical session, Chromium sandbox support and the usual Electron runtime libraries. The npm launcher can use NixOS with nix-ld and a system installation of appimage-run. For the standalone package on that setup, start it from the unpacked directory with the following commands.

```sh
runtime=$(nix-store --query --references "$(realpath /run/current-system/sw/bin/appimage-run)" | grep -- '-appimage-run-fhsenv-rootfs$')
test -n "$runtime" && NIX_LD_LIBRARY_PATH="$runtime/usr/lib64:${NIX_LD_LIBRARY_PATH:-}" ./Mesiteia
```

The Linux x64 build has been run locally. The package is unsigned. Windows, macOS, code signing and platform distribution remain unverified. The [Codegeist installation](jira.md) uses Forge and requires no desktop download.

[Run the web demo](run.md) · [Privacy](privacy.md) · [Back to Mesiteia](../README.md)
