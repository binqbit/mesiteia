# Talk to your assistant

Check the label under **Start a call** in **Assistant**. Click once to connect. Your browser may ask for microphone access. Wait for **Listening**, then speak first. The app never opens the microphone on login. You can read the [privacy policy](privacy.md) from the home page or the privacy link below the composer.

For a live call in the [local demo](run.md#enable-openai), put `OPENAI_API_KEY` in the root `.env` and restart `npm run demo`. When the call label mentions OpenAI, starting a call spends from the organizer’s allowance. Use `npm run demo:offline` for on-device speech and local chat only.

Try saying “Remember that I still need to test build 184 in staging.” Ask “What do you remember?” Then choose **End call** and check **My notes**. Correct the build number there if the assistant misheard it. To delete a note, select it in **My notes**. Sharing requires a separate decision, including a review of the wording and time limit.

## What happens to my speech?

**On-device speech** lets you dictate one message at a time. The browser needs English (US) recognition already installed. Mesiteia never downloads a language pack or switches to an online recognizer. You’ll see the words in Chat. If your device has a local English voice, it reads the reply aloud. Wait for **Listening** before speaking again.

On-device speech with local chat uses rules to answer simple questions and keep private notes. Say “Remember” to dictate a note. The demo can also pick out a few facts about the sample project.

If the screen says **Chat uses OpenAI**, the recognized text can go to OpenAI for a reply even though recognition happens on your device. The request can include your first name, work items, a recent plan and excerpts from up to six private notes.

**OpenAI Realtime** is an optional paid call with an AI voice. Your browser streams audio directly to OpenAI. Mesiteia provides your first name and a short view of your project work. The assistant can request excerpts from your four most recent private notes and ask Mesiteia to save a short note. It cannot use the call to publish, delete or edit Jira work. You can interrupt a reply by speaking.

Mesiteia keeps saved notes without recording the call. Realtime does not request a separate transcript of your speech. OpenAI has its own [API data controls and retention rules](https://developers.openai.com/api/docs/guides/your-data). Removing a note from Mesiteia does not erase information already sent to a provider.

## Ending a call

**Mute** stops sending microphone content. **End call** stops capture and playback. If a call drops while the assistant is saving something, check **My notes** before asking again. Chat remains available. A new conversation can use saved notes, but it cannot replay unsaved speech.

A Realtime call lasts up to one minute and allows up to eight model responses. Looking up a note can use a response. The eighth response is reserved for wrapping up. A warning appears near the time limit. If the connection fails or the allowance runs out, the call can end before you hear a closing sentence.

Mesiteia sets aside $1.3312 of available allowance before connecting. This is a spending estimate. Actual charges depend on usage. If the server cannot confirm final usage or disconnection, the reservation stays in place.

## If you see Voice setup

Use Chat to try the same note and question. For on-device speech, check that your browser supports local English (US) recognition, has it installed and can access the microphone. A host such as Jira can restrict microphone access. For **Compose or Jira**, an operator must [enable voice and fund the workspace](compose.md#enable-metered-features).

If **Start a call** appears but connection fails, read the message above the composer. Check the browser’s microphone setting for this site, whether another app has exclusive microphone access, the server key, model access and account billing. A configured key alone cannot prove provider access. A confirmed refusal releases the unused hold. An uncertain request keeps its hold for review.

## What has been checked?

The automated checks simulate the speech engine, microphone and call provider. In a separate Chromium check, two local WebRTC connections exchanged generated silence in both directions. The microphone track stayed disabled until connection, mute and unmute worked, and ending the call stopped the track.

One OpenAI text request succeeded. Live OpenAI audio, speech recognition quality, interruption timing and microphone access inside Jira still need verification.

[How notes work](memory.md) · [Privacy](privacy.md) · [Back to Mesiteia](../README.md)
