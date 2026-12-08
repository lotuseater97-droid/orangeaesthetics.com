import importlib.util
from pathlib import Path
def load_worker():
    spec=importlib.util.spec_from_file_location("asr_worker",Path(__file__).with_name("asr-worker.py"))
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
