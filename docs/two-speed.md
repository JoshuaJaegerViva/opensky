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

## Start a speech server

Any server with OpenAI-style `/v1/audio/transcriptions` and `/v1/audio/speech` on `127.0.0.1:8000` works. One choice is [mlx-audio](https://github.com/Blaizzy/mlx-audio):

```bash
mlx_audio.server --host 127.0.0.1 --port 8000
```

Set `OPENSKY_SPEECH_PORT` or `OPENSKY_SYSTEM1_PORT` before starting Opensky to use another port.
