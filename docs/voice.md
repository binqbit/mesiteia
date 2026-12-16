# Talk to your assistant

In **Assistant**, check the label under **Start a call** to see where your speech goes. Click once to connect and allow microphone access if your browser asks. The app never opens the microphone on login. You can read the [privacy policy](privacy.md) from the home page or the link below the message box.

For a live call in the [local demo](run.md#enable-openai), put `OPENAI_API_KEY` in the root `.env` and restart `npm run demo`. When the call label mentions OpenAI, starting a call spends from the organizer’s allowance. Use `npm run demo:offline` for on-device speech and local chat only.

Wait for **Mic on** and speak first. Try saying “Remember that I still need to test build 184 in staging.” Pause for a reply, then ask “What do you remember?” Choose **End call** and check **My notes**. Correct the build number there if the assistant misheard it. You can also delete the note there. Sharing requires a separate decision, including a review of the wording and time limit.

## During a call

The badge tells you the current microphone state. The button tells you what clicking it will do.

| What you see | What it means |
| --- | --- |
| **Mic off** | The call is connecting. You can cancel with **End call**. |
| **Mic on** | Your microphone is enabled. In Realtime, the bar shows the sound your browser picks up. Choose **Mute mic** to stop sending your voice. |
| **Mic muted** | You can still hear the assistant. Choose **Unmute mic** to speak again. |
| **Mic paused** | Check the device or system mute setting. On-device speech also pauses automatically while the assistant prepares and reads a reply. |

In Realtime, **Your turn** means you can speak. **Mesiteia is speaking** appears when the browser detects reply audio, even if your microphone is muted.

The orb follows your voice and the assistant’s reply. Its movement reflects sound level and changes in tone. It makes no judgment about your mood. Turn on reduced motion in your operating system to keep it still.

### Change how the assistant responds

Try “A little quieter, please” or “Set your reply volume to 40 percent.” In Realtime, the slider opens beside the timer. Drag it, use the keyboard or tap the speaker icon to hide it. This affects the current call. On devices that reserve volume control for hardware buttons, use those buttons.

“Let me finish” gives you the floor. “Listen quietly” keeps the microphone on while the agent holds back its spoken replies. Say “Resume” to talk again. For privacy, choose **Mute mic** or **End call**. A spoken request depends on recognition.

Mesiteia asks the browser for echo cancellation, noise suppression and automatic gain control. OpenAI also filters the input and listens for the end of a thought. A short acknowledgement can pass without cutting off the speaker. Long pauses, a noisy room and overlapping voices can still lead to mistakes.

### If you hear silence

- **The bar stays empty or barely moves.** Check that the browser has the right microphone. Try moving closer, adjusting input volume or turning off the mute switch on your headset.
- **The bar moves but there’s no reply.** Pause after your question. The bar measures sound on your device and cannot confirm that the assistant understood you. If the call stays quiet, end it and use Chat. Check **My notes** before repeating a request to save something.
- **Mesiteia is speaking but you hear nothing.** Check whether the browser tab is muted, then check the selected speaker or headphones and their volume.

## What happens to my speech?

**On-device speech** lets you dictate one message at a time. The browser needs English (US) recognition already installed. Mesiteia never downloads a language pack or switches to an online recognizer. You’ll see the words in Chat. If your device has a local English voice, it reads the reply aloud. Wait for **Listening** before speaking again.

On-device speech with local chat uses rules to answer simple questions and keep private notes. Say “Remember” to dictate a note. The demo can also pick out a few facts about the sample project.

If the screen says **Chat uses OpenAI**, the recognized text can go to OpenAI for a reply even though recognition happens on your device. The request can include your first name, work items, a recent plan, reminders from past calls, task updates and excerpts from up to six private notes.

**OpenAI Realtime** is an optional paid call with an AI voice. Your browser streams audio directly to OpenAI. Mesiteia provides your first name and a short view of your project work. The assistant can look for matching notes and past call summaries, and save a short note on request. It cannot use the call to publish, delete or edit Jira work. You can interrupt a reply by speaking.

## Let the assistant work in the background

If a public term is unfamiliar, the agent can check it on the web. Try “What is Readium, the open source ebook toolkit?” A separate worker looks up the public topic. For a longer private task, try “Compare my release options using my build notes. Give me a short checklist.” The agent can continue the conversation while the worker runs.

When a result is ready during the call, Mesiteia can mention it in a pause. If you are speaking or have asked for quiet, you can check the result later. The **Activity** icon appears in the workspace when there is a task or call summary. Under **Tasks**, check progress, open a cited source or cancel work. You can also ask for an update or correct the assignment by voice. A change creates a new version. Checking progress reads the existing one. Ending a call leaves accepted work running. Cancelling work cannot reverse a charge for a request already sent.

## What the next call remembers

OpenAI transcribes speech for the recap. Mesiteia keeps the turn text in memory briefly and sends it with confirmed task and note actions for summarization. It stores the resulting private summary and a shorter reminder. It does not keep the original transcript or audio. Look under **Activity → Call summaries** for the topics, agreements, corrections, open questions and communication preferences. The assistant can miss or misunderstand details, especially after an interruption. Check important decisions and delete any unwanted summary. Saved notes and tasks have separate delete controls.

New calls use short reminders from up to two recent calls and recent task updates. If more detail is needed, the assistant can look up matching excerpts. A missing transcript, a service interruption or a depleted allowance can prevent a recap. The browser’s on-device mode does not generate these summaries.

OpenAI has its own [API data controls and retention rules](https://developers.openai.com/api/docs/guides/your-data). Removing a note from Mesiteia does not erase information already sent to a provider.

## Ending a call

**End call** stops the microphone and playback immediately. Leaving **Assistant** also ends the call. While **Ending call…** is visible, Mesiteia is finishing the request and refreshing the workspace. You can still use Chat. A new conversation can use saved notes, but it cannot replay unsaved speech.

A Realtime call lasts up to one minute and allows up to eight model responses. A tool call or a decision to stay silent can use a response. The eighth response is reserved for wrapping up. The timer shows the remaining time and a warning appears for the last ten seconds. If the connection fails or the allowance runs out, the call can end before you hear a closing sentence.

Mesiteia sets aside $1.3312 before connecting. This can make your available allowance look low during a call. The unused portion returns when the server confirms usage and disconnection. If it cannot confirm both, the reservation stays in place. Actual charges depend on usage. Web searches, worker analysis and post-call summaries use the same organizer allowance and may incur costs after hangup.

## If you see Voice setup

Use Chat to try the same note and question. For on-device speech, check that your browser supports local English (US) recognition, has it installed and can access the microphone. A host such as Jira can restrict microphone access. For **Compose or Jira**, an operator must [enable voice and fund the workspace](compose.md#enable-metered-features).

If **Start a call** appears but connection fails, read the message above the composer. Check the browser’s microphone setting for this site, whether another app has exclusive microphone access, the server key, model access and account billing. A configured key alone cannot prove provider access. A confirmed refusal releases the unused hold. An uncertain request keeps its hold for review.

## What has been checked?

The browser tests use generated sound and simulated services. A local Chromium test checks that reply audio reaches the player before and during mute, the microphone level returns after unmuting and ending the call stops both paths.

A separate live OpenAI Realtime check used two synthetic spoken prompts in an isolated session. Chromium received and played both replies with a mute and unmute between prompts. This check did not use a physical microphone or speakers. A later check used a synthetic voice over a low hum. The assistant set reply volume to 40%, the browser opened the slider and the app saved a private summary. A spoken web request reached the worker. The live lookup had no confirmed result. A separate test with a simulated provider verified a cited result and a follow-up at a pause.

Recognition quality, interruption timing and calls inside Jira still need testing with real devices.

[How notes work](memory.md) · [Privacy](privacy.md) · [Back to Mesiteia](../README.md)
