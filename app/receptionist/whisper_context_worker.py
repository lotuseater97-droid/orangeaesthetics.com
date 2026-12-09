"""Explicit experimental contextual Whisper worker; synthetic evaluation only."""
from whisper_worker import main
if __name__=="__main__":
    main(profile="contextual")
