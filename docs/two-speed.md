# A model for each job

Opensky normally uses one AI for everything. In **Settings → Your AI → Other jobs** you can give three jobs to other models. Until you change one, nothing is different.

| Job                         | Choices                                               | Default            |
| --------------------------- | ----------------------------------------------------- | ------------------ |
| Planning (System 2)         | Any connection under **Your AI**                      | The one you set up |
| Finds and clicks (System 1) | Your AI, Sage on this Mac, Ollama, OpenAI, OpenRouter | Your AI            |
| Understands what you say    | Opensky’s own Whisper, your speech server, OpenAI     | Opensky’s own      |
| Reads replies aloud         | Nobody, this computer’s voice, your speech server     | Nobody             |

OpenAI and OpenRouter appear once their key is saved under **Switch AI**. You can type any model name they offer.

## How the two speeds work together

1. Your AI looks at the screen once and plans several steps. Each click names its button, such as “Drafts”.
2. Before each click, Opensky reads the list of controls. If exactly one has that name, it’s clicked at once, with no model and no screenshot.
3. Otherwise System 1 looks at a fresh screenshot and the list, and picks the one that was meant. Two controls with the same name always go to System 1.
4. If the button isn’t there yet, Opensky keeps reading the controls for up to four seconds. System 1 only looks again when the controls or the picture have changed.
5. If it still can’t tell, the remaining steps are dropped and your AI gets a new look. It never guesses.

Approvals, Stop, takeover detection and the check that the target hasn’t moved work as before. Choosing a new clicking model ends “Never” and “Every click” under **Ask before**, as switching AI does.

System 1 needs a connection that plans ahead. It isn’t used with a live conversation or with Opensky’s own private model. It finds buttons, links, tabs, checkboxes, menu items and switches. Text fields still use the position your AI gives, and only as the first step of a plan.

## Try it next to the installed app

Give this version its own folder, so it doesn’t share settings or keys with an Opensky you already use. Quit the other one first, because both use the same shortcut.

```bash
npm start -- . --user-data-dir="$HOME/.opensky-two-speed"
```

## Start Sage

Sage needs a Mac with an Apple chip, [uv](https://docs.astral.sh/uv/) and at least 6 GB of free storage for the first run.

```bash
system1/start.sh
```

It listens only on `127.0.0.1:8179`, saves nothing and doesn’t log requests. To reuse files you already have, set `SAGE_PYTHON` to a Python with the packages and `SAGE_MODEL` to the model folder.

On 81 steps across 12 made-up screens, Sage picked the right control in 58 of 69 steps, returned 10 to your AI and was wrong once. It correctly found nothing in the other 12. Half of the answers took 365 ms or less on a MacBook Air. Real apps will differ.

## Start the local speech server

For hearing and speaking on this Mac in English and German, Opensky has its own speech server. It needs a Mac with an Apple chip, [uv](https://docs.astral.sh/uv/) and 5 GB of free storage for the first run, which downloads about 2 GB.

```bash
speech/start.sh
```

Then choose **Your speech server** under **Understands what you say** and **Reads replies aloud**. It listens only on `127.0.0.1:8000`, refuses web pages, keeps no recording and writes no log. Both models are pinned to the versions tested here.

| Job                      | Model                                                                                                     | On a MacBook Air                                                                                            |
| ------------------------ | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Understands what you say | [Parakeet TDT v3](https://huggingface.co/mlx-community/parakeet-tdt-0.6b-v3), 25 European languages       | 59 to 146 ms per spoken command, against 830 to 1,530 ms for Whisper large-v3 turbo, with the same accuracy |
| Reads replies aloud      | [Qwen3-TTS 0.6B](https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit), voice Serena | First sound after about 300 ms in German or English. An 8-second reply is ready in 4.5 seconds              |

Replies play piece by piece as they are made. We measured with six spoken commands and two replies made with the Mac’s own voices. Real rooms and microphones will differ.

Any other server with OpenAI-style `/v1/audio/transcriptions` and `/v1/audio/speech` on `127.0.0.1:8000` also works. Type its model names in Settings.

## Everything on this Mac

| Job                      | Choice                                                                    | Runs where          |
| ------------------------ | ------------------------------------------------------------------------- | ------------------- |
| Planning                 | **Your AI → Switch AI → Your own server** with Ollama, or Ollama directly | This Mac            |
| Finds and clicks         | Sage, started with `system1/start.sh`                                     | This Mac, port 8179 |
| Understands what you say | Your speech server                                                        | This Mac, port 8000 |
| Reads replies aloud      | Your speech server, or this computer’s voice                              | This Mac            |

With these choices nothing you say or see leaves the computer.

Set `OPENSKY_SPEECH_PORT` or `OPENSKY_SYSTEM1_PORT` before starting Opensky to use another port.
