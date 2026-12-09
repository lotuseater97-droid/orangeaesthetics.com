"""Experimental Vosk grammar: exclude whole phrases with unknown dictionary words."""
import json
from pathlib import Path

PHRASES = {
    "en": [
        "services", "treatments", "pricing", "prices", "how much", "price of", "cost",
        "office hours", "hours", "when are you open", "tell me your hours", "please tell me your hours", "location", "directions",
        "call me", "call me back", "call back", "callback", "request a callback",
        "request an appointment", "appointment", "request", "book appointment",
        "staff", "human", "speak to staff", "operator", "help",
        "membership", "memberships", "cancel appointment", "change appointment",
        "emergency", "chest pain", "cannot breathe", "side effects", "medical advice",
        "repeat", "menu", "yes", "no", "english", "spanish",
        "botox", "dysport", "xeomin", "microneedling", "micro needling", "fillers", "how much is botox", "price of botox", "price of dysport",
        "iv therapy", "intravenous therapy", "laser hair removal", "prp"
    ],
    "es": [
        "servicios", "tratamientos", "precio", "precios", "cuánto cuesta", "costo",
        "horario", "horarios", "cuándo abren", "quiero saber el horario", "ubicación", "dirección",
        "llamada", "devolución de llamada", "llamar", "solicitud de cita", "cita", "solicitud",
        "personal", "persona", "hablar con personal", "ayuda",
        "membresía", "membresías", "cancelar cita", "cambiar cita",
        "emergencia", "dolor de pecho", "no puedo respirar", "efectos secundarios",
        "repetir", "menú", "sí", "no", "inglés", "español",
        "botox", "dysport", "xeomin", "microagujas", "micro agujas", "rellenos",
        "terapia intravenosa", "depilación láser"
    ]
}
def grammar_for(model, lang, context="legacy"):
    if lang not in PHRASES:
        raise ValueError("Unsupported language")
    if not callable(getattr(model, "vosk_model_find_word", None)):
        raise RuntimeError("Model dictionary inspection unavailable")
    phrases = PHRASES[lang]
    if context != "legacy":
        if context not in ("menu", "price", "service", "restricted"):
            raise ValueError("Unsupported speech context")
        definitions = json.loads(Path(__file__).with_name("guided-phrases.json").read_text(encoding="utf-8"))
        common = definitions["common"][lang]
        if context != "menu":
            common = {key: aliases for key, aliases in common.items() if key not in ("english", "spanish", "ingles", "espanol")}
        groups = [common]
        if context == "menu":
            groups.append(definitions["menu"][lang])
        if context in ("price", "service"):
            groups.append(definitions["selection"][lang])
        if context in ("menu", "price", "service"):
            groups.append({digit: aliases for digit, aliases in definitions["numbers"][lang].items() if context != "menu" or int(digit) <= 6})
        if context == "service":
            groups.append({"callback": ["callback", "general callback", "call me back"]} if lang == "en" else {"llamada": ["llamada", "devolución de llamada"]})
        phrases = list(dict.fromkeys(phrase for group in groups for aliases in group.values() for phrase in aliases))
    accepted = []
    missing = set()
    if model.vosk_model_find_word("[unk]") < 0:
        raise ValueError("Unknown-word fallback unavailable")
    for phrase in phrases:
        absent = [word for word in phrase.split() if model.vosk_model_find_word(word) < 0]
        if absent:
            missing.update(absent)
        else:
            accepted.append(phrase)
    if not accepted:
        raise ValueError("Empty grammar")
    return json.dumps(accepted + ["[unk]"], ensure_ascii=False), sorted(missing)
