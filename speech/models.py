"""Downloads the exact model versions Opensky was tested with, or reuses them,
and prints a folder for each that the speech library can recognize."""

import os, pathlib
from huggingface_hub import snapshot_download
models = {
    "mlx-community/parakeet-tdt-0.6b-v3": "ed2b7e8c15f9aaa0b5772e2efb986255eaef7e15",
    "mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit": "049ef77fe8816b536193c0c25f9a214d17921282",
}
def folder(repo, rev):
    # Use the copy on this Mac when there is one, so starting needs no network.
    try:
        return snapshot_download(repo, revision=rev, local_files_only=True)
    except Exception:
        return snapshot_download(repo, revision=rev)
# The speech library tells models apart by their folder's name.
links = pathlib.Path(os.environ["SPEECH_LINKS"])
links.mkdir(parents=True, exist_ok=True)
for repo, rev in models.items():
    link = links / repo.split("/")[1]
    link.unlink(missing_ok=True)
    link.symlink_to(folder(repo, rev), target_is_directory=True)
    print(link, end=" ")
print()
