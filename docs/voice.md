# Talk to your assistant

In **Assistant**, check the label under **Start a call** to see where your speech goes. Click once to connect and allow microphone access if your browser asks. The app never opens the microphone on login. You can read the [privacy policy](privacy.md) from the home page or the link below the message box.

For a live call in the [local demo](run.md#enable-openai), put `OPENAI_API_KEY` in the root `.env` and restart `npm run demo`. The key enables paid chat and Realtime calls by default. A call labeled OpenAI draws on the organizer’s allowance. Use `npm run demo:offline` for on-device speech and local chat only.

Set `OPENAI_CHAT=false` to keep chat replies, calendar summaries and standup planning local. With voice enabled, OpenAI can still receive memory excerpts during a call, prepare a private call summary and handle background tasks.

Wait for **Mic on** and speak first. Try saying “Remember that I still need to test build 184 in staging.” Pause for a reply, then ask “What do you remember?” Choose **End call** and check **My notes**. Correct the build number there if the assistant misheard it.

**In a handoff, your agent can automatically share a short work update for 48 hours.** In this example, teammates can learn that the staging check is pending. The detailed call summary stays private. Say “Keep this private” in the same update to withhold it. Review the exact wording under **My notes → Shared details**. Choose **Review sharing → Withdraw sharing** to stop future use.

## Try a casual conversation

Say “I’m deciding between a walk by the sea and a hike. Which sounds better for a rainy day?” Then try “What about the second one?” The assistant should follow the options you gave it. You can also chat about something unrelated to work without asking for a note or a briefing.

## Which language will I hear?

Start in the language you normally use. For example, you can plan your day in Ukrainian, mention a “pull request” and say “sounds good” without switching to English. You can ask for a translation and carry on in Ukrainian. Say “Let's switch to English” to change right away, or keep speaking English for a few turns.

A live call starts with the main language of the current chat, if one is clear. The assistant listens for a change as you speak. Recognition can lag behind the audio. If a reply comes back in the wrong language, try “Давай українською” or “Please continue in English.” You can correct the language and ask a question in the same turn. If a name matters, check what the assistant heard. After a normal hangup, chat can follow the language you settled on during the call. **New chat** starts fresh.

Local chat has built-in replies for common requests in English, Ukrainian and Russian. OpenAI handles open-ended conversation. Names, quoted notes, Jira titles and the exact wording of team updates can stay in their original language.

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

**On-device speech** lets you dictate one message at a time. The call shows the language your browser is listening for. It uses an installed speech pack for your conversation or one of your browser’s preferred languages. If you want to start in a different language, try a message in Chat first.

The browser listens in one language at a time. If a new language pack is missing, the microphone keeps using the previous pack. Mesiteia never downloads a pack or switches to an online recognizer. A matching local voice reads the reply aloud when available. Otherwise, read the answer in Chat. Wait for **Listening** before speaking again.

On-device speech with local chat uses rules to answer simple questions and keep private notes. Say “Remember” to dictate a note. The demo can also pick out a few facts about the sample project.

If the screen says **Chat uses OpenAI**, the recognized text can go to OpenAI for a reply even though recognition happens on your device. The request can include your first name, teammate names, work items, a recent plan, calendar summaries, agent replies, reminders from past calls, task updates and excerpts from up to six private notes.

**OpenAI Realtime** is an optional paid call with an AI voice. Your browser streams audio directly to OpenAI. Mesiteia provides your first name, teammate names and a short view of your project work and recent memory. You can interrupt a reply by speaking.

### Ask about your team

After a standup, try “Good morning.” When a current briefing is available, your agent can summarize what changed, suggest a first step and ask about a remaining question. Then try “Ask Sam about the adapter.” In Birch, try “Ask Jo about availability.”

The agent uses the project roster to identify the recipient. It can send a standard work question or relay your explicit acceptance of a task. The other assistant answers from currently shared details or leaves a question for its owner. You can check both sides in the demo by switching people and opening **Standup → Agent messages**. This exchange never edits Jira or sends a message to a person.

## Let the assistant work in the background

If a public term is unfamiliar, the agent can check it on the web. Try “What is Readium, the open source ebook toolkit?” A separate worker looks up the public topic. For a longer private task, try “Compare my release options using my build notes. Give me a short checklist.” The agent can continue the conversation while the worker runs.

When a result is ready during the call, Mesiteia can mention it in a pause. If you are speaking or have asked for quiet, you can check the result later. The **Activity** icon appears in the workspace when there is a task or call summary. Under **Tasks**, check progress, open a cited source or cancel work. You can also ask for an update or correct the assignment by voice. A change creates a new version. Checking progress reads the existing one. Ending a call leaves accepted work running. Cancelling work cannot reverse a charge for a request already sent.

## What the next call remembers

OpenAI transcribes speech for the recap. Mesiteia keeps the turn text in memory briefly and sends it with confirmed task and note actions for summarization. When a call includes a team briefing or agent replies, the recap uses only the caller’s side of the conversation and the confirmed actions. Mesiteia stores the resulting private summary and a shorter reminder. It does not keep the original transcript or audio.

Look under **Activity → Call summaries** for the topics, agreements, corrections, open questions and communication preferences. The assistant can miss or misunderstand details, especially after an interruption. Check important decisions and delete any unwanted summary. A clear update from the call can also appear as a separate note after hangup. Saved notes and tasks have their own delete controls.

New calls can include highlights from today, yesterday, this month and last month, explicit preferences, reminders from up to two recent calls, task updates and recent agent exchanges. Ask about an earlier date to look up a day, week or month, or ask about a topic to find matching notes and call summaries. You can review dated summaries in **My notes → Memory**. A missing transcript, a service interruption or a depleted allowance can prevent a recap. The browser’s on-device mode does not generate Realtime call summaries.

OpenAI has its own [API data controls and retention rules](https://developers.openai.com/api/docs/guides/your-data). Removing a note from Mesiteia does not erase information already sent to a provider.

## Ending a call

**End call** stops the microphone and playback immediately. Leaving **Assistant** also ends the call. While **Ending call…** is visible, Mesiteia is finishing the request and refreshing the workspace. You can still use Chat. A new conversation can use saved notes, but it cannot replay unsaved speech.

A Realtime call lasts up to one minute and allows up to eight model responses. A tool call or a decision to stay silent can use a response. The eighth response is reserved for wrapping up. The timer shows the remaining time and a warning appears for the last ten seconds. If the connection fails or the allowance runs out, the call can end before you hear a closing sentence.

Mesiteia sets aside $1.3312 before connecting. This can make your available allowance look low during a call. The unused portion returns when the server confirms usage and disconnection. If it cannot confirm both, the reservation stays in place. Actual charges depend on usage. Web searches, worker analysis and private summaries can incur costs after hangup. The organizer’s [limits](run.md#enable-openai) keep a separate daily amount for standup.

## If you see Voice setup

If the welcome screen says **Write an update**, use it to start in chat. The phone icon by the message box opens **Voice setup**. For on-device speech, check that your browser supports on-device recognition, has a speech pack installed for your language and can access the microphone. A host such as Jira can restrict microphone access. For **Compose or Jira**, an operator must [enable voice and fund the workspace](compose.md#enable-metered-features).

If **Start a call** appears but connection fails, read the message above the composer. Check the browser’s microphone setting for this site, whether another app has exclusive microphone access, the server key, model access and account billing. A configured key alone cannot prove provider access. A confirmed refusal releases the unused hold. An uncertain request keeps its hold for review.

## Calling from Jira

Choose [Open private assistant](jira.md#start-a-private-conversation) to talk without a task or choose a handoff for project coordination. [Forge allows microphone requests](https://developer.atlassian.com/platform/forge/custom-ui/iframe/), but your browser and administrator also control access. Grant permission only when you want a call. If you decline it, continue in chat or change the browser setting yourself.

If Jira blocks the microphone or a call fails to start, choose **Call in a new tab**. Approve the [external destination](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/router/) and choose **Start a call** within 45 seconds. Use a fresh link after a timeout or reload. Return to Jira for tasks, private summaries and results. If the browser cannot identify why the microphone failed, chat remains available.

Before issuing the link the server checks your signed-in account and, for a team call, access to the handoff. The new page removes the link fragment and exchanges the single-use grant for control of one call. It cannot browse your workspace. Media goes directly between the browser and OpenAI over WebRTC. The backend holds the provider key and connects to the event channel. Forge Remote carries commands and never proxies audio or a WebSocket.

## What has been checked?

The browser tests use generated sound and simulated services. A local Chromium test checks that reply audio reaches the player before and during mute, the microphone level returns after unmuting and ending the call stops both paths.

A Linux [Electron](desktop.md) session also connected to the real OpenAI Realtime service with one short generated utterance. The client sent audio, received a non-silent reply and started playback. The app saved a private summary after hangup. The output device was muted for this check. Physical audio quality and a Jira call remain unverified.

A Chrome test on December 22 used the separate HTTPS tab, an isolated test identity and a synthetic microphone with the real OpenAI Realtime service. It confirmed two-way audio, playback, hangup and a saved recap. A separate short text request received a correct Ukrainian reply. The [clean Jira installation check](jira.md#clean-site-smoke-test) remains pending.

An earlier live OpenAI Realtime check outside Jira used two synthetic spoken prompts in an isolated session. Chromium received and played both replies with a mute and unmute between prompts. This check did not use a physical microphone or speakers. A later check used a synthetic voice over a low hum. The assistant set reply volume to 40%, the browser opened the slider and the app saved a private summary. A spoken web request reached the worker. The live lookup had no confirmed result. A separate test with a simulated provider verified a cited result and a follow-up at a pause.

A follow-up Realtime check used two synthesized Ukrainian questions about a cat and unrelated work context. The completed reply stayed in Ukrainian and on topic, but the service misheard the cat’s name. The first response hit the 320-token limit. The new 640-token limit and unchanged workspace reservation have automated coverage. The larger limit has not been tested in a live call.

Mixed-language checks used simulated speech recognition, voices and OpenAI responses. They covered brief asides, translations, requests to switch, late transcripts and returning to chat. Live language switching, recognition quality, interruption timing and calls inside Jira still need testing with real devices.

[How notes work](memory.md) · [Privacy](privacy.md) · [Back to Mesiteia](../README.md)
